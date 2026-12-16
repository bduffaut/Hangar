import { projectLockKey, withAdvisoryLock } from '../../db/lock.ts'
import { randomBytes } from 'node:crypto'
import {
  type AppBackupsView,
  backupCheckDue,
  backupDue,
  type BackupSettingsInput,
  type BackupSettingsView,
  type BackupsView,
  RESTIC_IMAGE,
  type StoredBackupSettings,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import { serviceContainerName } from '../../platform/names.ts'
import { fingerprint, generateSshKey, parseKeyscan } from '../../platform/sshkeys.ts'
import {
  backupCommand,
  CHECK_COMMAND,
  DATABASE_PATH,
  DATABASE_STAGE_VOLUME,
  forgetCommand,
  keyscanCommand,
  parseBackupSummary,
  parseSnapshotIds,
  quote,
  type Repository,
  repositoryFor,
  resticError,
  restoreCommand,
  volumePath,
} from '../../platform/restic.ts'
import { alertBackupFailed, raise } from '../alerts/service.ts'
import { getProject, listProjects, type Project } from '../projects/repo.ts'
import { setDesiredState } from '../projects/service.ts'
import { getSettings, setSettings } from '../settings/repo.ts'
import { getLibrary, listAppVolumes } from '../storage/repo.ts'
import { keptVolumeName, volumeOwnership } from '../storage/service.ts'
import * as repo from './repo.ts'

// Backups (D68). One queue runs them one at a time: the nightly backup, the monthly check, and
// restores. Each volume is its own restic snapshot, copied from a helper container while the
// container that writes it is paused (unless the volume is on a drive, usually large media), and
// Hangar's own database is dumped first.

const PASSWORD_AAD = 'setting:backups:password'
const S3_SECRET_AAD = 'setting:backups:s3Secret'
const SFTP_KEY_AAD = 'setting:backups:sftpKey'
const HOUR = 3600_000

export class BackupError extends Error {}

function settingsView(stored: StoredBackupSettings | null): BackupSettingsView | null {
  if (!stored) return null
  const { enabled, time, timezone, keep, destination } = stored
  const rest = { enabled, time, timezone, keep }
  if (destination.kind === 'sftp') {
    const { host, port, user, path, publicKey, hostKeys } = destination
    const hostKeyFingerprints = hostKeys.map(fingerprint)
    return {
      ...rest,
      destination: { kind: 'sftp', host, port, user, path, publicKey, hostKeyFingerprints },
    }
  }
  if (destination.kind !== 's3') return { ...rest, destination }
  const { secretAccessKey, ...s3 } = destination
  return { ...rest, destination: { ...s3, hasSecret: Boolean(secretAccessKey) } }
}

/** When the nightly backup next starts, to the minute. */
function nextBackupAt(stored: StoredBackupSettings, last: Date | null, now: Date): Date | null {
  const start = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
  for (let minute = 0; minute <= 48 * 60; minute++) {
    const at = new Date(start.getTime() + minute * 60_000)
    if (backupDue(stored, minute === 0 ? last : now, at)) return at
  }
  return null
}

export async function backupsView(ctx: Ctx): Promise<BackupsView> {
  const { backups } = await getSettings(ctx.db)
  const [runs, lastBackup, lastSuccess, lastCheck] = await Promise.all([
    repo.listRuns(ctx.db),
    repo.lastRun(ctx.db, 'backup'),
    repo.lastRun(ctx.db, 'backup', ['succeeded', 'partial']),
    repo.lastRun(ctx.db, 'check', ['succeeded']),
  ])
  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null
  return {
    settings: settingsView(backups),
    runs: runs.map(({ run, projectName }) => ({
      id: run.id,
      kind: run.kind,
      status: run.status,
      projectName,
      startedAt: run.startedAt.toISOString(),
      finishedAt: iso(run.finishedAt),
      bytesAdded: run.bytesAdded,
      bytesTotal: run.bytesTotal,
      error: run.error,
    })),
    nextAt: backups?.enabled
      ? iso(nextBackupAt(backups, lastBackup?.startedAt ?? null, new Date()))
      : null,
    lastSuccessAt: iso(lastSuccess?.finishedAt),
    lastCheckAt: iso(lastCheck?.finishedAt),
  }
}

export async function saveBackupSettings(ctx: Ctx, input: BackupSettingsInput): Promise<void> {
  const { backups: current } = await getSettings(ctx.db)
  const { destination } = input
  let stored: StoredBackupSettings['destination']
  if (destination.kind === 'library') {
    if (!(await getLibrary(ctx.db, destination.libraryId))) {
      throw new UserError(400, 'no_library', 'That library no longer exists.')
    }
    stored = destination
  } else if (destination.kind === 's3') {
    const { secretAccessKey, ...rest } = destination
    const kept = current?.destination.kind === 's3' ? current.destination.secretAccessKey : null
    if (!secretAccessKey && !kept) {
      throw new UserError(400, 'no_secret', 'Enter the secret access key.')
    }
    stored = {
      ...rest,
      secretAccessKey: secretAccessKey ? ctx.crypto.seal(secretAccessKey, S3_SECRET_AAD) : kept!,
    }
  } else if (destination.kind === 'sftp') {
    stored = await sftpDestination(ctx, destination, current?.destination ?? null)
  } else {
    stored = destination
  }
  await setSettings(ctx.db, {
    backups: {
      enabled: input.enabled,
      time: input.time,
      timezone: input.timezone,
      keep: input.keep,
      destination: stored,
      // Made once, and kept when the destination changes: a backup is only as good as this.
      password:
        current?.password ?? ctx.crypto.seal(randomBytes(24).toString('base64url'), PASSWORD_AAD),
    },
  })
}

type SftpInput = Extract<BackupSettingsInput['destination'], { kind: 'sftp' }>
type StoredSftp = Extract<StoredBackupSettings['destination'], { kind: 'sftp' }>

/**
 * An SFTP destination as stored (D70). The key is made once and kept, so the line the admin added
 * to the other computer keeps working. The host keys are read when the destination is new or its
 * address changed, and from then on only those are accepted.
 */
async function sftpDestination(
  ctx: Ctx,
  input: SftpInput,
  current: StoredBackupSettings['destination'] | null,
): Promise<StoredSftp> {
  const previous = current?.kind === 'sftp' ? current : null
  const key = previous
    ? { privateKey: previous.privateKey, publicKey: previous.publicKey }
    : (() => {
        const pair = generateSshKey()
        return {
          privateKey: ctx.crypto.seal(pair.privateKey, SFTP_KEY_AAD),
          publicKey: pair.publicKey,
        }
      })()
  const sameAddress = previous?.host === input.host && previous.port === input.port
  let hostKeys = sameAddress && previous.hostKeys.length ? previous.hostKeys : []
  if (hostKeys.length === 0) {
    const scan = await ctx.docker.runHelper({
      name: `hangar-backup-scan-${randomBytes(4).toString('hex')}`,
      image: RESTIC_IMAGE,
      command: keyscanCommand(input.host, input.port),
      env: {},
      mounts: [],
      network: 'bridge',
    })
    hostKeys = parseKeyscan(scan.output, input.host, input.port)
    if (hostKeys.length === 0) {
      throw new UserError(
        400,
        'sftp_unreachable',
        `Could not reach an SSH server at ${input.host} on port ${input.port}. Check the address and that SSH is running there.`,
      )
    }
  }
  return { ...input, ...key, hostKeys }
}

/** The repository, decrypted, for a run or for an admin who wants to read it elsewhere. */
async function openRepository(ctx: Ctx, stored: StoredBackupSettings): Promise<Repository> {
  const password = ctx.crypto.open(stored.password, PASSWORD_AAD)
  const { destination } = stored
  if (destination.kind === 'library') {
    const library = await getLibrary(ctx.db, destination.libraryId)
    if (!library) throw new BackupError('The library backups go to no longer exists.')
    return repositoryFor({ kind: 'library', path: library.path }, password)
  }
  if (destination.kind === 's3') {
    return repositoryFor(
      {
        ...destination,
        secretAccessKey: ctx.crypto.open(destination.secretAccessKey, S3_SECRET_AAD),
      },
      password,
    )
  }
  if (destination.kind === 'sftp') {
    return repositoryFor(
      { ...destination, privateKey: ctx.crypto.open(destination.privateKey, SFTP_KEY_AAD) },
      password,
    )
  }
  return repositoryFor(destination, password)
}

export async function revealBackupPassword(ctx: Ctx) {
  const { backups } = await getSettings(ctx.db)
  if (!backups) throw new UserError(409, 'no_backups', 'Backups are not set up yet.')
  const repository = await openRepository(ctx, backups)
  return { password: repository.env.RESTIC_PASSWORD!, repository: repository.url }
}

/** Queues a backup now, unless one is already going. */
export async function startBackup(ctx: Ctx, kind: 'backup' | 'check' = 'backup'): Promise<void> {
  const { backups } = await getSettings(ctx.db)
  if (!backups) throw new UserError(409, 'no_backups', 'Set up backups first.')
  const running = await repo.lastRun(ctx.db, kind, ['running'])
  if (running && Date.now() - running.startedAt.getTime() < 12 * HOUR) return
  const run = await repo.insertRun(ctx.db, { kind })
  await ctx.queue.send('backup', { runId: run.id })
}

/** Worker, each minute: starts the nightly backup when its time comes. */
export async function startDueBackup(ctx: Ctx): Promise<void> {
  const { backups } = await getSettings(ctx.db)
  if (!backups?.enabled) return
  const last = await repo.lastRun(ctx.db, 'backup')
  if (backupDue(backups, last?.startedAt ?? null, new Date())) await startBackup(ctx)
}

export async function appBackups(ctx: Ctx, project: Project): Promise<AppBackupsView> {
  const { backups } = await getSettings(ctx.db)
  const rows = await repo.appSnapshots(ctx.db, project.id)
  const points = new Map<string, AppBackupsView['points'][number]>()
  for (const { snapshot, startedAt } of rows) {
    const point = points.get(snapshot.runId) ?? {
      runId: snapshot.runId,
      at: startedAt.toISOString(),
      bytes: 0,
      volumes: [],
    }
    point.bytes += snapshot.bytes
    point.volumes.push(snapshot.name)
    points.set(snapshot.runId, point)
  }
  return {
    enabled: Boolean(backups?.enabled),
    points: [...points.values()],
    volumes: (await listAppVolumes(ctx.db, [project.id])).length,
  }
}

export async function queueRestore(ctx: Ctx, project: Project, fromRunId: string): Promise<void> {
  if (!(await repo.runSnapshots(ctx.db, fromRunId, project.id)).length) {
    throw new UserError(404, 'not_found', 'That backup has no copy of this app.')
  }
  const run = await repo.insertRun(ctx.db, { kind: 'restore', projectId: project.id, fromRunId })
  await ctx.queue.send('backup', { runId: run.id })
}

// The worker's side

/** Runs one queued backup, check, or restore. */
export async function executeBackupRun(
  ctx: Ctx,
  runId: string,
  signal: AbortSignal,
): Promise<void> {
  const run = await repo.getRun(ctx.db, runId)
  if (!run || run.status !== 'running') return
  await repo.failStaleRuns(ctx.db, run.id)
  const { backups } = await getSettings(ctx.db)
  try {
    if (!backups) throw new BackupError('Backups are not set up.')
    const repository = await openRepository(ctx, backups)
    if (run.kind === 'backup') await backUp(ctx, run, backups, repository, signal)
    else if (run.kind === 'check') await check(ctx, run, repository, signal)
    else await restore(ctx, run, repository, signal)
  } catch (error) {
    const message = error instanceof BackupError ? error.message : String(error)
    ctx.log.error({ err: error, runId }, 'Backup run failed')
    await repo.finishRun(ctx.db, run.id, { status: 'failed', error: message })
    if (run.kind !== 'restore') await alertBackupFailed(ctx, run.kind, message)
  }
}

async function restic(
  ctx: Ctx,
  repository: Repository,
  command: string,
  extra: { mounts?: Repository['mounts']; signal?: AbortSignal } = {},
) {
  return ctx.docker.runHelper(
    {
      name: `hangar-backup-${randomBytes(4).toString('hex')}`,
      image: RESTIC_IMAGE,
      command: `${repository.prelude ?? ''}${command}`,
      env: repository.env,
      mounts: [...repository.mounts, ...(extra.mounts ?? [])],
      network: repository.network,
    },
    extra.signal,
  )
}

/** Where Hangar's own database is, read from the address core connects to. */
function databaseAddress(ctx: Ctx) {
  const url = new URL(ctx.config.databaseUrl)
  return {
    host: url.hostname,
    port: url.port || '5432',
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, '') || 'postgres',
  }
}

async function dumpDatabase(ctx: Ctx, signal: AbortSignal): Promise<void> {
  const db = databaseAddress(ctx)
  const placement = await ctx.docker.containerPlacement(db.host)
  if (!placement) throw new BackupError(`Hangar’s database container (${db.host}) was not found.`)
  // pg_dump from the database's own image, so its version always matches the server's.
  const result = await ctx.docker.runHelper(
    {
      name: `hangar-backup-dump-${randomBytes(4).toString('hex')}`,
      image: placement.image,
      command: `rm -f /stage/hangar.dump && pg_dump -Fc -h ${quote(db.host)} -p ${quote(db.port)} -U ${quote(db.user)} -d ${quote(db.database)} -f /stage/hangar.dump`,
      env: { PGPASSWORD: db.password },
      mounts: [
        { type: 'volume', source: DATABASE_STAGE_VOLUME, target: '/stage', readOnly: false },
      ],
      network: placement.networks[0] ?? null,
      memoryMb: 512,
    },
    signal,
  )
  if (result.exitCode !== 0)
    throw new BackupError(`The database dump failed: ${resticError(result.output)}`)
}

interface Copied {
  bytesAdded: number
  bytesTotal: number
}

async function snapshot(
  ctx: Ctx,
  repository: Repository,
  path: string,
  source: string,
  tags: string[],
  signal: AbortSignal,
  readOnly = true,
  after = '',
) {
  const result = await restic(ctx, repository, backupCommand(path, tags) + after, {
    mounts: [{ type: 'volume', source, target: path, readOnly }],
    signal,
  })
  const summary = parseBackupSummary(result.output)
  if (result.exitCode !== 0 && !(result.exitCode === 3 && summary)) {
    throw new BackupError(resticError(result.output))
  }
  if (!summary) throw new BackupError('restic finished without a snapshot.')
  // 3: the snapshot was made, but without some files restic could not read.
  return { ...summary, incomplete: result.exitCode === 3 }
}

async function backUp(
  ctx: Ctx,
  run: repo.BackupRun,
  settings: StoredBackupSettings,
  repository: Repository,
  signal: AbortSignal,
) {
  const total: Copied = { bytesAdded: 0, bytesTotal: 0 }
  const problems: string[] = []
  let copied = 0

  try {
    await dumpDatabase(ctx, signal)
    const summary = await snapshot(
      ctx,
      repository,
      DATABASE_PATH,
      DATABASE_STAGE_VOLUME,
      ['hangar', `run:${run.id}`, 'system:database'],
      signal,
      false,
      ` && rm -f ${DATABASE_PATH}/hangar.dump`,
    )
    await repo.insertSnapshot(ctx.db, {
      runId: run.id,
      name: 'database',
      path: DATABASE_PATH,
      snapshotId: summary.snapshotId,
      bytes: summary.bytesTotal,
    })
    total.bytesAdded += summary.bytesAdded
    total.bytesTotal += summary.bytesTotal
    copied++
  } catch (error) {
    problems.push(`Hangar’s database: ${messageOf(error)}`)
  }

  const projects = await listProjects(ctx.db)
  const volumes = await listAppVolumes(
    ctx.db,
    projects.map((p) => p.id),
  )
  for (const project of projects) {
    for (const volume of volumes.filter((v) => v.projectId === project.id)) {
      if (signal.aborted) throw new BackupError('Stopped before it finished.')
      const onDrive = Boolean(volume.libraryId && !volume.service)
      const source = keptVolumeName(
        project.name,
        volume.service ? { ...volume, libraryId: null } : volume,
      )
      // Never made yet (the app has not run with it), or another account's under the same name.
      if ((await volumeOwnership(ctx, project, source)) !== 'ours') continue
      const writer = volume.service
        ? serviceContainerName(project.name, volume.service)
        : (await ctx.runtime.list({ kind: 'app', projectId: project.id })).find((c) => c.running)
            ?.id
      const pause = Boolean(writer && !onDrive && (await isRunning(ctx, writer)))
      try {
        if (pause) await ctx.docker.pauseContainer(writer!)
        const path = volumePath(project.name, volume.name)
        const summary = await snapshot(
          ctx,
          repository,
          path,
          source,
          ['hangar', `run:${run.id}`, `app:${project.name}`, `volume:${volume.name}`],
          signal,
        )
        await repo.insertSnapshot(ctx.db, {
          runId: run.id,
          projectId: project.id,
          name: volume.name,
          service: volume.service,
          path,
          snapshotId: summary.snapshotId,
          bytes: summary.bytesTotal,
        })
        total.bytesAdded += summary.bytesAdded
        total.bytesTotal += summary.bytesTotal
        copied++
        if (summary.incomplete) {
          problems.push(
            `${project.name} (${volume.name}): some files could not be read and are not in this backup.`,
          )
        }
      } catch (error) {
        problems.push(`${project.name} (${volume.name}): ${messageOf(error)}`)
      } finally {
        if (pause) await ctx.docker.unpauseContainer(writer!).catch(() => {})
      }
    }
  }

  // Older copies go as the settings say, and their rows with them.
  if (copied) {
    const forgot = await restic(ctx, repository, forgetCommand(settings.keep), { signal })
    const kept = forgot.exitCode === 0 ? parseSnapshotIds(forgot.output) : null
    if (kept) await repo.keepOnlySnapshots(ctx.db, kept)
    else problems.push(`Removing old copies: ${resticError(forgot.output)}`)
  }

  const status = problems.length === 0 ? 'succeeded' : copied ? 'partial' : 'failed'
  const error = problems.length ? problems.slice(0, 5).join(' ') : null
  await repo.finishRun(ctx.db, run.id, { status, error, ...total })
  if (error) await alertBackupFailed(ctx, 'backup', error)

  // The monthly check follows a good backup.
  if (status !== 'failed') {
    const lastCheck = await repo.lastRun(ctx.db, 'check')
    if (backupCheckDue(lastCheck?.startedAt ?? null, new Date())) {
      const checkRun = await repo.insertRun(ctx.db, { kind: 'check' })
      await ctx.queue.send('backup', { runId: checkRun.id })
    }
  }
}

async function check(ctx: Ctx, run: repo.BackupRun, repository: Repository, signal: AbortSignal) {
  const result = await restic(ctx, repository, CHECK_COMMAND, { signal })
  if (result.exitCode !== 0) throw new BackupError(resticError(result.output))
  await repo.finishRun(ctx.db, run.id, { status: 'succeeded' })
}

/**
 * At start: a backup that Hangar's own restart cut short leaves its app's container paused, which
 * Docker still calls running, and a restore leaves its app stopped. Nothing else would notice.
 */
export async function recoverBackups(ctx: Ctx): Promise<void> {
  for (const kind of ['app', 'service'] as const) {
    for (const container of await ctx.runtime.list({ kind })) {
      // Docker refuses to unpause one that is not paused; that is the usual case.
      await ctx.docker.unpauseContainer(container.id).catch(() => {})
    }
  }
  for (const run of await repo.failStaleRuns(ctx.db)) {
    if (run.kind !== 'restore') continue
    const project = run.projectId ? await getProject(ctx.db, run.projectId) : null
    await raise(ctx, {
      userIds: project ? [project.ownerId] : [],
      kind: 'backup_failed',
      title: `${project?.name ?? 'An app'}: the restore was interrupted`,
      body: 'Hangar restarted while it was putting a backup back. Restore it again, then start the app if it is stopped.',
      projectId: project?.id ?? null,
      dedupeKey: `restore:${run.id}`,
      repeatAfterMinutes: 24 * 60,
    })
  }
}

/**
 * Puts an app's storage back as one backup had it: stops the app, empties each volume and
 * restores its snapshot, then starts the app again if it was running.
 */
async function restore(ctx: Ctx, run: repo.BackupRun, repository: Repository, signal: AbortSignal) {
  const project = run.projectId ? await getProject(ctx.db, run.projectId) : null
  if (!project || !run.fromRunId) throw new BackupError('The app was deleted.')
  const snapshots = await repo.runSnapshots(ctx.db, run.fromRunId, project.id)
  const volumes = await listAppVolumes(ctx.db, [project.id])
  const wasRunning = project.desiredState === 'running' && Boolean(project.currentDeploymentId)
  if (wasRunning) await setDesiredState(ctx, project, 'stopped')
  const problems: string[] = []
  // Under the app's own lock, so no deploy or start touches its files while they are replaced.
  const putBack = async () => {
    for (const snap of snapshots) {
      const volume = volumes.find((v) => v.name === snap.name && v.service === snap.service)
      if (!volume) {
        problems.push(`${snap.name} is no longer kept by this app.`)
        continue
      }
      const target = keptVolumeName(
        project.name,
        volume.service ? { ...volume, libraryId: null } : volume,
      )
      const owned = await volumeOwnership(ctx, project, target)
      if (owned === 'others') {
        problems.push(`${snap.name}: the storage under this name belongs to another account.`)
        continue
      }
      if (owned === 'missing') {
        if (volume.libraryId && !volume.service) {
          problems.push(
            `${snap.name} is on a drive that has no folder for it yet. Update the app once, then restore.`,
          )
          continue
        }
        await ctx.docker.ensureDataVolume(target, project.name, project.ownerId)
      }
      const result = await restic(ctx, repository, restoreCommand(snap.snapshotId, snap.path), {
        mounts: [{ type: 'volume', source: target, target: snap.path, readOnly: false }],
        signal,
      })
      if (result.exitCode !== 0) problems.push(`${snap.name}: ${resticError(result.output)}`)
    }
  }
  try {
    await withAdvisoryLock(ctx.db, projectLockKey(project.id), putBack)
  } finally {
    if (wasRunning) {
      const fresh = await getProject(ctx.db, project.id)
      if (fresh) await setDesiredState(ctx, fresh, 'running').catch(() => {})
    }
  }
  await repo.finishRun(ctx.db, run.id, {
    status:
      problems.length === 0
        ? 'succeeded'
        : problems.length < snapshots.length
          ? 'partial'
          : 'failed',
    error: problems.length ? problems.join(' ') : null,
  })
}

async function isRunning(ctx: Ctx, container: string): Promise<boolean> {
  const state = await ctx.runtime.inspect(container).catch(() => null)
  return state?.running === true
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

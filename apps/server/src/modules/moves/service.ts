import { randomBytes } from 'node:crypto'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import {
  ADDONS,
  APP_ARCHIVE_EXTENSION,
  type ExportAppResult,
  type ImportAppResult,
  MAX_APP_VOLUMES,
  MAX_JOBS_PER_APP,
  RESTIC_IMAGE,
  VOLUME_NAME_PATTERN,
  checkMountPath,
  checkProjectName,
  isValidImageRef,
  schemas,
} from '@hangar/shared'
import { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import { serviceContainerName } from '../../platform/names.ts'
import { queueBranchHead, queueDeployment } from '../deployments/service.ts'
import { getEnv, setEnv } from '../env-vars/service.ts'
import * as jobsRepo from '../jobs/repo.ts'
import { getProject, getProjectByName, type Project, updateProject } from '../projects/repo.ts'
import {
  createProject,
  insertImageApp,
  type ProjectOwner,
  usableHostnames,
} from '../projects/service.ts'
import {
  insertServiceVolumes,
  listAppLibraries,
  listAppVolumes,
  replaceAppStorage,
} from '../storage/repo.ts'
import { dataVolumeName, keptVolumeName, volumeOwnership } from '../storage/service.ts'
import { ArchiveError, readArchive, verifyArchive, writeArchive } from './archive.ts'

// Moving an app to another Hangar (D71). Export writes one encrypted file with the app's settings,
// env vars, jobs and kept folders; import reads it through once to check it, then makes the app,
// fills its folders, and deploys it. Nothing else of the first Hangar comes along: its drives, its
// ports on the computer, its USB devices, its backups and its history stay where they are.

const FORMAT = 1
const MANIFEST_MAX = 4 * 1024 * 1024
/** A download link works once, for this long. */
const DOWNLOAD_MINUTES = 30
/** The image whose empty container carries a volume's files in and out. Already on any Hangar
 * that backs up, and never started. */
const CARRIER_IMAGE = RESTIC_IMAGE

// The file is checked like anything a person types into a form: an admin may be bringing in a
// file someone else made, and its tag only proves it was made with this passphrase.
const volumeName = z.string().regex(VOLUME_NAME_PATTERN)
const mountPath = z.string().refine((target) => checkMountPath(target) === null)

const serviceSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
  image: z.string().max(300),
  memoryLimitMb: z.number().int().min(16).max(65536),
  env: z.record(z.string(), z.string()),
  volumes: z
    .array(
      z.object({
        name: volumeName,
        mountPath,
        purpose: z.string().max(200),
        backup: z.boolean(),
      }),
    )
    .max(MAX_APP_VOLUMES),
  healthCommand: z.string().optional(),
  shmSizeMb: z.number().int().optional(),
})

const manifestSchema = z.object({
  format: z.literal(FORMAT),
  hangarVersion: z.string(),
  exportedAt: z.string(),
  app: z.object({
    name: z.string(),
    kind: z.enum(['source', 'image']),
    image: z.string().nullable(),
    catalogId: z.string().nullable(),
    repoUrl: z.string(),
    branch: z.string(),
    rootDir: z.string(),
    port: z.number().int().nullable(),
    memoryLimitMb: z.number().int(),
    buildTimeoutMinutes: z.number().int(),
    strategy: z.enum(['rolling', 'recreate']),
    web: z.boolean(),
    trackVisitors: z.boolean(),
    hostnames: z.array(z.string()),
    addons: z.array(z.string()),
    services: z.array(serviceSchema).nullable(),
    desiredState: z.enum(['running', 'stopped']),
  }),
  env: z.record(z.string(), z.string()),
  jobs: z.array(schemas.jobInput.required()).max(MAX_JOBS_PER_APP),
  volumes: z
    .array(
      z.object({
        name: volumeName,
        mountPath,
        service: z.string().nullable(),
        /** The entry holding its files, or null when it was never made on the first Hangar. */
        entry: z.string().nullable(),
      }),
    )
    // The app's own folders, plus each stack service's.
    .max(MAX_APP_VOLUMES * 8),
})
type Manifest = z.infer<typeof manifestSchema>

const volumeEntry = (volume: { name: string; service: string | null }) =>
  `volume:${volume.service ?? ''}:${volume.name}`

function stagingDir(ctx: Ctx) {
  return path.join(ctx.config.stateDir, 'moves')
}

/** Files waiting to be downloaded, by their one-time id. */
const downloads = new Map<string, { file: string; userId: string; name: string; expires: number }>()

async function forgetExpired(ctx: Ctx) {
  const now = Date.now()
  for (const [id, download] of downloads) {
    if (download.expires < now) {
      downloads.delete(id)
      await rm(download.file, { force: true })
    }
  }
  // Left behind by a restart: nothing points at them any more.
  const known = new Set([...downloads.values()].map((d) => path.basename(d.file)))
  for (const name of await readdir(stagingDir(ctx)).catch(() => [])) {
    if (known.has(name)) continue
    const file = path.join(stagingDir(ctx), name)
    const info = await stat(file).catch(() => null)
    if (info && now - info.mtimeMs > DOWNLOAD_MINUTES * 60_000) await rm(file, { force: true })
  }
}

async function isRunning(ctx: Ctx, container: string): Promise<boolean> {
  const state = await ctx.runtime.inspect(container).catch(() => null)
  return state?.running === true
}

/** Writes the app into an encrypted file and returns a one-time link to download it. */
export async function exportApp(
  ctx: Ctx,
  userId: string,
  project: Project,
  passphrase: string,
): Promise<ExportAppResult> {
  await forgetExpired(ctx)
  await mkdir(stagingDir(ctx), { recursive: true })
  const notes: string[] = []
  const volumes = await listAppVolumes(ctx.db, [project.id])
  if ((await listAppLibraries(ctx.db, [project.id])).length) {
    notes.push('Shared folders from this computer stay here. Add them again on the other Hangar.')
  }
  if (project.gpu || project.hostNetwork) {
    notes.push(
      'The graphics chip and the computer’s own network are an admin’s to grant, so they are left off.',
    )
  }
  const manifest: Manifest = {
    format: FORMAT,
    hangarVersion: ctx.config.version,
    exportedAt: new Date().toISOString(),
    app: {
      name: project.name,
      kind: project.kind,
      image: project.image,
      catalogId: project.catalogId,
      repoUrl: project.repoUrl,
      branch: project.branch,
      rootDir: project.rootDir,
      port: project.port,
      memoryLimitMb: project.memoryLimitMb,
      buildTimeoutMinutes: project.buildTimeoutMinutes,
      strategy: project.strategy,
      web: project.web,
      trackVisitors: project.trackVisitors,
      hostnames: project.hostnames,
      addons: project.addons,
      services: (project.services as Manifest['app']['services']) ?? null,
      desiredState: project.desiredState,
    },
    env: await getEnv(ctx, project.id),
    jobs: (await jobsRepo.listJobs(ctx.db, project.id)).map((j) => ({
      name: j.name,
      command: j.command,
      schedule: j.schedule,
      timezone: j.timezone,
      timeoutMinutes: j.timeoutMinutes,
      enabled: j.enabled,
    })),
    volumes: [],
  }
  const present: { volume: (typeof volumes)[number]; source: string }[] = []
  for (const volume of volumes) {
    const source = keptVolumeName(
      project.name,
      volume.service ? { ...volume, libraryId: null } : volume,
    )
    const exists = (await volumeOwnership(ctx, project, source)) === 'ours'
    manifest.volumes.push({
      name: volume.name,
      mountPath: volume.mountPath,
      service: volume.service,
      entry: exists ? volumeEntry(volume) : null,
    })
    if (exists) present.push({ volume, source })
  }
  if (volumes.some((v) => v.libraryId && !v.service)) {
    notes.push('Folders kept on a drive come along, and land on the other Hangar’s main disk.')
  }

  const id = randomBytes(18).toString('base64url')
  const file = path.join(stagingDir(ctx), `${id}${APP_ARCHIVE_EXTENSION}`)
  try {
    const { bytes } = await writeArchive(file, passphrase, async (writer) => {
      await writer.put('manifest.json', Buffer.from(JSON.stringify(manifest)))
      for (const { volume, source } of present) {
        // Its writer holds still while its files are copied, so the copy is whole.
        const writerName = volume.service
          ? serviceContainerName(project.name, volume.service)
          : (await ctx.runtime.list({ kind: 'app', projectId: project.id })).find((c) => c.running)
              ?.id
        const pause = Boolean(writerName && (await isRunning(ctx, writerName)))
        if (pause) await ctx.docker.pauseContainer(writerName!)
        try {
          const { stream, close } = await ctx.docker.readVolume(source, CARRIER_IMAGE)
          try {
            await writer.put(volumeEntry(volume), stream)
          } finally {
            await close().catch(() => {})
          }
        } finally {
          if (pause) await ctx.docker.unpauseContainer(writerName!).catch(() => {})
        }
      }
    })
    downloads.set(id, {
      file,
      userId,
      name: project.name,
      expires: Date.now() + DOWNLOAD_MINUTES * 60_000,
    })
    return { downloadId: id, fileName: `${project.name}${APP_ARCHIVE_EXTENSION}`, bytes, notes }
  } catch (error) {
    await rm(file, { force: true })
    throw error
  }
}

/** The file behind a download link, once, for the account that made it. */
export async function takeDownload(
  ctx: Ctx,
  userId: string,
  id: string,
): Promise<{ file: string; fileName: string; done: () => Promise<void> } | null> {
  await forgetExpired(ctx)
  const download = downloads.get(id)
  if (!download || download.userId !== userId) return null
  downloads.delete(id)
  return {
    file: download.file,
    fileName: `${download.name}${APP_ARCHIVE_EXTENSION}`,
    done: () => rm(download.file, { force: true }),
  }
}

/** Where an uploaded file waits while it is read. */
export async function uploadPath(ctx: Ctx): Promise<string> {
  await forgetExpired(ctx)
  await mkdir(stagingDir(ctx), { recursive: true })
  return path.join(stagingDir(ctx), `upload-${randomBytes(12).toString('hex')}`)
}

function refuse(message: string, hint?: string): never {
  throw new UserError(400, 'move_refused', message, hint)
}

async function checkedManifest(file: string, passphrase: string) {
  try {
    const { manifest, entries } = await verifyArchive(file, passphrase, MANIFEST_MAX)
    const parsed = manifestSchema.safeParse(JSON.parse(manifest.toString('utf8')))
    if (!parsed.success) {
      refuse(
        'This app file was made by a Hangar this one cannot read.',
        'Update both Hangars to the same version, then export the app again.',
      )
    }
    const names = new Set(entries.map((e) => e.name))
    for (const volume of parsed.data.volumes) {
      if (volume.entry && !names.has(volume.entry)) refuse('This app file is incomplete.')
    }
    return parsed.data
  } catch (error) {
    if (error instanceof ArchiveError) refuse(error.message, error.hint)
    if (error instanceof SyntaxError) refuse('This app file is damaged.')
    throw error
  }
}

/**
 * Makes an app from an uploaded file: checks the whole file first, then creates the app under its
 * own name (or `name`), fills its kept folders, and deploys it if it was running. Admins only, since
 * the file can hold any image and any settings.
 */
export async function importApp(
  ctx: Ctx,
  owner: ProjectOwner,
  file: string,
  passphrase: string,
  name?: string,
): Promise<ImportAppResult> {
  if (owner.role !== 'admin') {
    throw new UserError(403, 'admin_only', 'Only an admin can bring an app in from another Hangar.')
  }
  const manifest = await checkedManifest(file, passphrase)
  const { app } = manifest
  const appName = name?.trim() || app.name
  if (checkProjectName(appName)) refuse(`"${appName}" cannot be an app's name here.`)
  if (await getProjectByName(ctx.db, appName)) {
    throw new UserError(
      409,
      'name_taken',
      `An app named "${appName}" already exists here.`,
      'Bring it in under another name.',
    )
  }
  // Files unpacked over older ones would leave a mix of both, which can ruin a database.
  for (const volume of manifest.volumes.filter((v) => v.entry)) {
    if (await ctx.docker.inspectDataVolume(dataVolumeName(appName, volume.name))) {
      throw new UserError(
        409,
        'data_kept',
        `This Hangar still keeps data of an earlier app named "${appName}".`,
        'Delete it under Settings → Storage if you no longer need it, or bring the app in under another name.',
      )
    }
  }
  for (const service of app.services ?? []) {
    if (!isValidImageRef(service.image))
      refuse(`"${service.image}" is not an image Hangar can pull.`)
  }
  const notes: string[] = []
  const hostnames = await usableHostnames(ctx, owner.role, app.hostnames)
  const dropped = app.hostnames.filter((h) => !hostnames.includes(h))
  if (dropped.length) {
    notes.push(
      `${dropped.join(', ')} ${dropped.length === 1 ? 'is' : 'are'} not on this Hangar's domains, so the app starts without ${dropped.length === 1 ? 'it' : 'them'}.`,
    )
  }
  const ownVolumes = manifest.volumes.filter((v) => !v.service)

  let project: Project
  let headSha: string | null = null
  if (app.kind === 'image') {
    if (!app.image) refuse('This app file is damaged.')
    project = await insertImageApp(ctx, owner, {
      name: appName,
      image: app.image,
      catalogId: app.catalogId ?? undefined,
      services: app.services ?? undefined,
      web: app.web,
      port: app.port ?? undefined,
      memoryLimitMb: app.memoryLimitMb,
      buildTimeoutMinutes: app.buildTimeoutMinutes,
      strategy: app.strategy,
      hostnames,
      volumes: ownVolumes.map((v) => ({ name: v.name, mountPath: v.mountPath })),
    })
  } else {
    const created = await createProject(ctx, owner, {
      name: appName,
      repoUrl: app.repoUrl,
      branch: app.branch,
      rootDir: app.rootDir,
      port: app.port ?? undefined,
      memoryLimitMb: app.memoryLimitMb,
      buildTimeoutMinutes: app.buildTimeoutMinutes,
      strategy: app.strategy,
      hostnames,
    })
    project = created.project
    headSha = created.headSha
    if (ownVolumes.length) {
      await replaceAppStorage(ctx.db, project.id, {
        volumes: ownVolumes.map((v) => ({ name: v.name, mountPath: v.mountPath, libraryId: null })),
      })
    }
  }

  // Add-ons and anything else the stack kept, the env vars exactly as they were (the data in its
  // folders was made with those passwords), and its jobs.
  const addons = app.addons.filter((k) => ADDONS.some((a) => a.kind === k))
  const have = await listAppVolumes(ctx.db, [project.id])
  await insertServiceVolumes(
    ctx.db,
    project.id,
    manifest.volumes
      .filter((v) => v.service && !have.some((h) => h.name === v.name && h.service === v.service))
      .map((v) => ({ service: v.service!, name: v.name, mountPath: v.mountPath })),
  )
  await updateProject(ctx.db, project.id, {
    addons,
    trackVisitors: app.trackVisitors,
  })
  if (Object.keys(manifest.env).length) await setEnv(ctx, project.id, manifest.env)
  for (const job of manifest.jobs) {
    await jobsRepo.insertJob(ctx.db, { ...job, projectId: project.id, lastScheduledAt: new Date() })
  }

  // The kept folders, from the file. Read in the same order they were written.
  const volumes = await listAppVolumes(ctx.db, [project.id])
  const wanted = new Map(
    manifest.volumes
      .filter((v) => v.entry)
      .map((v) => [v.entry!, volumes.find((h) => h.name === v.name && h.service === v.service)]),
  )
  for await (const entry of readArchive(file, passphrase)) {
    const volume = wanted.get(entry.name)
    if (!volume) continue
    const target = keptVolumeName(project.name, { ...volume, libraryId: null })
    await ctx.docker.ensureDataVolume(target, project.name, project.ownerId)
    await ctx.docker.writeVolume(target, CARRIER_IMAGE, Readable.from(entry.chunks))
  }

  const fresh = (await getProject(ctx.db, project.id))!
  if (app.desiredState === 'running') {
    if (headSha) await queueDeployment(ctx, fresh, { commitSha: headSha, trigger: 'manual' })
    else await queueBranchHead(ctx, fresh, 'manual')
  } else {
    await updateProject(ctx.db, fresh.id, { desiredState: 'stopped' })
    notes.push('It was stopped on the other Hangar, so it waits here until you start it.')
  }
  return { projectId: fresh.id, name: fresh.name, notes }
}

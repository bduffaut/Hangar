import { RESTIC_IMAGE } from '@hangar/shared'
import type { HelperSpec } from './docker.ts'

// How Hangar talks to restic (D68): every command runs in a short-lived helper container from
// RESTIC_IMAGE, with the repository and its password in the environment, never on a command line.

/** A repository's place, as restic and Docker need it. */
export type ResticDestination =
  | { kind: 'disk' }
  | { kind: 'library'; path: string }
  | {
      kind: 's3'
      endpoint: string
      bucket: string
      prefix: string
      region: string
      accessKeyId: string
      secretAccessKey: string
    }
  | {
      kind: 'sftp'
      host: string
      port: number
      user: string
      path: string
      privateKey: string
      hostKeys: string[]
    }

export interface Repository {
  /** As restic names it: a path in the helper, or s3:… */
  url: string
  env: Record<string, string>
  mounts: HelperSpec['mounts']
  network: string | null
  /** Shell run before every command, for what restic needs in place first (an SSH key). */
  prelude?: string
}

/** The volume a repository on the main disk lives in, and restic's cache (it speeds every run). */
export const BACKUP_VOLUME = 'hangar-backups'
export const BACKUP_CACHE_VOLUME = 'hangar-backup-cache'
/** Where a backup of Hangar's own database is staged, and its path inside snapshots. */
export const DATABASE_STAGE_VOLUME = 'hangar-backup-stage'
export const DATABASE_PATH = '/system/database'
/** The folder a repository takes inside a library. */
export const LIBRARY_FOLDER = 'hangar-backups'

export function repositoryFor(destination: ResticDestination, password: string): Repository {
  const base = {
    env: { RESTIC_PASSWORD: password, RESTIC_CACHE_DIR: '/cache' } as Record<string, string>,
    mounts: [
      { type: 'volume', source: BACKUP_CACHE_VOLUME, target: '/cache', readOnly: false },
    ] as HelperSpec['mounts'],
  }
  switch (destination.kind) {
    case 'disk':
      return {
        url: '/repo',
        env: { ...base.env, RESTIC_REPOSITORY: '/repo' },
        mounts: [
          ...base.mounts,
          { type: 'volume', source: BACKUP_VOLUME, target: '/repo', readOnly: false },
        ],
        network: null,
      }
    case 'library': {
      const url = `/target/${LIBRARY_FOLDER}`
      return {
        url,
        env: { ...base.env, RESTIC_REPOSITORY: url },
        mounts: [
          ...base.mounts,
          { type: 'bind', source: destination.path, target: '/target', readOnly: false },
        ],
        network: null,
      }
    }
    case 's3': {
      const url = `s3:${destination.endpoint.replace(/\/+$/, '')}/${destination.bucket}${
        destination.prefix ? `/${destination.prefix.replace(/^\/+|\/+$/g, '')}` : ''
      }`
      return {
        url,
        env: {
          ...base.env,
          RESTIC_REPOSITORY: url,
          AWS_ACCESS_KEY_ID: destination.accessKeyId,
          AWS_SECRET_ACCESS_KEY: destination.secretAccessKey,
          ...(destination.region ? { AWS_DEFAULT_REGION: destination.region } : {}),
        },
        mounts: base.mounts,
        // Off-site needs the internet; the default bridge has it, and reaches no app.
        network: 'bridge',
      }
    }
    case 'sftp': {
      const url = `sftp:${destination.user}@${destination.host}:${destination.path}`
      return {
        url,
        env: {
          ...base.env,
          RESTIC_REPOSITORY: url,
          HANGAR_SSH_KEY: destination.privateKey,
          HANGAR_KNOWN_HOSTS: destination.hostKeys.join('\n'),
        },
        mounts: base.mounts,
        network: 'bridge',
        prelude: sftpPrelude(destination),
      }
    }
  }
}

/**
 * Puts the key and the pinned host keys in files only this helper sees, and makes every `restic`
 * in the command go through ssh with them. StrictHostKeyChecking means a computer that answers
 * with another host key is refused, never trusted.
 */
export function sftpPrelude(d: { host: string; port: number; user: string }): string {
  const ssh = [
    'ssh -i /tmp/hangar-key -o IdentitiesOnly=yes -o UserKnownHostsFile=/tmp/hangar-known',
    '-o StrictHostKeyChecking=yes -o BatchMode=yes -o ServerAliveInterval=30',
    `-p ${d.port} ${d.user}@${d.host} -s sftp`,
  ].join(' ')
  return [
    'umask 077',
    'printf \'%s\\n\' "$HANGAR_SSH_KEY" > /tmp/hangar-key',
    'printf \'%s\\n\' "$HANGAR_KNOWN_HOSTS" > /tmp/hangar-known',
    `restic() { command restic -o sftp.command=${quote(ssh)} "$@"; }`,
    '',
  ].join('; ')
}

/** Reads the other computer's host keys, once, when an admin sets up SFTP backups. */
export const keyscanCommand = (host: string, port: number) =>
  `ssh-keyscan -T 10 -p ${port} -t ed25519,ecdsa,rsa ${quote(host)} 2>/dev/null`

/** Quotes a value for `sh -c`. */
export const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

/** Makes the repository if there is none, and clears locks left by a run that died. */
export const PREPARE =
  'restic cat config >/dev/null 2>&1 || restic init >/dev/null; restic unlock >/dev/null 2>&1'

/** The path a volume takes inside its snapshot, and where a restore mounts it. */
export const volumePath = (projectName: string, volume: string) => `/data/${projectName}/${volume}`

export function backupCommand(path: string, tags: string[]): string {
  return `${PREPARE}; restic backup --json --host hangar ${tags
    .map((t) => `--tag ${quote(t)}`)
    .join(' ')} ${quote(path)}`
}

export interface BackupSummary {
  snapshotId: string
  bytesAdded: number
  bytesTotal: number
}

/** Reads the summary line of `restic backup --json`. */
export function parseBackupSummary(output: string): BackupSummary | null {
  for (const line of output.split('\n').reverse()) {
    if (!line.includes('"summary"')) continue
    try {
      const parsed = JSON.parse(line) as {
        message_type?: string
        snapshot_id?: string
        data_added?: number
        total_bytes_processed?: number
      }
      if (parsed.message_type === 'summary' && parsed.snapshot_id) {
        return {
          snapshotId: parsed.snapshot_id,
          bytesAdded: parsed.data_added ?? 0,
          bytesTotal: parsed.total_bytes_processed ?? 0,
        }
      }
    } catch {
      // Not JSON: a warning line.
    }
  }
  return null
}

/** The snapshot ids `restic snapshots --json` lists. */
export function parseSnapshotIds(output: string): Set<string> | null {
  const start = output.indexOf('[')
  if (start < 0) return null
  try {
    const list = JSON.parse(output.slice(start)) as { id?: string }[]
    return new Set(list.flatMap((s) => (s.id ? [s.id] : [])))
  } catch {
    return null
  }
}

export function forgetCommand(keep: { daily: number; weekly: number; monthly: number }): string {
  // Each volume is its own path, so restic keeps that many copies of each.
  return `${PREPARE}; restic forget --prune --host hangar --group-by host,paths --keep-daily ${keep.daily} --keep-weekly ${keep.weekly} --keep-monthly ${keep.monthly} >/dev/null && restic snapshots --json --host hangar`
}

const RESTORE_DIR = '.hangar-restore'

/**
 * Puts a snapshot's files back exactly as they were. Everything is read from the repository into a
 * folder beside the app's files first; only when all of it is there do the old files go and the
 * restored ones move into their place. A repository that is offline, empty, or breaks off halfway
 * leaves the app's data as it was.
 */
export function restoreCommand(snapshotId: string, path: string): string {
  const to = quote(path)
  const staged = quote(`${path}/${RESTORE_DIR}`)
  const files = quote(`${path}/${RESTORE_DIR}${path}`)
  const read = [
    'restic cat config >/dev/null',
    '{ restic unlock >/dev/null 2>&1 || true; }',
    `rm -rf ${staged}`,
    `mkdir ${staged}`,
    `restic restore ${quote(snapshotId)} --target ${staged}`,
    `test -d ${files}`,
  ].join(' && ')
  const swap = [
    `find ${to} -mindepth 1 -maxdepth 1 ! -name ${RESTORE_DIR} -exec rm -rf {} +`,
    `find ${files} -mindepth 1 -maxdepth 1 -exec mv {} ${to}/ \\;`,
    `chown "$(stat -c %u:%g ${files})" ${to}`,
    `chmod "$(stat -c %a ${files})" ${to}`,
    `rm -rf ${staged}`,
  ].join(' && ')
  return `if ${read}; then ${swap}; else rm -rf ${staged}; exit 1; fi`
}

/** Reads part of the stored data back each month, and restores the newest database copy. */
export const CHECK_COMMAND = `${PREPARE}; restic check --read-data-subset=5% && restic restore latest --host hangar --tag system:database --target /tmp/check && test -s /tmp/check${DATABASE_PATH}/hangar.dump`

/** The last line restic wrote, as the reason a run failed. */
export function resticError(output: string): string {
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/.test(output)) {
    return 'The SFTP computer answered with a different host key than the one Hangar trusts. If you reinstalled it, save the destination again to read its new key.'
  }
  if (/Permission denied \(publickey/.test(output)) {
    return 'The SFTP computer refused Hangar’s key. Add the key shown under Backups to ~/.ssh/authorized_keys for that user.'
  }
  const lines = output
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('{'))
  const last = lines.at(-1) ?? 'restic stopped without saying why.'
  return last.replace(/^Fatal:\s*/, '').slice(0, 500)
}

export const helperImage = RESTIC_IMAGE

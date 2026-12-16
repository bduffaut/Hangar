import { z } from 'zod'
import { isValidTimeZone, zonedParts } from './cron.ts'

// Backups (D68): every app's kept storage and Hangar's own database, copied each night into a
// restic repository that deduplicates and encrypts. The repository is a folder on the main disk,
// a library (a folder or external drive), or any S3-compatible service (Amazon S3, Backblaze B2,
// Cloudflare R2, Wasabi, MinIO), or another computer over SFTP (D70), so backups can go off-site.

export const BACKUP_DESTINATION_KINDS = ['disk', 'library', 's3', 'sftp'] as const
export type BackupDestinationKind = (typeof BACKUP_DESTINATION_KINDS)[number]

/** The restic image every backup, check, and restore runs in. Pinned, so a repository never meets a newer format by surprise. */
export const RESTIC_IMAGE = 'restic/restic:0.17.3'

export const BACKUP_KEEP_DEFAULTS = { daily: 7, weekly: 4, monthly: 6 } as const
export const BACKUP_KEEP_MAX = 100
export const BACKUP_TIME_DEFAULT = '03:00'
export const BACKUP_RUN_KINDS = ['backup', 'check', 'restore'] as const
export type BackupRunKind = (typeof BACKUP_RUN_KINDS)[number]
export const BACKUP_RUN_STATUSES = ['running', 'succeeded', 'partial', 'failed'] as const
export type BackupRunStatus = (typeof BACKUP_RUN_STATUSES)[number]

/** Whether the nightly backup is due at `at`: today's time has come, and none started since. */
export function backupDue(
  schedule: { time: string; timezone: string },
  lastStartedAt: Date | null,
  at: Date,
): boolean {
  const now = zonedParts(at, schedule.timezone)
  const [hour, minute] = schedule.time.split(':').map(Number) as [number, number]
  const sinceTime = now.hour * 60 + now.minute - (hour * 60 + minute)
  if (sinceTime < 0) return false
  if (!lastStartedAt || at.getTime() - lastStartedAt.getTime() > 36 * 60 * 60_000) return true
  // By the clock on the wall, so a night when an hour repeats still has one backup.
  const last = zonedParts(lastStartedAt, schedule.timezone)
  const today = last.day === now.day && last.month === now.month
  return !(today && last.hour * 60 + last.minute >= hour * 60 + minute)
}

/** Whether a monthly check of the repository is due: none in the last 30 days. */
export function backupCheckDue(lastCheckAt: Date | null, at: Date): boolean {
  return !lastCheckAt || at.getTime() - lastCheckAt.getTime() >= 30 * 24 * 60 * 60 * 1000
}

const keep = z.number().int().min(0).max(BACKUP_KEEP_MAX)
export const backupKeepShape = z.object({ daily: keep, weekly: keep, monthly: keep })
export const BACKUP_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

const s3Fields = {
  /** The service's address, like https://s3.us-west-004.backblazeb2.com. */
  endpoint: z
    .string()
    .trim()
    .regex(/^https?:\/\/[^\s/]+(\/[^\s]*)?$/, { error: 'Enter the service’s https:// address.' }),
  bucket: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9.-]{1,62}$/, { error: 'Enter the bucket’s name, in lowercase.' }),
  /** A folder inside the bucket; empty for its top. */
  prefix: z
    .string()
    .trim()
    .max(200)
    .regex(/^[A-Za-z0-9._/-]*$/, { error: 'Use letters, digits, dots, dashes, and slashes.' }),
  region: z.string().trim().max(64),
  accessKeyId: z.string().trim().min(1, { error: 'Enter the access key ID.' }).max(256),
}

const sftpFields = {
  host: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$|^\[[0-9A-Fa-f:]+\]$/, {
      error: 'Enter the other computer’s name or address, like backup.example.com.',
    }),
  port: z.number().int().min(1).max(65535),
  user: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._][A-Za-z0-9._-]{0,63}$/, { error: 'Enter the user to sign in as.' }),
  /** The folder on the other computer; relative paths start in the user's home. */
  path: z
    .string()
    .trim()
    .min(1, { error: 'Enter a folder, like backups/hangar.' })
    .max(500)
    .regex(/^[A-Za-z0-9._/~ -]+$/, {
      error: 'Use letters, digits, spaces, dots, dashes, and slashes.',
    }),
}

/** Where backups go, as stored: the S3 secret and the SFTP key are sealed. */
export const backupDestinationShape = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('disk') }),
  z.object({ kind: z.literal('library'), libraryId: z.uuid() }),
  z.object({ kind: z.literal('s3'), ...s3Fields, secretAccessKey: z.string() }),
  z.object({
    kind: z.literal('sftp'),
    ...sftpFields,
    /** Hangar's own key for this destination, made when it was set up. Encrypted. */
    privateKey: z.string(),
    publicKey: z.string(),
    /** The other computer's host keys, read once and then required (known_hosts lines). */
    hostKeys: z.array(z.string()),
  }),
])

/** The backups setting (D68). The password and the S3 secret are encrypted. */
export const backupSettingsShape = z
  .object({
    enabled: z.boolean(),
    time: z.string().regex(BACKUP_TIME_PATTERN),
    timezone: z.string(),
    destination: backupDestinationShape,
    keep: backupKeepShape,
    /** The repository's password: without it, no backup can be read. Encrypted. */
    password: z.string(),
  })
  .nullable()
export type StoredBackupSettings = NonNullable<z.infer<typeof backupSettingsShape>>

/** What an admin sends; an S3 secret left out keeps the saved one. */
export const backupSettingsInput = z.object({
  enabled: z.boolean(),
  time: z.string().regex(BACKUP_TIME_PATTERN, { error: 'Enter a time like 03:00.' }),
  timezone: z.string().refine(isValidTimeZone, { error: 'That time zone is not known.' }),
  destination: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('disk') }),
    z.object({ kind: z.literal('library'), libraryId: z.uuid() }),
    z.object({
      kind: z.literal('s3'),
      ...s3Fields,
      secretAccessKey: z.string().max(256).optional(),
    }),
    z.object({ kind: z.literal('sftp'), ...sftpFields }),
  ]),
  keep: backupKeepShape,
})
export type BackupSettingsInput = z.infer<typeof backupSettingsInput>

/** What the dashboard sees: never the password or the secret. */
export const backupSettingsView = backupSettingsInput.extend({
  destination: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('disk') }),
    z.object({ kind: z.literal('library'), libraryId: z.uuid() }),
    z.object({ kind: z.literal('s3'), ...s3Fields, hasSecret: z.boolean() }),
    z.object({
      kind: z.literal('sftp'),
      ...sftpFields,
      /** The line to add to ~/.ssh/authorized_keys on the other computer. */
      publicKey: z.string(),
      /** SHA256 fingerprints of the host keys Hangar trusts, to compare on the other computer. */
      hostKeyFingerprints: z.array(z.string()),
    }),
  ]),
})
export type BackupSettingsView = z.infer<typeof backupSettingsView>

export const backupRunView = z.object({
  id: z.uuid(),
  kind: z.enum(BACKUP_RUN_KINDS),
  status: z.enum(BACKUP_RUN_STATUSES),
  /** The app a restore was for. */
  projectName: z.string().nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  /** New data the backup added to the repository, after deduplication. */
  bytesAdded: z.number().nullable(),
  /** What was copied in all, before deduplication. */
  bytesTotal: z.number().nullable(),
  error: z.string().nullable(),
})
export type BackupRunView = z.infer<typeof backupRunView>

export const backupsView = z.object({
  settings: backupSettingsView.nullable(),
  runs: z.array(backupRunView),
  /** When the next nightly backup starts; null while off. */
  nextAt: z.string().nullable(),
  lastSuccessAt: z.string().nullable(),
  lastCheckAt: z.string().nullable(),
})
export type BackupsView = z.infer<typeof backupsView>

/** One point an app can go back to: the volumes copied by one backup. */
export const appBackupPoint = z.object({
  runId: z.uuid(),
  at: z.string(),
  bytes: z.number(),
  volumes: z.array(z.string()),
})
export const appBackupsView = z.object({
  /** Whether backups are on for the computer. */
  enabled: z.boolean(),
  points: z.array(appBackupPoint),
  /** Volumes this app keeps that backups copy. */
  volumes: z.number(),
})
export type AppBackupsView = z.infer<typeof appBackupsView>
export const restoreInput = z.object({ runId: z.uuid() })

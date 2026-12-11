import { z } from 'zod'

// Moving an app to another Hangar (D71): its settings, env vars, jobs and kept folders go into one
// file, encrypted with a passphrase the person chooses, and another Hangar makes the app from it.

/** The file's name ends with this, so it is easy to tell apart from a backup. */
export const APP_ARCHIVE_EXTENSION = '.hangar'

/** Large enough for a photo library; the other Hangar refuses anything bigger. */
export const APP_ARCHIVE_MAX_BYTES = 50 * 1024 ** 3

export const ARCHIVE_PASSPHRASE_MIN = 10

export const archivePassphrase = z
  .string()
  .min(ARCHIVE_PASSPHRASE_MIN, {
    error: `Use at least ${ARCHIVE_PASSPHRASE_MIN} characters, so the file is hard to open without it.`,
  })
  .max(200)

export const exportAppInput = z.object({ passphrase: archivePassphrase })

export const exportAppResult = z.object({
  /** Opens the file once, for a short while, at `/api/moves/<downloadId>`. */
  downloadId: z.string(),
  fileName: z.string(),
  bytes: z.number().int().nonnegative(),
  /** What the file leaves out, in plain words. */
  notes: z.array(z.string()),
})
export type ExportAppResult = z.infer<typeof exportAppResult>

export const importAppResult = z.object({
  projectId: z.uuid(),
  name: z.string(),
  notes: z.array(z.string()),
})
export type ImportAppResult = z.infer<typeof importAppResult>

/** Where the browser sends the file, and the headers that go with it. */
export const APP_IMPORT_PATH = '/api/moves/import'
export const APP_IMPORT_PASSPHRASE_HEADER = 'x-hangar-passphrase'
export const APP_IMPORT_NAME_HEADER = 'x-hangar-app-name'

import { z } from 'zod'
import { ARCHIVE_PASSPHRASE_MIN } from './move-limits.ts'

export * from './move-limits.ts'

// Moving an app to another Hangar (D71): its settings, env vars, jobs and kept folders go into one
// file, encrypted with a passphrase the person chooses, and another Hangar makes the app from it.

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

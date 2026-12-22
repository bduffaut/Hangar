// hangar.yml in the Control Tower (Settings → Configuration): read it, check an edit, preview what
// it would change, save and apply it, and see what was applied before. The same steps as
// `hangar config validate / plan / apply / history`, so nobody needs a terminal for them.
import { z } from 'zod'

/** Large enough for any real file; the parser itself refuses more than 1 MB. */
const MAX_TEXT = 1024 * 1024

export const configProblem = z.object({
  path: z.string(),
  line: z.number().int().nullable(),
  message: z.string(),
})
export type ConfigProblemView = z.infer<typeof configProblem>

export const configFile = z.object({
  /** False when the folder for hangar.yml is missing or read-only: config as code is off. */
  available: z.boolean(),
  /** Where the file lives on the server, for people who edit it there. */
  path: z.string(),
  /** Null before Hangar has written the first file. */
  text: z.string().nullable(),
  /** Sent back with a save, so an edit made elsewhere in the meantime is not written over. */
  hash: z.string().nullable(),
  /** The file on disk has an edit Hangar has not applied yet (or could not apply). */
  pending: z.boolean(),
})
export type ConfigFileView = z.infer<typeof configFile>

export const configText = z.object({ text: z.string().max(MAX_TEXT) })

export const configSave = z.object({
  text: z.string().max(MAX_TEXT),
  /** The hash the edit started from. */
  hash: z.string().nullable(),
})

export const configCheck = z.object({
  problems: z.array(configProblem),
  /** What saving would change, one line each, as `hangar config plan` prints them. */
  changes: z.array(z.string()),
  /** Warnings that do not stop a save (an app that could not be resolved, a mass removal). */
  warnings: z.array(z.string()),
})
export type ConfigCheckView = z.infer<typeof configCheck>

export const configApplied = z.object({
  ok: z.boolean(),
  problems: z.array(configProblem),
  changes: z.array(z.string()),
  /** Steps that failed while applying; the rest was applied. */
  failures: z.array(z.string()),
  file: configFile,
})
export type ConfigAppliedView = z.infer<typeof configApplied>

export const configRevision = z.object({
  id: z.string(),
  at: z.string(),
  source: z.enum(['file', 'dashboard', 'cli', 'export', 'editor', 'mcp']),
  changes: z.array(z.string()),
  problems: z.array(z.string()),
})
export const configHistory = z.object({ revisions: z.array(configRevision) })
export type ConfigRevisionView = z.infer<typeof configRevision>

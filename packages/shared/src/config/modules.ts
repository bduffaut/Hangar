// The full hangar.yml schema is the core's plus each installed module's section (D77). The core
// checks `enabled`; each module checks the rest of its section, so a typo in a module setting
// points at its line like any other mistake.
import { z } from 'zod'
import { hangarConfigSchema } from './schema.ts'

/** A module's own settings, without `enabled`. Every field should be optional with a default. */
export type ModuleSettingsSchema = z.ZodObject

/** The schema for a server with these modules installed. */
export function configSchemaWithModules(modules: Record<string, ModuleSettingsSchema>) {
  const installed = Object.keys(modules).sort()
  return hangarConfigSchema.superRefine((config, ctx) => {
    for (const [id, section] of Object.entries(config.modules)) {
      const schema = modules[id]
      if (!schema) {
        ctx.addIssue({
          code: 'custom',
          path: ['modules', id],
          message: installed.length
            ? `is not an installed module (installed: ${installed.join(', ')})`
            : 'is not an installed module (none are installed)',
        })
        continue
      }
      const settings = Object.fromEntries(
        Object.entries(section).filter(([key]) => key !== 'enabled'),
      )
      const parsed = schema.strict().safeParse(settings)
      if (parsed.success) continue
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: 'custom',
          path: ['modules', id, ...issue.path],
          message:
            issue.code === 'unrecognized_keys'
              ? `has no setting ${issue.keys.map((k) => `"${k}"`).join(', ')}`
              : issue.message,
        })
      }
    }
  })
}

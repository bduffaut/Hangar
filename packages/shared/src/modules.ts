// Modules (D77): parts of Hangar that can be turned on and off in hangar.yml. The core lists them
// at /api/modules and the dashboard shows the pages of the ones that are on.
import { z } from 'zod'

/** Where a module's API lives. Its routes answer 404 while it is off. */
export const MODULE_API_PREFIX = '/api/m/'

export const moduleId = z.string().regex(/^[a-z][a-z0-9-]{1,30}$/)

export const modulePage = z.object({
  /** The dashboard path, under /m/<id>. */
  path: z.string(),
  title: z.string(),
  /** A name from the dashboard's icon set. */
  icon: z.string(),
})
export type ModulePage = z.infer<typeof modulePage>

export const moduleView = z.object({
  id: moduleId,
  name: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  pages: z.array(modulePage),
  /** Background services and whether each runs; admins only (members get an empty list). */
  services: z.array(z.object({ name: z.string(), running: z.boolean() })),
})
export type ModuleView = z.infer<typeof moduleView>

export const moduleList = z.object({ modules: z.array(moduleView) })
export const moduleParams = z.object({ id: moduleId })
export const moduleToggle = z.object({ enabled: z.boolean() })
export type ModuleList = z.infer<typeof moduleList>

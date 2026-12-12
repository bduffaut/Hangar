import type { Ctx } from '../../context.ts'
import { getSettings, setSettings } from '../../modules/settings/repo.ts'
import { moduleRegistry } from './index.ts'

/**
 * Turns a module on or off: the same as editing `modules.<id>.enabled` in hangar.yml. The caller
 * writes the file back (scheduleExport in the API, exportNow in the CLI, which exits right after).
 * The worker starts or stops its services on its next pass.
 */
export async function setModuleEnabled(ctx: Ctx, id: string, enabled: boolean) {
  const registry = moduleRegistry(ctx)
  registry.get(id)
  const { modules } = await getSettings(ctx.db)
  await setSettings(ctx.db, { modules: { ...modules, [id]: { ...modules[id], enabled } } })
  registry.forget()
  return registry.view(id, true)
}

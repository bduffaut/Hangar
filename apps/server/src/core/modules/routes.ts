import { contract } from '@hangar/shared'
import { route, type Http } from '../../http/server.ts'
import { getSettings, setSettings } from '../../modules/settings/repo.ts'
import { configSync } from '../config/sync.ts'
import { moduleRegistry } from './index.ts'

export function moduleRoutes(http: Http) {
  const { ctx } = http
  const registry = moduleRegistry(ctx)

  route(http, contract.listModules, async ({ auth }) => ({
    modules: await registry.views(auth?.user.role === 'admin'),
  }))

  // The switch in Settings: the same as editing modules.<id>.enabled in hangar.yml, which the
  // export that follows every change writes into the file.
  route(http, contract.setModuleEnabled, async ({ params, body }) => {
    registry.get(params.id)
    const { modules } = await getSettings(ctx.db)
    await setSettings(ctx.db, {
      modules: { ...modules, [params.id]: { ...modules[params.id], enabled: body.enabled } },
    })
    registry.forget()
    configSync(ctx).scheduleExport()
    return registry.view(params.id, true)
  })

  registry.registerRoutes(http)
}

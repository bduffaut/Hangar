import { contract } from '@hangar/shared'
import { route, type Http } from '../../http/server.ts'
import { configSync } from '../config/sync.ts'
import { moduleRegistry } from './index.ts'
import { setModuleEnabled } from './toggle.ts'

export function moduleRoutes(http: Http) {
  const { ctx } = http
  const registry = moduleRegistry(ctx)

  route(http, contract.listModules, async ({ auth }) => ({
    modules: await registry.views(auth?.user.role === 'admin'),
  }))

  // The switch in Settings: the same as editing modules.<id>.enabled in hangar.yml, which the
  // export that follows every change writes into the file.
  route(http, contract.setModuleEnabled, async ({ params, body }) => {
    const view = await setModuleEnabled(ctx, params.id, body.enabled)
    configSync(ctx).scheduleExport()
    return view
  })

  registry.registerRoutes(http)
}

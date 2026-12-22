import { contract } from '@hangar/shared'
import type { ModuleHandle } from '../../../core/modules/types.ts'
import { type Http, route } from '../../../http/server.ts'
import type { RadarSettings } from '../settings.ts'
import { endSession, watchActivity } from './activity.ts'
import { lookAtConnections, watchConnections } from './connections.ts'
import {
  blockAddress,
  setAutoBlock,
  unblockAddress,
  watchAddress,
  watchAddresses,
  watchBlocks,
  watchLive,
  watchOverview,
} from './service.ts'

/** The watch (D101). Admins only: it shows who visited every app, and who did what. */
export function watchRoutes(http: Http, module: ModuleHandle<RadarSettings>) {
  const { ctx } = http
  route(http, contract.watchOverview, async ({ auth, query }) =>
    watchOverview(ctx, auth.user.id, await module.settings(), query.range),
  )
  route(http, contract.watchLive, async ({ query }) => watchLive(ctx, query.after))
  route(http, contract.watchAddresses, ({ query }) => watchAddresses(ctx, query.range, query.show))
  route(http, contract.watchAddress, ({ params }) => watchAddress(ctx, params.address))
  route(http, contract.watchBlocks, () => watchBlocks(ctx))
  route(http, contract.blockAddress, ({ auth, body }) =>
    blockAddress(ctx, auth.user.username, body),
  )
  route(http, contract.unblockAddress, ({ params }) => unblockAddress(ctx, params.id))
  route(http, contract.setAutoBlock, ({ body }) => setAutoBlock(ctx, body.on))
  route(http, contract.watchConnections, () => watchConnections(ctx))
  route(http, contract.checkConnections, async () => {
    await lookAtConnections(ctx)
    return watchConnections(ctx)
  })
  route(http, contract.watchActivity, ({ auth }) => watchActivity(ctx, auth.sessionId))
  route(http, contract.endSession, ({ auth, params }) => endSession(ctx, params.id, auth.sessionId))
}

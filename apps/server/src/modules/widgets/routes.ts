import { contract } from '@hangar/shared'
import { type Http, route } from '../../http/server.ts'
import { usableProject } from '../projects/service.ts'
import { appWidgetView, clearAppWidget, setAppWidget } from './service.ts'

export function widgetRoutes(http: Http) {
  const { ctx } = http

  // The home screen refreshes each widget every half minute; the reading is cached for 20 s.
  route(
    http,
    contract.appWidget,
    async ({ auth, params }) =>
      appWidgetView(ctx, await usableProject(ctx, auth.user.id, params.id)),
    { rateLimit: 60 },
  )

  route(
    http,
    contract.setAppWidget,
    async ({ auth, params, body }) =>
      setAppWidget(ctx, await usableProject(ctx, auth.user.id, params.id), {
        token: body.token,
        entities: body.entities ?? [],
      }),
    { rateLimit: 20 },
  )

  route(http, contract.clearAppWidget, async ({ auth, params }) =>
    clearAppWidget(ctx, await usableProject(ctx, auth.user.id, params.id)),
  )
}

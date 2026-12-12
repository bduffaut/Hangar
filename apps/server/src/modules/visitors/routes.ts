import { contract } from '@hangar/shared'
import { type Http, route } from '../../http/server.ts'
import { usableProject } from '../projects/service.ts'
import { projectVisitors, setVisitorsOn, visitorsSettings } from './service.ts'

export function visitorRoutes(http: Http) {
  const { ctx } = http

  route(http, contract.getVisitors, () => visitorsSettings(ctx))

  route(http, contract.updateVisitors, ({ body }) => setVisitorsOn(ctx, body.on))

  // Each look asks Umami five questions; the tab refreshes every half minute.
  route(
    http,
    contract.projectVisitors,
    async ({ auth, params, query }) =>
      projectVisitors(
        ctx,
        await usableProject(ctx, auth.user.id, params.id),
        query.range,
        auth.user.role === 'admin',
      ),
    { rateLimit: 60 },
  )
}

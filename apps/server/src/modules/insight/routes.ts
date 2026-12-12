import { contract } from '@hangar/shared'
import { type Http, route } from '../../http/server.ts'
import { usableProject } from '../projects/service.ts'
import { projectInsight } from './service.ts'

export function insightRoutes(http: Http) {
  const { ctx } = http
  // The app page asks once a minute while it is open.
  route(
    http,
    contract.projectInsight,
    async ({ auth, params }) =>
      projectInsight(ctx, await usableProject(ctx, auth.user.id, params.id)),
    { rateLimit: 60 },
  )
}

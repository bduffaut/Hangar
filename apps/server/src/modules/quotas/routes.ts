import { contract } from '@hangar/shared'
import { type Http, route } from '../../http/server.ts'
import { peopleApps, quotaOf, quotaUsage } from './service.ts'

export function quotaRoutes(http: Http) {
  const { ctx } = http

  route(http, contract.myQuota, async ({ auth }) => ({
    limits: await quotaOf(ctx, auth.user.id),
    usage: await quotaUsage(ctx, auth.user.id),
  }))

  route(http, contract.peopleApps, () => peopleApps(ctx))
}

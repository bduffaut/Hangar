import { contract } from '@hangar/shared'
import { type Http, route } from '../../http/server.ts'
import { flightStats, health, otherContainers, storageOverview, systemInfo } from './service.ts'

export function systemRoutes(http: Http) {
  const { ctx } = http
  route(http, contract.health, () => health(ctx))
  route(http, contract.systemInfo, () => systemInfo(ctx))
  route(http, contract.storageOverview, () => storageOverview(ctx))
  route(http, contract.otherContainers, () => otherContainers(ctx))
  route(http, contract.flightStats, ({ auth }) => flightStats(ctx, auth.user.id))
}

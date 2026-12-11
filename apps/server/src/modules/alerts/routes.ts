import { contract } from '@hangar/shared'
import { type Http, OK, route } from '../../http/server.ts'
import { markRead } from './repo.ts'
import {
  alertSettingsOf,
  checkChannels,
  listAlertsOf,
  saveAlertSettings,
  testChannel,
} from './service.ts'

export function alertRoutes(http: Http) {
  const { ctx } = http
  route(http, contract.listAlerts, ({ auth }) => listAlertsOf(ctx, auth.user.id))
  route(http, contract.readAlerts, async ({ auth, body }) => {
    await markRead(ctx.db, auth.user.id, body.ids)
    return OK
  })
  route(http, contract.getAlertSettings, ({ auth }) => alertSettingsOf(ctx, auth.user.id))
  route(http, contract.updateAlertSettings, ({ auth, body }) => {
    checkChannels(body)
    return saveAlertSettings(ctx, auth.user.id, body)
  })
  // Each test sends a real message, so a few a minute is plenty.
  route(http, contract.testAlertChannel, ({ body }) => testChannel(ctx, body.channel), {
    rateLimit: 10,
  })
}

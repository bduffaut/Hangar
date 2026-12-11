import { contract } from '@hangar/shared'
import { type Http, route } from '../../http/server.ts'
import { mailSettingsView, saveMailSettings } from './service.ts'

export function mailRoutes(http: Http) {
  const { ctx } = http
  route(http, contract.getMailSettings, () => mailSettingsView(ctx))
  route(http, contract.updateMailSettings, ({ body }) => saveMailSettings(ctx, body.settings))
}

import { contract } from '@hangar/shared'
import { type Http, OK, route } from '../../http/server.ts'
import { usableProject } from '../projects/service.ts'
import {
  appBackups,
  backupsView,
  queueRestore,
  revealBackupPassword,
  saveBackupSettings,
  startBackup,
} from './service.ts'

export function backupRoutes(http: Http) {
  const { ctx } = http
  route(http, contract.getBackups, () => backupsView(ctx))
  route(http, contract.updateBackups, async ({ body }) => {
    await saveBackupSettings(ctx, body)
    return backupsView(ctx)
  })
  route(http, contract.runBackup, async () => {
    await startBackup(ctx)
    return OK
  })
  route(http, contract.revealBackupPassword, () => revealBackupPassword(ctx))
  route(http, contract.appBackups, async ({ auth, params }) =>
    appBackups(ctx, await usableProject(ctx, auth.user.id, params.id)),
  )
  route(http, contract.restoreApp, async ({ auth, params, body }) => {
    await queueRestore(ctx, await usableProject(ctx, auth.user.id, params.id), body.runId)
    return OK
  })
}

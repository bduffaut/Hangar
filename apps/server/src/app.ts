import { configRoutes } from './core/config/routes.ts'
import type { Ctx } from './context.ts'
import { configSync } from './core/config/sync.ts'
import { moduleRoutes } from './core/modules/routes.ts'
import { recordChanges } from './http/changes.ts'
import { createHttpServer } from './http/server.ts'
import { addSecurityHeaders, serveDashboard } from './http/web.ts'
import { addonRoutes } from './modules/addons/routes.ts'
import { authRoutes } from './modules/auth/routes.ts'
import { deploymentRoutes } from './modules/deployments/routes.ts'
import { envVarRoutes } from './modules/env-vars/routes.ts'
import { githubRoutes } from './modules/github/routes.ts'
import { insightRoutes } from './modules/insight/routes.ts'
import { metricsRoutes } from './modules/metrics/routes.ts'
import { projectRoutes } from './modules/projects/routes.ts'
import { quotaRoutes } from './modules/quotas/routes.ts'
import { jobRoutes } from './modules/jobs/routes.ts'
import { alertRoutes } from './modules/alerts/routes.ts'
import { mailRoutes } from './modules/mail/routes.ts'
import { moveRoutes } from './modules/moves/routes.ts'
import { starterRoutes } from './modules/starters/routes.ts'
import { composeRoutes } from './modules/compose/routes.ts'
import { backupRoutes } from './modules/backups/routes.ts'
import { settingsRoutes } from './modules/settings/routes.ts'
import { storageRoutes } from './modules/storage/routes.ts'
import { systemRoutes } from './modules/system/routes.ts'
import { userRoutes } from './modules/users/routes.ts'
import { teamRoutes } from './modules/teams/routes.ts'
import { visitorRoutes } from './modules/visitors/routes.ts'
import { widgetRoutes } from './modules/widgets/routes.ts'
import { webhookRoutes } from './modules/webhooks/routes.ts'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function buildApp(ctx: Ctx) {
  const http = createHttpServer(ctx)
  addSecurityHeaders(http.app)
  // A change through the API ends in hangar.yml (D76): written a moment later, once for a burst.
  const sync = configSync(ctx)
  http.app.addHook('onResponse', async (request, reply) => {
    if (SAFE_METHODS.has(request.method) || reply.statusCode >= 300) return
    if (!request.url.startsWith('/api/') || request.url.startsWith('/api/auth/')) return
    sync.scheduleExport()
  })
  recordChanges(http)
  // Routes go in a child scope so they register after the cookie and rate-limit plugins load.
  http.app.register(async (scope) => {
    const scoped = { ...http, app: scope }
    systemRoutes(scoped)
    authRoutes(scoped)
    userRoutes(scoped)
    teamRoutes(scoped)
    settingsRoutes(scoped)
    githubRoutes(scoped)
    projectRoutes(scoped)
    deploymentRoutes(scoped)
    envVarRoutes(scoped)
    addonRoutes(scoped)
    quotaRoutes(scoped)
    jobRoutes(scoped)
    alertRoutes(scoped)
    mailRoutes(scoped)
    moveRoutes(scoped)
    starterRoutes(scoped)
    composeRoutes(scoped)
    backupRoutes(scoped)
    storageRoutes(scoped)
    visitorRoutes(scoped)
    widgetRoutes(scoped)
    insightRoutes(scoped)
    metricsRoutes(scoped)
    webhookRoutes(scoped)
    moduleRoutes(scoped)
    configRoutes(scoped)
    await serveDashboard(scoped)
  })
  return http.app
}

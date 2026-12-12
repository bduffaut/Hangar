// Instruments (D81): history for the computer and its apps. Prometheus keeps the readings and
// node-exporter reads the computer; core reads the apps itself and answers the dashboard.
import { contract } from '@hangar/shared'
import { defineModule } from '../../core/modules/types.ts'
import { route } from '../../http/server.ts'
import { listProjectRoutes, listProjectsOf } from '../projects/repo.ts'
import { isScrapeToken, readApps, renderExposition, SCRAPE_PATH, scrapeToken } from './exporter.ts'
import { joinRunningApps } from './networks.ts'
import { buildOverview } from './overview.ts'
import { createPrometheusSource } from './readings.ts'
import {
  MODULE_ID,
  nodeExporterService,
  PROMETHEUS,
  prometheusService,
  prometheusUrl,
} from './services.ts'
import { instrumentsSettings } from './settings.ts'

export const instrumentsModule = defineModule({
  id: MODULE_ID,
  name: 'Instruments',
  description:
    "Charts of the computer's CPU, memory, disk and temperature, and each app's own use, over the last hour, day or week.",
  settings: instrumentsSettings,
  // Two more containers and up to 512 MB for Prometheus: an admin turns it on.
  defaultEnabled: false,
  services: [prometheusService, nodeExporterService],
  // Grafana and the like (D83), when they were running before Instruments was turned on.
  tasks: [
    { name: 'join-apps', everyMinutes: 2, run: (ctx) => joinRunningApps(ctx).then(() => {}) },
  ],
  pages: [{ path: '/m/instruments', title: 'Instruments', icon: 'gauge' }],
  routes(http) {
    const { ctx } = http
    const source = createPrometheusSource(prometheusUrl())
    const token = scrapeToken(ctx.config.instanceKey)

    // Prometheus, over the module network only. Anything else gets the same 404 as a wrong path.
    http.allowInternal(SCRAPE_PATH, PROMETHEUS)
    http.app.get(SCRAPE_PATH, async (request, reply) => {
      if (!isScrapeToken(request.headers.authorization, token)) {
        return reply.code(404).send({ error: 'not_found' })
      }
      return reply
        .header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
        .header('cache-control', 'no-store')
        .send(renderExposition(await readApps(ctx)))
    })

    route(http, contract.instrumentsOverview, async ({ query, auth }) => {
      const user = auth!.user
      const admin = user.role === 'admin'
      const projects = admin
        ? await listProjectRoutes(ctx.db)
        : await listProjectsOf(ctx.db, user.id)
      return buildOverview(source, query.range, {
        admin,
        projects: projects.map((p) => ({ id: p.id, name: p.name })),
      })
    })
  },
  commands: [
    {
      name: 'status',
      summary: 'Whether Prometheus answers, and how long it keeps readings',
      async run(ctx, { settings, print }) {
        const ready = await createPrometheusSource(prometheusUrl()).ready()
        print(ready ? 'Prometheus is up.' : 'Prometheus does not answer yet.')
        print(`Keeps readings for ${settings.retention}, read every ${settings.scrapeInterval}.`)
        return ready ? 0 : 1
      },
    },
  ],
})

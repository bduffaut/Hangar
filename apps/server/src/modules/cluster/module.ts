// The cluster module (D90): extra computers that run queued jobs while nobody is using them.
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { CHARTER_FILES, CLUSTER_MODULE_ID, contract } from '@hangar/shared'
import { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { defineModule } from '../../core/modules/types.ts'
import { UserError } from '../../errors.ts'
import { route } from '../../http/server.ts'
import { availability, cameHome, isAway } from './availability.ts'
import { readConnection } from './connection.ts'
import { fits } from './plan.ts'
import { nodeName, overview, removeNode, stopEverything, stopJob, syncQueue } from './service.ts'
import * as store from './store.ts'

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

/** The computer whose key the request carries. */
async function computerOf(ctx: Ctx, authorization: string | undefined) {
  const token = authorization?.match(/^Bearer ([\w-]{20,100})$/)?.[1]
  const computer = token ? await store.computerByTokenHash(ctx.db, hash(token)) : null
  if (!computer) {
    throw new UserError(401, 'unknown_computer', 'Hangar does not know this computer.')
  }
  return computer
}

/** The installer folder: beside the server in the image, at the repository's root in development. */
async function charterFile(name: string): Promise<string | null> {
  for (const root of ['installer', '../../installer']) {
    try {
      return await readFile(path.resolve(root, 'charter', name), 'utf8')
    } catch {
      // The other place.
    }
  }
  return null
}

const later = (ctx: Ctx) =>
  void syncQueue(ctx).catch((error: unknown) =>
    ctx.log.warn({ err: error }, 'Could not update the job queue'),
  )

async function found<T>(row: Promise<T | null>): Promise<T> {
  const value = await row
  if (!value) throw new UserError(404, 'not_found', 'That is gone. Reload the page.')
  return value
}

export const clusterModule = defineModule({
  id: CLUSTER_MODULE_ID,
  name: 'Computers',
  description:
    'Lets another computer, such as a gaming PC, run queued jobs while nobody is using it. Needs `sudo hangar-cluster` on the server once.',
  settings: z.object({}),
  defaultEnabled: false,
  pages: [{ path: '/m/cluster', title: 'Computers', icon: 'deployment' }],
  services: [
    {
      name: 'queue',
      ensure: async () => {},
      stop: (ctx) => stopEverything(ctx),
      running: async (ctx) => (await readConnection(ctx.config.configDir)) !== null,
    },
  ],
  // Reports drive the queue; this notices computers that stopped reporting.
  tasks: [{ name: 'queue', everyMinutes: 1, run: (ctx) => syncQueue(ctx) }],
  routes(http) {
    const { ctx } = http

    route(http, contract.clusterOverview, () => overview(ctx))

    route(http, contract.addComputer, async ({ body, request }) => {
      if ((await store.listComputers(ctx.db)).some((c) => c.name === body.name)) {
        throw new UserError(409, 'name_taken', `There is already a computer called ${body.name}.`)
      }
      const token = randomBytes(24).toString('base64url')
      await store.insertComputer(ctx.db, body.name, hash(token))
      const url = request.headers.origin!
      return {
        command: `curl -fsSL ${url}/api/m/cluster/files/setup.sh | sudo bash -s -- ${url} ${token}`,
        overview: await overview(ctx),
      }
    })

    route(http, contract.updateComputer, async ({ params, body }) => {
      await found(store.getComputer(ctx.db, params.id))
      const away =
        body.awayUntil === undefined
          ? {}
          : {
              awayUntil: body.awayUntil ? new Date(body.awayUntil) : null,
              awaySetAt: body.awayUntil ? new Date() : null,
            }
      await store.updateComputer(ctx.db, params.id, {
        ...away,
        ...(body.paused === undefined ? {} : { paused: body.paused }),
        ...(body.idleMinutes === undefined ? {} : { idleMinutes: body.idleMinutes }),
      })
      later(ctx)
      return overview(ctx)
    })

    route(http, contract.removeComputer, async ({ params }) => {
      const computer = await found(store.getComputer(ctx.db, params.id))
      for (const job of await store.activeJobs(ctx.db)) {
        if (job.status !== 'running' || job.computerId !== computer.id) continue
        await stopJob(ctx, job)
        await store.moveJob(ctx.db, job.id, 'running', { status: 'waiting', startedAt: null })
      }
      await removeNode(ctx, computer)
      await store.deleteComputer(ctx.db, computer.id)
      return overview(ctx)
    })

    route(http, contract.queueJob, async ({ body }) => {
      const reported = (await store.listComputers(ctx.db)).flatMap((c) =>
        c.report ? [{ ...c.report, gpu: !!c.report.gpu }] : [],
      )
      if (reported.length && !reported.some((c) => fits(body, c))) {
        throw new UserError(
          400,
          'too_big',
          'No computer has that much. Ask for fewer cores, less memory, or no graphics card.',
        )
      }
      await store.insertJob(ctx.db, body)
      later(ctx)
      return overview(ctx)
    })

    route(http, contract.cancelQueueJob, async ({ params }) => {
      const job = await found(store.getJob(ctx.db, params.id))
      await stopJob(ctx, job)
      const cancelled = { status: 'cancelled' as const, note: null, finishedAt: new Date() }
      if (!(await store.moveJob(ctx.db, job.id, 'waiting', cancelled))) {
        await store.moveJob(ctx.db, job.id, 'running', cancelled)
      }
      return overview(ctx)
    })

    route(http, contract.retryQueueJob, async ({ params }) => {
      const job = await found(store.getJob(ctx.db, params.id))
      const again = { status: 'waiting' as const, note: null, startedAt: null, finishedAt: null }
      if (job.status !== 'waiting' && job.status !== 'running') {
        await store.moveJob(ctx.db, job.id, job.status, again)
        later(ctx)
      }
      return overview(ctx)
    })

    route(http, contract.removeQueueJob, async ({ params }) => {
      const job = await found(store.getJob(ctx.db, params.id))
      await stopJob(ctx, job)
      await store.deleteJob(ctx.db, job.id)
      return overview(ctx)
    })

    route(http, contract.agentReport, async ({ body, request }) => {
      const computer = await computerOf(ctx, request.headers.authorization)
      const now = new Date()
      const next = { ...computer, report: body, reportedAt: now }
      // Signing in while away means someone is home: away mode is over.
      const home = cameHome(next)
      await store.updateComputer(ctx.db, computer.id, {
        report: body,
        reportedAt: now,
        ...(home ? { awayUntil: null, awaySetAt: null } : {}),
      })
      // Right away, so a job stops within seconds of someone coming back.
      later(ctx)
      const running = (await store.activeJobs(ctx.db)).some(
        (j) => j.status === 'running' && j.computerId === computer.id,
      )
      return { state: availability(next, now), keepAwake: isAway(next, now) || running }
    })

    route(http, contract.agentJoin, async ({ request }) => {
      const computer = await computerOf(ctx, request.headers.authorization)
      const connection = await readConnection(ctx.config.configDir)
      if (!connection) {
        throw new UserError(
          409,
          'no_cluster',
          'The server is not ready. Run sudo hangar-cluster on it first.',
        )
      }
      return {
        name: nodeName(computer),
        server: connection.server,
        token: connection.joinToken,
        version: connection.version,
      }
    })

    // The setup script and what it installs. No secrets: the key is on the command line.
    http.app.get('/api/m/cluster/files/:name', async (request, reply) => {
      const { name } = request.params as { name: string }
      const known = (CHARTER_FILES as readonly string[]).includes(name)
      const text = known ? await charterFile(name) : null
      if (text === null) throw new UserError(404, 'not_found', 'There is no such file.')
      return reply.type('text/plain; charset=utf-8').send(text)
    })
  },
})

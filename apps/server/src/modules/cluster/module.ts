// The cluster module (D90): extra computers that run queued jobs while nobody is using them.
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  CHARTER_FILES,
  CLUSTER_MODULE_ID,
  clusterIdParams,
  contract,
  TERMINAL_CLOSE,
  terminalQuery,
} from '@hangar/shared'
import { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { defineModule } from '../../core/modules/types.ts'
import { UserError } from '../../errors.ts'
import { authenticate, isTailscaleRequest, parseInput, route } from '../../http/server.ts'
import { acceptWebSocket } from '../../http/websocket.ts'
import { isSessionCurrent } from '../auth/service.ts'
import { availability, cameHome, isAway } from './availability.ts'
import { readConnection } from './connection.ts'
import { fits } from './plan.ts'
import { nodeName, overview, removeNode, stopEverything, stopJob, syncQueue } from './service.ts'
import * as store from './store.ts'
import { terminals } from './terminal.ts'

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
  pages: [{ path: '/m/cluster', title: 'Computers', icon: 'monitor' }],
  services: [
    {
      name: 'queue',
      ensure: async () => {},
      stop: async (ctx) => {
        terminals.closeAll()
        await stopEverything(ctx)
      },
      running: async (ctx) => (await readConnection(ctx.config.configDir)) !== null,
    },
  ],
  // Reports drive the queue; this notices computers that stopped reporting.
  tasks: [{ name: 'queue', everyMinutes: 1, run: (ctx) => syncQueue(ctx) }],
  routes(http) {
    const { ctx } = http
    terminals.useLog(ctx.log)
    http.app.addHook('onClose', async () => terminals.closeAll())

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

    route(http, contract.updateComputer, async ({ params, body, request }) => {
      const computer = await found(store.getComputer(ctx.db, params.id))
      // Kept programs run commands on the computer, so they get the terminal's protections.
      const opensShell = body.kept !== undefined || body.terminal === true
      if (opensShell && !isTailscaleRequest(request, ctx.config)) {
        throw new UserError(
          403,
          'tailscale_only',
          'This can only be changed over Tailscale. Open Hangar at its Tailscale address.',
        )
      }
      if (body.kept?.length && !(body.terminal ?? computer.terminal)) {
        throw new UserError(
          409,
          'terminal_off',
          'Switch the terminal on for this computer before keeping a program running.',
        )
      }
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
        ...(body.terminal === undefined ? {} : { terminal: body.terminal }),
        ...(body.kept === undefined ? {} : { kept: body.kept }),
      })
      if (body.terminal === false) {
        terminals.closeBrowsers(params.id, TERMINAL_CLOSE.off, 'The terminal was switched off.')
      }
      // Switching the terminal off also stops keeping programs running; the list is remembered.
      if (body.kept !== undefined || body.terminal !== undefined) {
        const on = body.terminal ?? computer.terminal
        terminals.setKept(
          params.id,
          on ? (body.kept ?? computer.kept) : [],
          on ? [] : computer.kept,
        )
      }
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
      terminals.detach(computer.id, TERMINAL_CLOSE.notFound, 'That computer was removed.')
      await store.deleteComputer(ctx.db, computer.id)
      return overview(ctx)
    })

    route(http, contract.endTerminalSession, async ({ params }) => {
      const computer = await found(store.getComputer(ctx.db, params.id))
      if (!terminals.endSession(computer.id, params.name)) {
        throw new UserError(409, 'offline', 'The computer is not connected, so nothing was ended.')
      }
      return overview(ctx)
    })

    // The computer's terminal agent: one connection, over which core opens terminals (D91).
    http.app.get('/api/m/cluster/agent/link', async (request, reply) => {
      const computer = await computerOf(ctx, request.headers.authorization)
      const agent = acceptWebSocket(request, reply)
      terminals.attachAgent(computer.id, agent, computer.terminal ? computer.kept : [])
      // Switched off while it was away: what it was keeping is ended now.
      if (!computer.terminal) terminals.setKept(computer.id, [], computer.kept)
    })

    // A terminal in the browser: admins only, over Tailscale only (D91).
    http.app.get('/api/m/cluster/computers/:id/terminal', async (request, reply) => {
      // A WebSocket is a GET, which the request gate does not check the origin of; another site
      // must never be able to open one with the admin's cookie.
      const origin = request.headers.origin
      if (!origin || !(await http.access.get()).origins.has(origin)) {
        throw new UserError(403, 'bad_origin', 'This request did not come from the Control Tower.')
      }
      const session = await authenticate(ctx, request, reply)
      if (session.user.role !== 'admin') {
        throw new UserError(403, 'admin_only', 'Only an admin can do this.')
      }
      const { id } = parseInput(clusterIdParams, request.params)
      const query = parseInput(terminalQuery, request.query)
      const browser = acceptWebSocket(request, reply)
      if (!isTailscaleRequest(request, ctx.config)) {
        return browser.close(
          TERMINAL_CLOSE.notPrivate,
          'The terminal opens only over Tailscale. Open Hangar at its Tailscale address.',
        )
      }
      const computer = await store.getComputer(ctx.db, id)
      if (!computer) return browser.close(TERMINAL_CLOSE.notFound, 'That computer is gone.')
      if (!computer.terminal) {
        return browser.close(
          TERMINAL_CLOSE.off,
          'The terminal is switched off for this computer. Switch it on under Computers.',
        )
      }
      if (!terminals.open(computer.id, browser, query)) return
      ctx.log.info(
        { computer: computer.name, session: query.session, user: session.user.id },
        'A terminal was opened',
      )
      // Signing out, a password change or a lost admin role ends the terminal too.
      const recheck = setInterval(() => {
        isSessionCurrent(ctx, session)
          .then((current) => {
            if (!current) browser.close(TERMINAL_CLOSE.forbidden, 'You were signed out.')
          })
          .catch(() => {})
      }, 60_000)
      browser.onClose(() => clearInterval(recheck))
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
      return {
        state: availability(next, now),
        keepAwake: isAway(next, now) || running,
        keepJobs: await store.jobIds(ctx.db),
      }
    })

    route(http, contract.agentJoin, async ({ request }) => {
      const computer = await computerOf(ctx, request.headers.authorization)
      // Its first report comes after it joined. From then on it has no use for the join key, and
      // neither does anyone who got hold of its own.
      if (computer.report) {
        throw new UserError(
          409,
          'already_joined',
          'This computer has already joined. To set it up again, remove it in Hangar and add it anew.',
        )
      }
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

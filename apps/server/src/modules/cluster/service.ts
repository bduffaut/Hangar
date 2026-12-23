// Charter nodes (D90): carries the plan out. Runs after every report from a computer and once a
// minute, one at a time across processes.
import {
  type ClusterOverview,
  computerName,
  type ComputerState,
  type QueueJobCreate,
  type QueueJobView,
} from '@hangar/shared'
import { createHash, randomBytes } from 'node:crypto'
import type { Ctx } from '../../context.ts'
import { createHttpKubeApi, type KubeApi } from '../../core/runtime/kubernetes/api.ts'
import { withAdvisoryLock } from '../../db/lock.ts'
import { availability, takesJobs, watcherMissing } from './availability.ts'
import { type ClusterConnection, readConnection } from './connection.ts'
import { GRACE_SECONDS, jobManifest, kubeJobName, NAMESPACE } from './manifest.ts'
import { fits, type PlanComputer, type PlanJob, plan } from './plan.ts'
import { UserError } from '../../errors.ts'
import * as store from './store.ts'
import { terminals } from './terminal.ts'

const LOG_LINES = 200

/** A computer's key, and what Hangar keeps of it. */
export const keyHash = (key: string) => createHash('sha256').update(key).digest('hex')
export const newKey = () => randomBytes(24).toString('base64url')

/**
 * Gives the server's own terminal agent a key (D105), for `sudo hangar-terminal` on the server.
 * Running it again gives a new key and keeps the rest. Named after the machine when it can be.
 */
export async function addServer(
  ctx: Ctx,
  hostname: string,
): Promise<{ key: string; name: string }> {
  const key = newKey()
  const existing = await store.serverComputer(ctx.db)
  if (existing) {
    await store.updateComputer(ctx.db, existing.id, { tokenHash: keyHash(key) })
    return { key, name: existing.name }
  }
  const taken = new Set((await store.listComputers(ctx.db)).map((c) => c.name))
  const wanted = hostname.split('.')[0]!.toLowerCase()
  const name = [wanted, 'server', 'hangar-server', `server-${randomBytes(3).toString('hex')}`].find(
    (n) => computerName.safeParse(n).success && !taken.has(n),
  )!
  await store.insertComputer(ctx.db, name, keyHash(key), true)
  return { key, name }
}

/** Forgets the server's terminal. Its agent is stopped by the script that asks for this. */
export async function forgetServer(ctx: Ctx): Promise<void> {
  const existing = await store.serverComputer(ctx.db)
  if (existing) await store.deleteComputer(ctx.db, existing.id)
}

/** The server has no jobs agent, so its terminal's connection says whether it is there. */
const serverState = (c: store.Computer): ComputerState =>
  terminals.connected(c.id) ? 'idle' : c.reportedAt ? 'offline' : 'never'

let cached: { key: string; api: KubeApi } | null = null

async function cluster(ctx: Ctx): Promise<{ api: KubeApi; connection: ClusterConnection } | null> {
  const connection = await readConnection(ctx.config.configDir)
  if (!connection) return null
  const key = `${connection.server} ${connection.token}`
  if (cached?.key !== key) cached = { key, api: createHttpKubeApi(connection) }
  return { api: cached.api, connection }
}

/** The node's name in the cluster. The id keeps a re-added computer from clashing with its past. */
export const nodeName = (computer: { id: string; name: string }) =>
  `${computer.name}-${computer.id.slice(-6)}`

const jobsPath = `/apis/batch/v1/namespaces/${NAMESPACE}/jobs`
const podsPath = `/api/v1/namespaces/${NAMESPACE}/pods`

interface KubeNode {
  spec?: { unschedulable?: boolean }
  status?: { conditions?: { type: string; status: string }[] }
}

/** Whether the node answers, after making it take work or not as `open` says. */
async function setNode(api: KubeApi, node: string, open: boolean): Promise<boolean> {
  const found = await api.request('GET', `/api/v1/nodes/${node}`)
  if (found.status !== 200) return false
  const body = found.body as KubeNode
  if (!!body.spec?.unschedulable === open) {
    await api.request(
      'PATCH',
      `/api/v1/nodes/${node}`,
      { spec: { unschedulable: !open } },
      { patch: true },
    )
  }
  return !!body.status?.conditions?.some((c) => c.type === 'Ready' && c.status === 'True')
}

interface Seen {
  state: NonNullable<PlanJob['seen']>
  note: string | null
}

interface KubePods {
  items?: {
    metadata: { name: string }
    status?: {
      containerStatuses?: {
        state?: {
          waiting?: { reason?: string; message?: string }
          terminated?: { reason?: string; exitCode?: number }
        }
      }[]
    }
  }[]
}

const podsOf = async (api: KubeApi, name: string) => {
  const found = await api.request('GET', `${podsPath}?labelSelector=job-name%3D${name}`)
  return found.status === 200 ? ((found.body as KubePods).items ?? []) : []
}

/** Image problems never fix themselves, so the job fails with the reason instead of waiting. */
const BAD_IMAGE = ['ErrImagePull', 'ImagePullBackOff', 'InvalidImageName', 'CreateContainerError']

/** A job that has not begun by now never will: no room, or a runtime the computer lacks. */
const START_WITHIN_MS = 30 * 60_000

async function look(api: KubeApi, name: string, startedAt: Date | null, now: Date): Promise<Seen> {
  const found = await api.request('GET', `${jobsPath}/${name}`)
  if (found.status === 404) return { state: 'missing', note: null }
  if (found.status !== 200) return { state: 'running', note: null }
  const status = (found.body as { status?: { succeeded?: number; failed?: number } }).status
  if (status?.succeeded) return { state: 'succeeded', note: null }
  const container = (await podsOf(api, name))[0]?.status?.containerStatuses?.[0]?.state
  if (status?.failed) {
    const end = container?.terminated
    return {
      state: 'failed',
      note:
        end?.reason === 'OOMKilled'
          ? 'It ran out of memory. Give it more and retry.'
          : `It ended with exit code ${end?.exitCode ?? 'unknown'}. Its log says why.`,
    }
  }
  const waiting = container?.waiting
  if (waiting?.reason && BAD_IMAGE.includes(waiting.reason)) {
    return {
      state: 'failed',
      note: `The image could not be started: ${(waiting.message ?? waiting.reason).slice(0, 200)}`,
    }
  }
  const begun = container && !waiting
  if (!begun && startedAt && now.getTime() - startedAt.getTime() > START_WITHIN_MS) {
    const why = waiting?.reason ? ` (${waiting.reason})` : ''
    return {
      state: 'failed',
      note: `It did not start within 30 minutes${why}. Check its image, cores, memory and graphics card.`,
    }
  }
  return { state: 'running', note: null }
}

/** Best effort: a computer that went away cannot be asked, and its job must still be let go. */
async function logOf(api: KubeApi, name: string): Promise<string | null> {
  try {
    const pod = (await podsOf(api, name))[0]?.metadata.name
    if (!pod) return null
    const log = await api.request('GET', `${podsPath}/${pod}/log?tailLines=${LOG_LINES}`)
    if (log.status !== 200) return null
    const text = typeof log.body === 'string' ? log.body : JSON.stringify(log.body)
    return text.slice(-20_000)
  } catch {
    return null
  }
}

const removeFromCluster = (api: KubeApi, name: string) =>
  api.request(
    'DELETE',
    `${jobsPath}/${name}?propagationPolicy=Background&gracePeriodSeconds=${GRACE_SECONDS}`,
  )

const REQUEUED: Record<string, string> = {
  in_use: 'Stopped because the computer is in use. It will start again when it is free.',
  paused: 'Stopped because the computer was paused. It will start again.',
  offline: 'The computer stopped answering. It will start again.',
  lost: 'It went missing from the cluster and will start again.',
}

const planComputer = (row: store.Computer, state: ComputerState, ready: boolean): PlanComputer => ({
  id: row.id,
  name: row.name,
  node: nodeName(row),
  state,
  nodeReady: ready,
  cores: row.report?.cores ?? 0,
  memoryGb: row.report?.memoryGb ?? 0,
  gpu: !!row.report?.gpu,
})

const syncing = new WeakMap<Ctx, { current: Promise<void>; next: Promise<void> | null }>()

/** One at a time, with at most one more waiting: reports come every few seconds. */
export function syncQueue(ctx: Ctx): Promise<void> {
  const going = syncing.get(ctx)
  if (going) {
    going.next ??= going.current.catch(() => {}).then(() => syncQueue(ctx))
    return going.next
  }
  const current = syncOnce(ctx).finally(() => syncing.delete(ctx))
  syncing.set(ctx, { current, next: null })
  return current
}

async function syncOnce(ctx: Ctx, now = new Date()): Promise<void> {
  const found = await cluster(ctx)
  if (!found) return
  const { api } = found
  await withAdvisoryLock(ctx.db, 'cluster', async () => {
    const computers: PlanComputer[] = []
    for (const row of await store.listComputers(ctx.db)) {
      if (row.isServer) continue
      const state = availability(row, now)
      const ready = await setNode(api, nodeName(row), takesJobs(state))
      computers.push(planComputer(row, state, ready))
    }
    const rows = await store.activeJobs(ctx.db)
    const seen = new Map<string, Seen>()
    for (const job of rows) {
      if (job.status === 'running')
        seen.set(job.id, await look(api, kubeJobName(job), job.startedAt, now))
    }
    const jobs: PlanJob[] = rows.map((job) => ({
      id: job.id,
      computerId: job.computerId,
      status: job.status as 'waiting' | 'running',
      cores: job.cores,
      memoryGb: job.memoryGb,
      gpu: job.gpu,
      seen: seen.get(job.id)?.state,
    }))
    for (const action of plan(computers, jobs)) {
      const job = rows.find((j) => j.id === action.jobId)!
      if (action.do === 'start') {
        const computer = computers.find((c) => c.id === action.computerId)!
        const attempts = job.attempts + 1
        const made = await api.request(
          'POST',
          jobsPath,
          jobManifest({ ...job, attempts }, computer.node),
        )
        if (made.status >= 300 && made.status !== 409) {
          ctx.log.warn({ status: made.status, job: job.name }, 'The cluster refused a job')
          // Refused for what it is: trying the same again would hold up every job behind it.
          if (made.status === 400 || made.status === 422) {
            await store.moveJob(ctx.db, job.id, 'waiting', {
              status: 'failed',
              note: 'The cluster did not accept this job. Check its image, cores and memory.',
              finishedAt: now,
            })
          }
          continue
        }
        const started = await store.moveJob(ctx.db, job.id, 'waiting', {
          status: 'running',
          computerId: computer.id,
          attempts,
          note: null,
          startedAt: now,
        })
        // Cancelled or deleted while it was being made: nothing would ever stop it otherwise.
        if (!started) await removeFromCluster(api, kubeJobName({ id: job.id, attempts }))
        continue
      }
      const name = kubeJobName(job)
      const log = await logOf(api, name)
      await removeFromCluster(api, name)
      await store.moveJob(ctx.db, job.id, 'running', {
        ...(log === null ? {} : { log }),
        ...(action.do === 'finish'
          ? { status: action.status, note: seen.get(job.id)?.note ?? null, finishedAt: now }
          : { status: 'waiting', note: REQUEUED[action.why]!, startedAt: null }),
      })
    }
  })
}

/** Stops a running job in the cluster, keeping what it printed. */
export async function stopJob(ctx: Ctx, job: store.Job): Promise<void> {
  const found = await cluster(ctx)
  if (!found || job.status !== 'running') return
  const name = kubeJobName(job)
  const log = await logOf(found.api, name)
  await removeFromCluster(found.api, name)
  if (log !== null) await store.moveJob(ctx.db, job.id, 'running', { log })
}

/** Takes a job off the queue, stopping it if it runs. False when it had ended already. */
export async function cancelJob(ctx: Ctx, job: store.Job): Promise<boolean> {
  const cancelled = { status: 'cancelled' as const, note: null, finishedAt: new Date() }
  if (await store.moveJob(ctx.db, job.id, 'waiting', cancelled)) return true
  // Read again: it may have started since `job` was, and then the cluster has to be told.
  const current = await store.getJob(ctx.db, job.id)
  if (current?.status !== 'running') return false
  await stopJob(ctx, current)
  return store.moveJob(ctx.db, job.id, 'running', cancelled)
}

export async function removeNode(ctx: Ctx, computer: store.Computer): Promise<void> {
  if (computer.isServer) return
  const found = await cluster(ctx)
  await found?.api.request('DELETE', `/api/v1/nodes/${nodeName(computer)}`)
}

/** When the module is turned off, nothing may keep running unwatched. */
export async function stopEverything(ctx: Ctx): Promise<void> {
  for (const job of await store.activeJobs(ctx.db)) {
    if (job.status !== 'running') continue
    await stopJob(ctx, job)
    await store.moveJob(ctx.db, job.id, 'running', {
      status: 'waiting',
      note: 'Stopped because Computers was turned off.',
      startedAt: null,
    })
  }
}

/** Carries the plan out soon, without anyone waiting for it. */
export const later = (ctx: Ctx) =>
  void syncQueue(ctx).catch((error: unknown) =>
    ctx.log.warn({ err: error }, 'Could not update the job queue'),
  )

/** Adds a job to the queue, unless no computer could ever run it. Returns its id. */
export async function queueJob(ctx: Ctx, job: Required<QueueJobCreate>): Promise<string> {
  const reported = (await store.listComputers(ctx.db)).flatMap((c) =>
    c.report ? [{ ...c.report, gpu: !!c.report.gpu }] : [],
  )
  if (reported.length && !reported.some((c) => fits(job, c))) {
    throw new UserError(
      400,
      'too_big',
      'No computer has that much. Ask for fewer cores, less memory, or no graphics card.',
    )
  }
  const id = await store.insertJob(ctx.db, job)
  later(ctx)
  return id
}

export async function overview(ctx: Ctx, now = new Date()): Promise<ClusterOverview> {
  const [computers, jobs, connection] = await Promise.all([
    store.listComputers(ctx.db),
    store.recentJobs(ctx.db),
    readConnection(ctx.config.configDir),
  ])
  const names = new Map(computers.map((c) => [c.id, c.name]))
  const working = new Set(jobs.filter((j) => j.status === 'running').map((j) => j.computerId))
  return {
    ready: connection !== null,
    computers: computers.map((c) => {
      const state = c.isServer ? serverState(c) : availability(c, now)
      return {
        id: c.id,
        name: c.name,
        isServer: c.isServer,
        state: working.has(c.id) && takesJobs(state) ? 'working' : state,
        cores: c.report?.cores ?? null,
        memoryGb: c.report?.memoryGb ?? null,
        gpu: c.report?.gpu ?? null,
        lastSeenAt: c.reportedAt?.toISOString() ?? null,
        awayUntil: c.awayUntil && c.awayUntil > now ? c.awayUntil.toISOString() : null,
        paused: c.paused,
        idleMinutes: c.idleMinutes,
        watcherMissing: state === 'in_use' && watcherMissing(c),
        health: c.report?.health ?? null,
        terminal: terminals.view(c.id, c.terminal, c.kept),
      }
    }),
    jobs: jobs.map((j): QueueJobView => ({
      id: j.id,
      name: j.name,
      image: j.image,
      command: j.command,
      cores: j.cores,
      memoryGb: j.memoryGb,
      gpu: j.gpu,
      status: j.status,
      computer: j.computerId ? (names.get(j.computerId) ?? null) : null,
      note: j.note,
      log: j.log,
      createdAt: j.createdAt.toISOString(),
      startedAt: j.startedAt?.toISOString() ?? null,
      finishedAt: j.finishedAt?.toISOString() ?? null,
    })),
  }
}

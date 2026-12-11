import { and, eq, gte, lt, sql } from 'drizzle-orm'
import type { Db } from '../../db/client.ts'
import { addressSamples, appSamples, uptimeDays } from '../../db/schema.ts'

/** Samples are kept this long; the app page shows the last day. */
export const KEEP_MS = 24 * 60 * 60_000
/** Samples are averaged into buckets of this many seconds for the page. */
export const BUCKET_SECONDS = 300

export async function saveAppSamples(
  db: Db,
  rows: { projectId: string; at: Date; cpuPercent: number; memoryBytes: number }[],
): Promise<void> {
  if (rows.length === 0) return
  await db.insert(appSamples).values(rows).onConflictDoNothing()
}

export async function saveAddressSample(
  db: Db,
  row: { projectId: string; hostname: string; live: boolean; responseMs: number | null },
): Promise<void> {
  const at = new Date()
  await db
    .insert(addressSamples)
    .values({ ...row, at })
    .onConflictDoNothing()
  const live = row.live ? 1 : 0
  await db
    .insert(uptimeDays)
    .values({ projectId: row.projectId, day: dayOf(at), checks: 1, live })
    .onConflictDoUpdate({
      target: [uptimeDays.projectId, uptimeDays.day],
      set: { checks: sql`${uptimeDays.checks} + 1`, live: sql`${uptimeDays.live} + ${live}` },
    })
}

/** The UTC day of a time, as YYYY-MM-DD. */
export const dayOf = (at: Date) => at.toISOString().slice(0, 10)

/** Uptime is kept this many days. */
export const UPTIME_KEEP_DAYS = 400

/** One more minute for each app that should be running, counted up when it was. */
export async function saveUptimeMinutes(
  db: Db,
  rows: { projectId: string; up: boolean }[],
  at = new Date(),
): Promise<void> {
  const day = dayOf(at)
  for (const row of rows) {
    const up = row.up ? 1 : 0
    await db
      .insert(uptimeDays)
      .values({ projectId: row.projectId, day, minutesExpected: 1, minutesUp: up })
      .onConflictDoUpdate({
        target: [uptimeDays.projectId, uptimeDays.day],
        set: {
          minutesExpected: sql`${uptimeDays.minutesExpected} + 1`,
          minutesUp: sql`${uptimeDays.minutesUp} + ${up}`,
        },
      })
      .catch(() => {})
  }
  await db
    .delete(uptimeDays)
    .where(lt(uptimeDays.day, dayOf(new Date(at.getTime() - UPTIME_KEEP_DAYS * 86_400_000))))
}

export interface UptimeRow {
  day: string
  minutesExpected: number
  minutesUp: number
  checks: number
  live: number
}

/** One app's uptime rows from a day on, oldest first. */
export async function uptimeRows(db: Db, projectId: string, fromDay: string): Promise<UptimeRow[]> {
  return db
    .select({
      day: uptimeDays.day,
      minutesExpected: uptimeDays.minutesExpected,
      minutesUp: uptimeDays.minutesUp,
      checks: uptimeDays.checks,
      live: uptimeDays.live,
    })
    .from(uptimeDays)
    .where(and(eq(uptimeDays.projectId, projectId), gte(uptimeDays.day, fromDay)))
    .orderBy(uptimeDays.day)
}

/** Forgets samples older than a day. */
export async function pruneSamples(db: Db, now = Date.now()): Promise<void> {
  const before = new Date(now - KEEP_MS)
  await db.delete(appSamples).where(lt(appSamples.at, before))
  await db.delete(addressSamples).where(lt(addressSamples.at, before))
}

// Times come back as epoch milliseconds, so nothing depends on how Postgres prints a timestamp.
const ms = (column: string) => sql.raw(`(extract(epoch from ${column}) * 1000)::float8`)

/** CPU and memory of one app per bucket, oldest first. */
export async function appSeries(db: Db, projectId: string, since: Date) {
  const { rows } = await db.execute<{ bucket: number; cpu: number; memory: number }>(sql`
    select (floor(extract(epoch from at) / ${BUCKET_SECONDS}) * ${BUCKET_SECONDS})::float8 as bucket,
      avg(cpu_percent)::float8 as cpu,
      avg(memory_bytes)::float8 as memory
    from app_samples
    where project_id = ${projectId} and at >= ${since.toISOString()}
    group by 1 order by 1`)
  return rows.map((r) => ({
    at: new Date(Number(r.bucket) * 1000).toISOString(),
    cpuPercent: Number(r.cpu),
    memoryUsedBytes: Number(r.memory),
  }))
}

export interface AddressSampleRow {
  hostname: string
  at: number
  live: boolean
  responseMs: number | null
}

/** Every address sample of one app since a time, oldest first. */
export async function addressRows(
  db: Db,
  projectId: string,
  since: Date,
): Promise<AddressSampleRow[]> {
  const { rows } = await db.execute<{
    hostname: string
    at: number
    live: boolean
    response_ms: number | null
  }>(sql`
    select hostname, ${ms('at')} as at, live, response_ms
    from address_samples
    where project_id = ${projectId} and at >= ${since.toISOString()}
    order by at`)
  return rows.map((r) => ({
    hostname: r.hostname,
    at: Number(r.at),
    live: r.live,
    responseMs: r.response_ms === null ? null : Number(r.response_ms),
  }))
}

export interface DeployRow {
  status: string
  createdAt: number
  startedAt: number | null
  deployingAt: number | null
  finishedAt: number | null
}

const DEPLOY_COLUMNS = sql.raw(
  `status, ${[
    ['created_at', 'created'],
    ['started_at', 'started'],
    ['deploying_at', 'deploying'],
    ['finished_at', 'finished'],
  ]
    .map(([column, name]) => `(extract(epoch from ${column}) * 1000)::float8 as ${name}`)
    .join(', ')}`,
)

type RawDeploy = {
  status: string
  created: number
  started: number | null
  deploying: number | null
  finished: number | null
}
const num = (value: number | null) => (value === null ? null : Number(value))
const toDeployRow = (r: RawDeploy): DeployRow => ({
  status: r.status,
  createdAt: Number(r.created),
  startedAt: num(r.started),
  deployingAt: num(r.deploying),
  finishedAt: num(r.finished),
})

/** One app's deployments created since a time, newest first. */
export async function deployRows(db: Db, projectId: string, since: Date): Promise<DeployRow[]> {
  const { rows } = await db.execute<RawDeploy>(sql`
    select ${DEPLOY_COLUMNS} from deployments
    where project_id = ${projectId} and created_at >= ${since.toISOString()}
    order by created_at desc`)
  return rows.map(toDeployRow)
}

/** One app's newest successful deployments, and its newest failure and success at any time. */
export async function recentOutcomes(db: Db, projectId: string, limit: number) {
  const { rows } = await db.execute<RawDeploy>(sql`
    select ${DEPLOY_COLUMNS} from deployments
    where project_id = ${projectId} and status = 'ready'
    order by finished_at desc nulls last limit ${limit}`)
  const {
    rows: [last],
  } = await db.execute<{ failed: number | null; ready: number | null }>(sql`
    select
      (select ${ms('max(finished_at)')} from deployments
        where project_id = ${projectId} and status = 'failed'
          and coalesce(failure_code::text, '') not in ('superseded', 'cancelled_by_user')) as failed,
      (select ${ms('max(finished_at)')} from deployments
        where project_id = ${projectId} and status = 'ready') as ready`)
  return {
    ready: rows.map(toDeployRow),
    lastFailureAt: num(last?.failed ?? null),
    lastReadyAt: num(last?.ready ?? null),
  }
}

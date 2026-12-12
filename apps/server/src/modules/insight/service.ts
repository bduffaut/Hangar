import { readingsByApp } from '../../worker/copies.ts'
import { INSIGHT_DAYS, type ProjectInsight, UPTIME_DAYS } from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import type { ContainerState } from '../../platform/docker.ts'
import { listProjects, type Project } from '../projects/repo.ts'
import {
  type AddressSampleRow,
  addressRows,
  appSeries,
  BUCKET_SECONDS,
  type DeployRow,
  deployRows,
  KEEP_MS,
  pruneSamples,
  recentOutcomes,
  saveAppSamples,
  saveUptimeMinutes,
  type UptimeRow,
  uptimeRows,
} from './repo.ts'

// Insight: how one app has been doing, from what Hangar itself measured. Nothing is estimated:
// CPU and memory come from Docker once a minute, address timings from the address checks (D33),
// deploy numbers from the deployments table, and the container's state from Docker right now.

const DAY_MS = 24 * 60 * 60_000
/** Medians cover this many of the newest successful deployments. */
const MEDIAN_OF = 30

export function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

const seconds = (from: number | null, to: number | null) =>
  from !== null && to !== null && to >= from ? (to - from) / 1000 : null
const rounded = (value: number | null) => (value === null ? null : Math.round(value))
const present = <T>(value: T | null): value is T => value !== null

/**
 * Per day for `days` days (oldest first, UTC), totals of finished deployments, and the median
 * build, start, and whole times of the newest successful ones. A rollback has no build, so it
 * only counts toward the start and whole times.
 */
export function summarizeDeploys(
  rows: DeployRow[],
  ready: DeployRow[],
  now: number,
  days = INSIGHT_DAYS,
): Omit<ProjectInsight['deploys'], 'lastFailureAt' | 'lastReadyAt'> {
  const first = new Date(now - (days - 1) * DAY_MS)
  first.setUTCHours(0, 0, 0, 0)
  const series = Array.from({ length: days }, (_, i) => ({
    date: new Date(first.getTime() + i * DAY_MS).toISOString().slice(0, 10),
    ready: 0,
    failed: 0,
  }))
  const byDate = new Map(series.map((day) => [day.date, day]))
  let total = 0
  for (const row of rows) {
    if (row.status !== 'ready' && row.status !== 'failed') continue
    const day = byDate.get(new Date(row.createdAt).toISOString().slice(0, 10))
    if (!day) continue
    total++
    if (row.status === 'ready') day.ready++
    else day.failed++
  }
  const newest = ready.slice(0, MEDIAN_OF)
  return {
    days: series,
    total,
    ready: series.reduce((sum, day) => sum + day.ready, 0),
    failed: series.reduce((sum, day) => sum + day.failed, 0),
    medianBuildSeconds: rounded(
      median(newest.map((d) => seconds(d.startedAt, d.deployingAt)).filter(present)),
    ),
    medianStartSeconds: rounded(
      median(newest.map((d) => seconds(d.deployingAt, d.finishedAt)).filter(present)),
    ),
    medianTotalSeconds: rounded(
      median(newest.map((d) => seconds(d.startedAt, d.finishedAt)).filter(present)),
    ),
  }
}

/** Each address in the project's order: counts, median answer time, and a series per bucket. */
export function summarizeAddresses(
  hostnames: string[],
  rows: AddressSampleRow[],
  bucketSeconds = BUCKET_SECONDS,
): ProjectInsight['addresses'] {
  const size = bucketSeconds * 1000
  return hostnames.map((hostname) => {
    const mine = rows.filter((r) => r.hostname === hostname)
    const buckets = new Map<number, AddressSampleRow[]>()
    for (const row of mine) {
      const key = Math.floor(row.at / size) * size
      const bucket = buckets.get(key)
      if (bucket) bucket.push(row)
      else buckets.set(key, [row])
    }
    const times = mine.map((r) => r.responseMs).filter(present)
    return {
      hostname,
      checks: mine.length,
      live: mine.filter((r) => r.live).length,
      medianMs: rounded(median(times)),
      series: [...buckets.entries()]
        .sort(([a], [b]) => a - b)
        .map(([at, bucket]) => {
          const answered = bucket.map((r) => r.responseMs).filter(present)
          return {
            at: new Date(at).toISOString(),
            live: bucket.every((r) => r.live),
            ms: answered.length
              ? Math.round(answered.reduce((sum, ms) => sum + ms, 0) / answered.length)
              : null,
          }
        }),
    }
  })
}

/**
 * Per day for `days` days (oldest first, UTC): the share of address checks that answered, or,
 * with no checks that day, of the minutes it should have run that it ran. The total weighs each
 * day by what it counted, so a day of checks and a day of minutes add up fairly.
 */
export function summarizeUptime(
  rows: UptimeRow[],
  now: number,
  days = UPTIME_DAYS,
): ProjectInsight['uptime'] {
  const first = new Date(now - (days - 1) * DAY_MS)
  first.setUTCHours(0, 0, 0, 0)
  const byDay = new Map(rows.map((r) => [r.day, r]))
  let good = 0
  let total = 0
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(first.getTime() + i * DAY_MS).toISOString().slice(0, 10)
    const row = byDay.get(date)
    if (!row) return { date, percent: null }
    const [up, of] = row.checks > 0 ? [row.live, row.checks] : [row.minutesUp, row.minutesExpected]
    if (of === 0) return { date, percent: null }
    good += up / of
    total += 1
    return { date, percent: Math.round((up / of) * 10000) / 100 }
  })
  return {
    days: series,
    percent: total ? Math.round((good / total) * 10000) / 100 : null,
  }
}

export function containerView(state: ContainerState | null): ProjectInsight['container'] {
  if (!state) return null
  return {
    state: state.running ? 'running' : state.restarting ? 'restarting' : 'stopped',
    startedAt: state.startedAt?.toISOString() ?? null,
    restartCount: state.restartCount,
    oomKilled: state.oomKilled,
    health: state.health === 'none' ? null : state.health,
    failingStreak: state.health === 'none' ? null : state.failingStreak,
  }
}

/** Everything the app page's instruments show about one project. */
export async function projectInsight(ctx: Ctx, project: Project): Promise<ProjectInsight> {
  const now = Date.now()
  const since = new Date(now - KEEP_MS)
  const firstDay = new Date(now - INSIGHT_DAYS * DAY_MS)
  // The first copy (D84) speaks for the app's health.
  const [container] = (await ctx.runtime.list({ kind: 'app', projectId: project.id }))
    .filter((c) => c.deploymentId === project.currentDeploymentId)
    .sort((a, b) => a.name.localeCompare(b.name))
  const firstUptimeDay = new Date(now - (UPTIME_DAYS - 1) * DAY_MS).toISOString().slice(0, 10)
  const [state, resources, addresses, rows, outcomes, uptime] = await Promise.all([
    container ? ctx.runtime.inspect(container.id) : Promise.resolve(null),
    appSeries(ctx.db, project.id, since),
    addressRows(ctx.db, project.id, since),
    deployRows(ctx.db, project.id, firstDay),
    recentOutcomes(ctx.db, project.id, MEDIAN_OF),
    uptimeRows(ctx.db, project.id, firstUptimeDay),
  ])
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())
  return {
    container: containerView(state),
    resources,
    addresses: summarizeAddresses(project.web ? project.hostnames : [], addresses),
    deploys: {
      ...summarizeDeploys(rows, outcomes.ready, now),
      lastFailureAt: iso(outcomes.lastFailureAt),
      lastReadyAt: iso(outcomes.lastReadyAt),
    },
    uptime: summarizeUptime(uptime, now),
  }
}

/**
 * Once a minute (worker): what each running app uses right now, then forget what is older than a
 * day. Docker's stats call takes about a second per container, so they are asked together.
 */
export async function recordAppSamples(ctx: Ctx): Promise<Set<string>> {
  // Only apps the database still lists: a leftover container would break the foreign key.
  const projects = await listProjects(ctx.db)
  const known = new Set(projects.map((p) => p.id))
  const running = (await ctx.runtime.list({ kind: 'app' })).filter(
    (app) => app.running && app.projectId && known.has(app.projectId),
  )
  const at = new Date()
  const stats = await Promise.all(running.map((app) => ctx.runtime.stats(app.id).catch(() => null)))
  // One reading per app: its current deployment's copies (D84) added together. During a rolling
  // deploy the old version runs for a moment too, and is left out.
  const current = new Map(projects.map((p) => [p.id, p.currentDeploymentId]))
  const rows = [...readingsByApp(running, stats, current)].map(([projectId, reading]) => ({
    projectId,
    at,
    cpuPercent: reading.cpuPercent,
    memoryBytes: Math.round(reading.memoryUsedBytes),
  }))
  try {
    await saveAppSamples(ctx.db, rows)
  } catch {
    // An app deleted a moment ago fails the whole batch; save the others one by one.
    for (const row of rows) await saveAppSamples(ctx.db, [row]).catch(() => {})
  } finally {
    await pruneSamples(ctx.db)
  }
  // Uptime: a minute for each app that should be running, counted up when it is.
  const up = new Set(running.map((app) => app.projectId!))
  await saveUptimeMinutes(
    ctx.db,
    projects
      .filter((p) => p.desiredState === 'running' && p.currentDeploymentId)
      .map((p) => ({ projectId: p.id, up: up.has(p.id) })),
    at,
  ).catch((error: unknown) => ctx.log.warn({ err: error }, 'Could not count uptime'))
  // Which apps have a running container, for the alerts about apps that went down (D66).
  return up
}

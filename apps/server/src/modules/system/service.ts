import { sql } from 'drizzle-orm'
import type { Ctx } from '../../context.ts'
import { driveUsage, hasGpu } from '../../platform/host.ts'
import { listProjects } from '../projects/repo.ts'
import { listLibraries } from '../storage/repo.ts'
import { volumeSizes } from '../storage/service.ts'

/** Answers only when the database does, so Docker's health check notices a lost connection. */
export async function health(ctx: Ctx) {
  await ctx.db.execute(sql`select 1`)
  return { status: 'ok' as const, version: ctx.config.version }
}

export async function systemInfo(ctx: Ctx) {
  const [imageDiskBytes, host, machine, gpu] = await Promise.all([
    ctx.docker.imageDiskUsage(),
    ctx.hostMetrics.info(),
    ctx.docker.hostInfo().catch(() => null),
    hasGpu(ctx),
  ])
  return {
    version: ctx.config.version,
    imageDiskBytes,
    ...host,
    hostname: machine?.hostname ?? null,
    os: machine?.os ?? null,
    gpu,
  }
}

const DAY_MS = 24 * 60 * 60_000

/** The signed-in account's deployments here: per day for two weeks, and a few totals. */
export async function flightStats(ctx: Ctx, ownerId: string) {
  const since = new Date(Date.now() - 13 * DAY_MS)
  since.setUTCHours(0, 0, 0, 0)
  const { rows: perDay } = await ctx.db.execute<{
    date: string
    ready: number
    failed: number
  }>(sql`
    select to_char(d.created_at at time zone 'UTC', 'YYYY-MM-DD') as date,
      count(*) filter (where d.status = 'ready')::int as ready,
      count(*) filter (where d.status = 'failed')::int as failed
    from deployments d join projects p on p.id = d.project_id
    where p.owner_id = ${ownerId} and d.created_at >= ${since.toISOString()}
    group by 1`)
  const byDate = new Map(perDay.map((row) => [row.date, row]))
  const days = Array.from({ length: 14 }, (_, i) => {
    const date = new Date(since.getTime() + i * DAY_MS).toISOString().slice(0, 10)
    const row = byDate.get(date)
    return { date, ready: row?.ready ?? 0, failed: row?.failed ?? 0 }
  })
  const weekAgo = new Date(Date.now() - 7 * DAY_MS).toISOString()
  const {
    rows: [totals],
  } = await ctx.db.execute<{
    deploys: number
    ready: number
    failed: number
    median: number | null
    last: string | null
  }>(sql`
    select
      (select count(*)::int from deployments d join projects p on p.id = d.project_id
        where p.owner_id = ${ownerId} and d.created_at >= ${weekAgo}) as deploys,
      (select count(*)::int from deployments d join projects p on p.id = d.project_id
        where p.owner_id = ${ownerId} and d.created_at >= ${weekAgo} and d.status = 'ready') as ready,
      (select count(*)::int from deployments d join projects p on p.id = d.project_id
        where p.owner_id = ${ownerId} and d.created_at >= ${weekAgo} and d.status = 'failed') as failed,
      (select percentile_cont(0.5) within group (order by seconds) from (
        select extract(epoch from d.finished_at - d.started_at) as seconds
        from deployments d join projects p on p.id = d.project_id
        where p.owner_id = ${ownerId} and d.status = 'ready'
          and d.started_at is not null and d.finished_at is not null
        order by d.finished_at desc limit 30) recent) as median,
      (select max(d.created_at)::text from deployments d join projects p on p.id = d.project_id
        where p.owner_id = ${ownerId}) as last`)
  return {
    days,
    deploys7d: totals?.deploys ?? 0,
    ready7d: totals?.ready ?? 0,
    failed7d: totals?.failed ?? 0,
    medianDeploySeconds:
      totals?.median === null || totals?.median === undefined
        ? null
        : Math.round(Number(totals.median)),
    lastDeployAt: totals?.last ? new Date(totals.last).toISOString() : null,
  }
}

/** Where the disk goes (admins): the disk itself, app images, each app's data, each library. */
export async function storageOverview(ctx: Ctx) {
  const [host, imagesBytes, projects, volumes, measured, libraries] = await Promise.all([
    ctx.hostMetrics.sample(),
    ctx.docker.imageDiskUsage(),
    listProjects(ctx.db),
    ctx.docker.listDataVolumes(),
    volumeSizes(ctx),
    listLibraries(ctx.db),
  ])
  const byApp = new Map<string, { bytes: number | null; volumes: number }>()
  for (const volume of volumes) {
    if (!volume.app) continue
    const entry = byApp.get(volume.app) ?? { bytes: 0, volumes: 0 }
    const size = measured.get(volume.name)
    entry.volumes += 1
    entry.bytes = entry.bytes === null || size === undefined ? null : entry.bytes + size
    byApp.set(volume.app, entry)
  }
  const known = new Set(projects.map((p) => p.name))
  const usage = await Promise.all(libraries.map((l) => driveUsage(ctx, l.path).catch(() => null)))
  return {
    disk: { usedBytes: host.diskUsedBytes, totalBytes: host.diskTotalBytes },
    imagesBytes,
    apps: [...byApp]
      .filter(([name]) => known.has(name))
      .map(([name, entry]) => ({ name, ...entry }))
      .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0)),
    libraries: libraries.map((l, i) => ({
      id: l.id,
      name: l.name,
      path: l.path,
      usedBytes: usage[i]?.usedBytes ?? null,
      totalBytes: usage[i]?.totalBytes ?? null,
    })),
  }
}

/** Containers on this computer that Hangar did not start, with what they use right now. */
export async function otherContainers(ctx: Ctx) {
  const others = await ctx.docker.listOtherContainers()
  const stats = await Promise.all(
    others.map((c) => (c.running ? ctx.docker.containerStats(c.id).catch(() => null) : null)),
  )
  return others
    .map((c, i) => ({
      name: c.name,
      image: c.image,
      running: c.running,
      status: c.status,
      cpuPercent: stats[i]?.cpuPercent ?? null,
      memoryBytes: stats[i] ? Math.round(stats[i].memoryUsedBytes) : null,
    }))
    .sort((a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name))
}

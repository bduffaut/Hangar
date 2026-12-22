// The three sweeps (D82): each gathers what it needs, turns it into findings with the pure checks,
// records them, and alerts on the new ones. A source that can't be read is a gap the page shows,
// and the checks that depended on it resolve nothing.
import {
  RADAR_CHECK_IDS,
  RADAR_CHECKS,
  type RadarCheck,
  type RadarSeverity,
  type RadarSweep,
  severityRank,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { signInFailuresSince } from '../../core/security/events.ts'
import { readListeningTables, readSshConfigFiles } from '../../platform/host.ts'
import { overlaps } from '../../platform/net.ts'
import { raise } from '../alerts/service.ts'
import { adminIds } from '../alerts/repo.ts'
import { getEnv } from '../env-vars/service.ts'
import { readConnection } from '../cluster/connection.ts'
import { createPrometheusSource, READINGS } from '../instruments/readings.ts'
import { MODULE_ID as INSTRUMENTS, prometheusUrl } from '../instruments/services.ts'
import { getProject, listProjects } from '../projects/repo.ts'
import { appVersion } from '../projects/versions.ts'
import { getSettings } from '../settings/repo.ts'
import { listAppVolumes } from '../storage/repo.ts'
import { ANOMALY_STEP, ANOMALY_WINDOW, anomalyFindings, type Series } from './anomaly.ts'
import type { Draft } from './finding.ts'
import { parseProcNet, parseSshConfig } from './host.ts'
import { type PostureApp, postureFindings } from './posture.ts'
import type { RadarSettings } from './settings.ts'
import { pruneResolved, recordSweep, setState } from './store.ts'
import { THREAT_WINDOW_MS, threatFindings } from './threat.ts'
import { signInFindings } from './watch/activity.ts'
import { oddConnections } from './watch/connections.ts'
import { exposureFindings } from './watch/exposure.ts'
import { watchProblem } from './watch/service.ts'
import { activeBlocks, requestsSince } from './watch/store.ts'
import { weakSecrets } from './weak.ts'

const checksOf = (sweep: RadarSweep) =>
  RADAR_CHECK_IDS.filter((c) => RADAR_CHECKS[c].sweep === sweep)

const PORT_CHECKS: RadarCheck[] = [
  'docker-api-open',
  'database-open',
  'port-open',
  'container-port-open',
  'cluster-port-open',
]

/** Whether a finding is serious enough for the alerts setting. */
export const alertsFor = (severity: RadarSeverity, setting: RadarSettings['alerts']) =>
  setting !== 'off' && severityRank(severity) <= severityRank(setting)

async function finish(
  ctx: Ctx,
  sweep: RadarSweep,
  settings: RadarSettings,
  found: Draft[],
  covered: RadarCheck[],
  gaps: string[],
  now: Date,
) {
  const result = await recordSweep(ctx.db, sweep, found, covered, now)
  await setState(ctx.db, `gaps:${sweep}`, gaps)
  const admins = await adminIds(ctx.db)
  for (const d of result.fresh) {
    if (!alertsFor(d.severity, settings.alerts)) continue
    const owner = d.projectId ? (await getProject(ctx.db, d.projectId))?.ownerId : null
    await raise(ctx, {
      userIds: owner ? [owner] : admins,
      kind: 'security_finding',
      title: d.title,
      body: d.detail,
      projectId: d.projectId,
      dedupeKey: `radar:${d.key}`,
      repeatAfterMinutes: 24 * 60,
    })
  }
  return result
}

export async function sweepPosture(ctx: Ctx, settings: RadarSettings, now = new Date()) {
  const gaps: string[] = []
  const covered = new Set(checksOf('posture'))

  const tables = await readListeningTables(ctx)
  const sockets = tables ? [...parseProcNet(tables.tcp), ...parseProcNet(tables.tcp6)] : null
  const published = await ctx.docker.publishedPorts().catch(() => null)
  if (!sockets || !published) {
    gaps.push(
      "Security couldn't read which ports this computer answers on, so open ports weren't checked.",
    )
    for (const c of PORT_CHECKS) covered.delete(c)
  }

  let ssh = null
  if (settings.ssh) {
    const files = await readSshConfigFiles(ctx)
    ssh = files ? parseSshConfig(files) : null
  }

  const stored = await getSettings(ctx.db)
  const projects = await listProjects(ctx.db)
  const volumes = await listAppVolumes(
    ctx.db,
    projects.map((p) => p.id),
  )
  let unreadable = 0
  const apps: PostureApp[] = []
  for (const project of projects) {
    const env = await getEnv(ctx, project.id).catch(() => {
      unreadable++
      return {}
    })
    const version = await appVersion(ctx, project).catch(() => null)
    apps.push({
      id: project.id,
      name: project.name,
      weakSecrets: weakSecrets(env),
      update:
        version?.current && version.newest
          ? { current: version.current, newest: version.newest }
          : null,
      keepsData: volumes.some((v) => v.projectId === project.id),
    })
  }
  if (unreadable)
    gaps.push(
      `Security couldn't read the variables of ${unreadable === 1 ? '1 app' : `${unreadable} apps`}.`,
    )

  const leaks = await exposureFindings(ctx).catch(() => {
    covered.delete('secrets-served')
    gaps.push("Security couldn't check whether apps hand out private files.")
    return []
  })

  const posture = postureFindings({
    sockets: sockets ?? [],
    ssh,
    published: published ?? [],
    apps,
    backupsOn: Boolean(stored.backups?.enabled),
    facesInternet: stored.https.mode === 'acme',
    cluster: (await readConnection(ctx.config.configDir)) !== null,
  })
  const found = [...posture, ...leaks].filter((d) => covered.has(d.check))
  const result = await finish(ctx, 'posture', settings, found, [...covered], gaps, now)
  await pruneResolved(ctx.db, now)
  return result
}

export async function sweepAnomalies(ctx: Ctx, settings: RadarSettings, now = new Date()) {
  const { moduleRegistry } = await import('../../core/modules/index.ts')
  const covered = checksOf('anomaly')
  const instruments = await moduleRegistry(ctx)
    .state(INSTRUMENTS)
    .catch(() => null)
  if (!instruments?.enabled) {
    // Nothing to compare with: what was found before can't be followed any more.
    return finish(
      ctx,
      'anomaly',
      settings,
      [],
      covered,
      ['Turn on Metrics so Security can spot unusual CPU and memory use.'],
      now,
    )
  }
  const source = createPrometheusSource(prometheusUrl())
  const to = Math.floor(now.getTime() / 1000 / ANOMALY_STEP) * ANOMALY_STEP
  const from = to - ANOMALY_WINDOW
  try {
    const names = new Map((await listProjects(ctx.db)).map((p) => [p.id, p.name]))
    const read = (q: string) => source.range(q, from, to, ANOMALY_STEP)
    const [hostCpu, hostMemory, appCpu, appMemory] = await Promise.all([
      read(READINGS.hostCpu(ANOMALY_STEP)),
      read(READINGS.hostMemory()),
      read(READINGS.appCpu(ANOMALY_STEP)),
      read(READINGS.appMemory(ANOMALY_STEP)),
    ])
    const host = (s: typeof hostCpu): Series | null =>
      s[0] ? { projectId: null, name: 'The computer', points: s[0].points } : null
    const apps = (s: typeof appCpu): Series[] =>
      s
        .filter((x) => x.labels.project_id && names.has(x.labels.project_id))
        .map((x) => ({
          projectId: x.labels.project_id!,
          name: names.get(x.labels.project_id!)!,
          points: x.points,
        }))
    const found = anomalyFindings({
      hostCpu: host(hostCpu),
      hostMemory: host(hostMemory),
      appCpu: apps(appCpu),
      appMemory: apps(appMemory),
    })
    return finish(ctx, 'anomaly', settings, found, covered, [], now)
  } catch {
    return finish(
      ctx,
      'anomaly',
      settings,
      [],
      [],
      ["Metrics' Prometheus didn't answer, so readings weren't checked."],
      now,
    )
  }
}

export async function sweepThreats(ctx: Ctx, settings: RadarSettings, now = new Date()) {
  const gaps: string[] = []
  const since = now.getTime() - THREAT_WINDOW_MS
  const signIns = (await signInFailuresSince(ctx.db, new Date(since))).map((s) => ({
    at: s.at.getTime(),
    ip: s.ip,
    subject: s.subject,
  }))
  const problem = watchProblem(ctx)
  if (problem) gaps.push(problem)
  // A blocked address gets nowhere any more, so what it did before is dealt with.
  const blocked = (await activeBlocks(ctx.db, now)).map((b) => b.address)
  const requests = (await requestsSince(ctx.db, new Date(since)))
    .filter((r) => !blocked.some((b) => overlaps(b, r.address)))
    .map((r) => ({ ...r, at: r.at.getTime(), ip: r.address }))
  const found = [
    ...threatFindings({ signIns, requests }),
    ...(await signInFindings(ctx.db, now)),
    ...(await oddConnections(ctx)),
  ]
  return finish(ctx, 'threat', settings, found, checksOf('threat'), gaps, now)
}

export const SWEEPS = {
  posture: sweepPosture,
  anomaly: sweepAnomalies,
  threat: sweepThreats,
} as const

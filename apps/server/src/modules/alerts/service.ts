import {
  APP_DOWN_MINUTES,
  type AlertChannel,
  type AlertKind,
  type AlertList,
  type AlertSettings,
  DISK_ALERT_PERCENT,
  TEMPERATURE_ALERT_CELSIUS,
  TEMPERATURE_ALERT_MINUTES,
  inQuietHours,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { badRequest } from '../../errors.ts'
import { getProject, listProjects } from '../projects/repo.ts'
import { mailConfig } from '../mail/service.ts'
import * as repo from './repo.ts'
import { type OutgoingAlert, sendToChannel } from './send.ts'

// Alerts (D66). Something worth knowing becomes one row per person who should hear about it: the
// app's owner, or every admin for the computer itself. The row shows in the dashboard at once;
// the worker then sends it to the person's channels, or holds it through their quiet hours and
// sends a summary when they end.

export const NO_ALERT_SETTINGS: AlertSettings = { channels: [], quietHours: null }

export async function alertSettingsOf(ctx: Ctx, userId: string): Promise<AlertSettings> {
  return (await repo.getAlertSettings(ctx.db, userId)) ?? NO_ALERT_SETTINGS
}

export async function saveAlertSettings(
  ctx: Ctx,
  userId: string,
  settings: AlertSettings,
): Promise<AlertSettings> {
  await repo.setAlertSettings(ctx.db, userId, settings)
  return settings
}

export async function listAlertsOf(ctx: Ctx, userId: string): Promise<AlertList> {
  const [alerts, unread] = await Promise.all([
    repo.listAlerts(ctx.db, userId),
    repo.unreadCount(ctx.db, userId),
  ])
  return {
    alerts: alerts.map((a) => ({
      ...a,
      createdAt: a.createdAt.toISOString(),
      readAt: a.readAt?.toISOString() ?? null,
    })),
    unread,
  }
}

export interface Raise {
  userIds: string[]
  kind: AlertKind
  title: string
  body: string
  projectId?: string | null
  /** Alerts with the same key for the same person are not repeated within `repeatAfterMinutes`. */
  dedupeKey: string
  repeatAfterMinutes: number
}

/**
 * Records an alert for each person and queues its sending. Never throws: an alert that cannot be
 * recorded must not break the deploy or the job that raised it.
 */
export async function raise(ctx: Ctx, alert: Raise): Promise<void> {
  const since = new Date(Date.now() - alert.repeatAfterMinutes * 60_000)
  for (const userId of new Set(alert.userIds)) {
    try {
      if (await repo.recentAlert(ctx.db, userId, alert.dedupeKey, since)) continue
      const row = await repo.insertAlert(ctx.db, {
        userId,
        kind: alert.kind,
        title: alert.title,
        body: alert.body,
        projectId: alert.projectId ?? null,
        dedupeKey: alert.dedupeKey,
      })
      await ctx.queue.send('alert', { alertId: row.id })
    } catch (error) {
      ctx.log.warn({ err: error, kind: alert.kind }, 'Could not record an alert')
    }
  }
}

/** The mail server, read only when one of the channels is an email address. */
const mailFor = (ctx: Ctx, channels: AlertChannel[]) =>
  channels.some((c) => c.kind === 'email') ? mailConfig(ctx) : Promise.resolve(null)

const wants = (channel: AlertChannel, kind: AlertKind | 'summary', kinds: AlertKind[] = []) =>
  channel.enabled &&
  (kind === 'summary' ? kinds.some((k) => channel.kinds.includes(k)) : channel.kinds.includes(kind))

/** Worker: sends one alert to its person's channels, or holds it through their quiet hours. */
export async function deliverAlert(ctx: Ctx, alertId: string, now = new Date()): Promise<void> {
  const alert = await repo.getAlert(ctx.db, alertId)
  if (!alert || alert.sentAt || alert.heldAt) return
  const settings = await alertSettingsOf(ctx, alert.userId)
  const channels = settings.channels.filter((c) => wants(c, alert.kind))
  if (channels.length === 0) return
  if (inQuietHours(settings.quietHours, now)) {
    await repo.markSent(ctx.db, [alert.id], true)
    return
  }
  const project = alert.projectId ? await getProject(ctx.db, alert.projectId) : null
  const outgoing: OutgoingAlert = {
    title: alert.title,
    body: alert.body,
    kind: alert.kind,
    app: project?.name ?? null,
    at: alert.createdAt,
  }
  if (await sendToAny(ctx, channels, outgoing)) await repo.markSent(ctx.db, [alert.id])
}

/** Sends to every channel. True when at least one took it; otherwise it is worth another try. */
async function sendToAny(ctx: Ctx, channels: AlertChannel[], outgoing: OutgoingAlert) {
  const mail = await mailFor(ctx, channels)
  const problems = await Promise.all(
    channels.map(async (channel) => {
      const problem = await sendToChannel(channel, outgoing, mail)
      if (problem) ctx.log.warn({ channel: channel.name, problem }, 'Could not send an alert')
      return problem
    }),
  )
  return problems.some((problem) => problem === null)
}

/** Minutes after an alert at which one that no channel took is tried again. */
const RETRY_AT = [2, 5, 15, 30, 60, 120, 240, 360]

/** Worker, each minute: alerts that no channel took, such as while the internet was down. */
export async function retryAlerts(ctx: Ctx, now = new Date()): Promise<void> {
  const since = new Date(now.getTime() - (RETRY_AT.at(-1)! + 1) * 60_000)
  for (const alert of await repo.unsentAlerts(ctx.db, since)) {
    const age = Math.floor((now.getTime() - alert.createdAt.getTime()) / 60_000)
    if (RETRY_AT.includes(age)) await deliverAlert(ctx, alert.id, now)
  }
}

/** Worker, each minute: once someone's quiet hours end, what was held arrives as one message. */
export async function sendHeldAlerts(ctx: Ctx, now = new Date()): Promise<void> {
  const byUser = new Map<string, repo.Alert[]>()
  for (const alert of await repo.heldAlerts(ctx.db)) {
    byUser.set(alert.userId, [...(byUser.get(alert.userId) ?? []), alert])
  }
  for (const [userId, held] of byUser) {
    const settings = await alertSettingsOf(ctx, userId)
    if (inQuietHours(settings.quietHours, now)) continue
    const kinds = [...new Set(held.map((a) => a.kind))]
    const lines = held.slice(-10).map((a) => `• ${a.title}`)
    if (held.length > 10) lines.unshift(`…and ${held.length - 10} earlier`)
    const summary: OutgoingAlert = {
      title: held.length === 1 ? held[0]!.title : `${held.length} alerts during quiet hours`,
      body: held.length === 1 ? held[0]!.body : lines.join('\n'),
      kind: held.length === 1 ? held[0]!.kind : 'summary',
      app: null,
      at: now,
    }
    const channels = settings.channels.filter((c) => wants(c, 'summary', kinds))
    const oldest = held[0]!.createdAt.getTime()
    const worthKeeping = now.getTime() - oldest < 24 * 60 * 60_000
    // Not taken by any channel: kept for the next minute, for a day at most.
    if (channels.length && !(await sendToAny(ctx, channels, summary)) && worthKeeping) continue
    await repo.markSent(
      ctx.db,
      held.map((a) => a.id),
    )
  }
}

/** Sends a test message to a channel the person is setting up, before they save it. */
export async function testChannel(ctx: Ctx, channel: AlertChannel) {
  const error = await sendToChannel(
    channel,
    {
      title: 'Hangar test alert',
      body: 'If you can read this, alerts will reach you here.',
      kind: 'test',
      app: null,
      at: new Date(),
    },
    await mailFor(ctx, [channel]),
  )
  return { ok: error === null, error }
}

export function checkChannels(settings: AlertSettings): void {
  if (settings.channels.some((c) => c.kinds.length === 0 && c.enabled)) {
    throw badRequest(
      'no_alert_kinds',
      'Pick at least one kind of alert for each channel that is on.',
    )
  }
}

// What raises alerts. Each is called from the worker, where the thing happened.

const firstLine = (text: string) => text.split('\n')[0]!.slice(0, 300)

export async function alertDeployFailed(
  ctx: Ctx,
  deployment: { id: string; projectId: string; number: number },
  reason: string,
): Promise<void> {
  const project = await getProject(ctx.db, deployment.projectId)
  if (!project) return
  await raise(ctx, {
    userIds: [project.ownerId],
    kind: 'deploy_failed',
    title: `${project.name}: deploy #${deployment.number} failed`,
    body:
      project.currentDeploymentId && project.currentDeploymentId !== deployment.id
        ? `${firstLine(reason)}. The version that was live keeps running.`
        : firstLine(reason),
    projectId: project.id,
    dedupeKey: `deploy:${deployment.id}`,
    repeatAfterMinutes: 24 * 60,
  })
}

export async function alertJobFailed(
  ctx: Ctx,
  run: { id: string; projectId: string; jobId: string | null; command: string },
  jobName: string | null,
  reason: string,
): Promise<void> {
  const project = await getProject(ctx.db, run.projectId)
  if (!project) return
  const what = jobName ? `job ${jobName}` : 'a command'
  await raise(ctx, {
    userIds: [project.ownerId],
    kind: 'job_failed',
    title: `${project.name}: ${what} failed`,
    body: firstLine(reason),
    projectId: project.id,
    // A job that fails every few minutes is told once every six hours, not each time.
    dedupeKey: `job:${run.jobId ?? run.id}`,
    repeatAfterMinutes: 6 * 60,
  })
}

/** Apps seen without a running container, and since when (kept by the worker between minutes). */
const downSince = new Map<string, number>()

/**
 * Worker, each minute: an app that should run but has had no running container for a few minutes
 * is down; one that runs again after that is back. Both are told once, using the newest app_down
 * or app_recovered alert as the memory of which was told last.
 */
export async function checkAppsUp(
  ctx: Ctx,
  runningProjectIds: Set<string>,
  now = Date.now(),
): Promise<void> {
  for (const project of await listProjects(ctx.db)) {
    const expected = project.desiredState === 'running' && project.currentDeploymentId !== null
    const key = `app:${project.id}`
    const last = await repo.recentAlert(ctx.db, project.ownerId, key, new Date(0))
    if (!expected || runningProjectIds.has(project.id)) {
      downSince.delete(project.id)
      if (expected && last?.kind === 'app_down') {
        await raise(ctx, {
          userIds: [project.ownerId],
          kind: 'app_recovered',
          title: `${project.name} is running again`,
          body: 'It answered again after being down.',
          projectId: project.id,
          dedupeKey: key,
          repeatAfterMinutes: 0,
        })
      }
      continue
    }
    const since = downSince.get(project.id) ?? now
    downSince.set(project.id, since)
    if (now - since < APP_DOWN_MINUTES * 60_000 || last?.kind === 'app_down') continue
    await raise(ctx, {
      userIds: [project.ownerId],
      kind: 'app_down',
      title: `${project.name} is down`,
      body: `It has not been running for ${APP_DOWN_MINUTES} minutes. Its page shows the latest logs.`,
      projectId: project.id,
      dedupeKey: key,
      repeatAfterMinutes: 0,
    })
  }
}

/** Since when every reading has been hot (kept by the worker between minutes). */
let hotSince: number | null = null

/**
 * Whether the computer has now been hot for long enough to tell someone. Short peaks are normal,
 * so one cooler reading, or none at all, starts the count again.
 */
export function sustainedHeat(celsius: number | null, now: number): boolean {
  if (celsius === null || celsius < TEMPERATURE_ALERT_CELSIUS) {
    hotSince = null
    return false
  }
  hotSince ??= now
  return now - hotSince >= TEMPERATURE_ALERT_MINUTES * 60_000
}

/** Worker, each minute: tells admins when the disk is nearly full or the computer stays hot. */
export async function checkComputer(ctx: Ctx, now = Date.now()): Promise<void> {
  const host = await ctx.hostMetrics.sample().catch(() => null)
  if (!host) {
    sustainedHeat(null, now)
    return
  }
  const admins = await repo.adminIds(ctx.db)
  const percent = host.diskTotalBytes > 0 ? (host.diskUsedBytes / host.diskTotalBytes) * 100 : 0
  if (percent >= DISK_ALERT_PERCENT) {
    const freeGb = (host.diskTotalBytes - host.diskUsedBytes) / 1024 ** 3
    await raise(ctx, {
      userIds: admins,
      kind: 'disk_nearly_full',
      title: `The disk is ${Math.round(percent)}% full`,
      body: `${freeGb.toFixed(1)} GB left. Settings → Storage shows what uses it.`,
      dedupeKey: 'disk',
      repeatAfterMinutes: 24 * 60,
    })
  }
  const hottest = Math.max(0, ...host.temperatures.map((t) => t.celsius))
  if (sustainedHeat(hottest, now)) {
    await raise(ctx, {
      userIds: admins,
      kind: 'temperature_high',
      title: `The computer is running hot (${Math.round(hottest)} °C)`,
      body: `It has been at ${TEMPERATURE_ALERT_CELSIUS} °C or more for ${TEMPERATURE_ALERT_MINUTES} minutes. Check that its vents are clear. Busy apps on the dashboard may be the cause.`,
      dedupeKey: 'temperature',
      repeatAfterMinutes: 6 * 60,
    })
  }
}

/** Tells admins a backup or a check of the backups failed (D68). Once a day at most. */
export async function alertBackupFailed(
  ctx: Ctx,
  kind: 'backup' | 'check',
  error: string,
): Promise<void> {
  await raise(ctx, {
    userIds: await repo.adminIds(ctx.db),
    kind: 'backup_failed',
    title:
      kind === 'check'
        ? 'The monthly check of your backups failed'
        : 'Last night’s backup did not finish',
    body: `${error} Settings → Backups has the details.`,
    dedupeKey: `backup:${kind}`,
    repeatAfterMinutes: 20 * 60,
  })
}

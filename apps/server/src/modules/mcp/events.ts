// What happened on the server lately, from everywhere Hangar writes things down (D104): the first
// question when something broke is what changed before it did.
import type { AlertKind } from '@hangar/shared'
import { and, desc, eq, gte, inArray, ne, or, sql } from 'drizzle-orm'
import type { Ctx } from '../../context.ts'
import {
  alerts,
  appStops,
  configRevisions,
  deployments,
  mcpCalls,
  radarFindings,
  securityEvents,
} from '../../db/schema.ts'
import { changeWords } from '../radar/watch/activity.ts'
import type { KeyHolder } from './keys.ts'

/** Claude Code's own tools that change something and leave no other trace of who did it. */
export const RECORDED_TOOLS = [
  'deploy_app',
  'roll_back_app',
  'start_app',
  'stop_app',
  'restart_app',
  'install_app',
  'queue_pc_job',
  'cancel_pc_job',
  'ignore_finding',
]

/** Alerts that say something the other sources do not. */
const ALERTS: AlertKind[] = [
  'app_down',
  'app_recovered',
  'disk_nearly_full',
  'temperature_high',
  'backup_failed',
  'job_failed',
]

/** Rows read from each source that is not kept per app; far more than an answer holds. */
const LOOKED_AT = 1_000

export interface Happening {
  at: Date
  app: string | null
  what: string
}

/** Exit codes worth a word: what the number means is not in the log. */
const EXIT_WORDS: Record<number, string> = {
  137: ', killed',
  139: ', a crash inside the program',
  143: ', told to stop',
}

export function stopWords(stop: Omit<typeof appStops.$inferSelect, 'id' | 'projectId'>): string {
  const who = stop.part ? `Its part ${stop.part}` : 'It'
  const why =
    stop.reason === 'memory'
      ? 'ran out of memory and was stopped'
      : stop.exitCode === 0
        ? 'ended by itself without an error'
        : `stopped by itself with exit code ${stop.exitCode ?? 'unknown'}${EXIT_WORDS[stop.exitCode ?? -1] ?? ''}`
  const often = stop.times > 1 ? `, ${stop.times} times since ${stop.firstAt.toISOString()}` : ''
  return `${who} ${why}${often}.`
}

/** The app a line of a settings change is about, like `~ blog: domains`. */
const appOfLine = (line: string) => /^[~+-] ([a-z0-9][a-z0-9-]*)(?=:| \(|$)/.exec(line)?.[1] ?? null

/** Newest first. `apps` are those the key's admin may use, by id. */
export async function happenings(
  ctx: Ctx,
  holder: KeyHolder,
  apps: Map<string, string>,
  { since, only, limit }: { since: Date; only?: string; limit: number },
): Promise<{ events: Happening[]; more: boolean }> {
  const { db } = ctx
  const ids = [...apps].filter(([, name]) => !only || name === only).map(([id]) => id)
  // One more than asked from each, so it can be said when there is more.
  const take = limit + 1
  const ended = sql`coalesce(${deployments.finishedAt}, ${deployments.createdAt})`

  const [deploys, stops, revisions, changes, calls, findings, notices] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(deployments)
          .where(and(inArray(deployments.projectId, ids), gte(ended, since)))
          .orderBy(desc(ended))
          .limit(take)
      : [],
    ids.length
      ? db
          .select()
          .from(appStops)
          .where(and(inArray(appStops.projectId, ids), gte(appStops.lastAt, since)))
          .orderBy(desc(appStops.lastAt))
          .limit(take)
      : [],
    db
      .select()
      .from(configRevisions)
      // What Hangar wrote by itself is not a change someone made.
      .where(and(gte(configRevisions.createdAt, since), ne(configRevisions.source, 'export')))
      .orderBy(desc(configRevisions.createdAt))
      .limit(LOOKED_AT),
    db
      .select()
      .from(securityEvents)
      .where(and(eq(securityEvents.kind, 'change'), gte(securityEvents.at, since)))
      .orderBy(desc(securityEvents.at))
      .limit(LOOKED_AT),
    db
      .select()
      .from(mcpCalls)
      .where(and(gte(mcpCalls.at, since), inArray(mcpCalls.tool, RECORDED_TOOLS)))
      .orderBy(desc(mcpCalls.at))
      .limit(LOOKED_AT),
    db
      .select()
      .from(radarFindings)
      .where(or(gte(radarFindings.firstSeenAt, since), gte(radarFindings.resolvedAt, since))),
    db
      .select()
      .from(alerts)
      .where(
        and(
          eq(alerts.userId, holder.user.id),
          gte(alerts.createdAt, since),
          inArray(alerts.kind, ALERTS),
        ),
      )
      .orderBy(desc(alerts.createdAt))
      .limit(LOOKED_AT),
  ])

  const nameOf = (id: string | null) => (id ? (apps.get(id) ?? null) : null)
  const known = new Set(apps.values())
  /** A target says "blog, more" or "blog #3"; anything else is not an app. */
  const appIn = (target: string | null) => {
    const first = target?.split(/[,\s]/)[0] ?? ''
    return known.has(first) ? first : null
  }

  const events: Happening[] = [
    ...deploys.map((d) => {
      const commit = d.commitSha ? ` (${d.commitSha.slice(0, 7)})` : ''
      const message = d.commitMessage?.split('\n')[0]?.slice(0, 120)
      const why = d.failureReason ? ` ${d.failureReason}` : ''
      return {
        at: d.finishedAt ?? d.createdAt,
        app: nameOf(d.projectId),
        what: `Deploy #${d.number}${commit}, ${d.trigger}: ${d.status}.${why}${message ? ` Commit message: ${message}` : ''}`,
      }
    }),
    ...stops.map((s) => ({ at: s.lastAt, app: nameOf(s.projectId), what: stopWords(s) })),
    ...revisions.flatMap((r) =>
      r.changes.map((line) => {
        const about = appOfLine(line)
        return {
          at: r.createdAt,
          app: about && known.has(about) ? about : null,
          what: `Settings changed (${r.source}): ${line}`,
        }
      }),
    ),
    ...changes.map((c) => ({
      at: c.at,
      app: appIn(c.target),
      what: `${c.subject} in the dashboard: ${changeWords(c.what ?? 'change')}${c.target ? ` (${c.target})` : ''}`,
    })),
    ...calls.map((c) => ({
      at: c.at,
      app: appIn(c.target),
      what: `Claude Code (${c.keyName}): ${c.tool}${c.target ? ` ${c.target}` : ''}${c.status === 'failed' ? ', refused or failed' : ''}`,
    })),
    ...findings.flatMap((f) => [
      ...(f.firstSeenAt >= since
        ? [{ at: f.firstSeenAt, app: nameOf(f.projectId), what: `Security found: ${f.title}` }]
        : []),
      ...(f.resolvedAt && f.resolvedAt >= since
        ? [{ at: f.resolvedAt, app: nameOf(f.projectId), what: `Security: gone now: ${f.title}` }]
        : []),
    ]),
    ...notices.map((a) => ({ at: a.createdAt, app: nameOf(a.projectId), what: a.title })),
  ]
  const wanted = events
    .filter((e) => !only || e.app === only)
    .sort((a, b) => b.at.getTime() - a.at.getTime())
  return { events: wanted.slice(0, limit), more: wanted.length > limit }
}

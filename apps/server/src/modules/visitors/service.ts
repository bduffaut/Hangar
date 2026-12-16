import {
  appHostname,
  type ProjectVisitorsView,
  type Settings,
  type VisitorRange,
  type VisitorsSettingsView,
  type VisitorsState,
  type VisitorTotals,
} from '@hangar/shared'
import { eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import type { Ctx } from '../../context.ts'
import { projects, users } from '../../db/schema.ts'
import { UserError } from '../../errors.ts'
import { appUpstreamUrl } from '../../platform/proxy.ts'
import {
  createUmami,
  type Umami,
  UmamiError,
  UmamiTwoFactorError,
  type UmamiTotals,
  UMAMI_START_PASSWORD,
  UMAMI_START_USER,
} from '../../platform/umami.ts'
import { upstreamHost } from '../../worker/app-container.ts'
import { syncRouting } from '../../worker/reconciler.ts'
import { withAdvisoryLock } from '../../db/lock.ts'
import { getEnv } from '../env-vars/service.ts'
import { getProject, listCurrentDeployments, listProjects, type Project } from '../projects/repo.ts'
import { getSettings, setSettings } from '../settings/repo.ts'

// Visitor tracking (D59). One Umami, installed from the catalog by an admin, counts the visits to
// every app with a public address. Hangar signs in to it as its admin, adds each public app as a
// website (with an id Hangar picks and keeps on the project), and the proxy puts Umami's script on
// those apps' pages. The numbers come back through core, so nobody needs Umami's console.

/** The secret that holds Umami's admin password (the template's `secrets`). */
export const UMAMI_PASSWORD_ENV = 'UMAMI_PASSWORD'

/** What stops tracking right now, found by the last sync; null when Umami answered. */
let problem: { state: VisitorsState; message: string } | null = null
/** Umami's token, for one tracker app. Its password change makes older tokens stop working. */
let session: { appId: string; token: string } | null = null
/** Websites checked recently, so a sync does not ask Umami about every site every minute. */
const checked = new Map<string, { key: string; at: number }>()
const RECHECK_MS = 10 * 60_000

/** Whether the proxy loaded Hangar's middleware: asked again often until it has, then rarely. */
let plugin = { ready: false, at: 0 }
export async function visitsPluginReady(ctx: Ctx): Promise<boolean> {
  const age = Date.now() - plugin.at
  // A minute at most: a proxy that restarted without the plugin must lose the routes that use it.
  if (age < (plugin.ready ? 60_000 : 20_000)) return plugin.ready
  plugin = { ready: await ctx.proxy.visitsPluginReady(), at: Date.now() }
  return plugin.ready
}

function fail(state: VisitorsState, message: string): never {
  throw Object.assign(new Error(message), { visitorsState: state })
}

/** Whether a project's public addresses should be counted, ignoring whether Umami is up. */
function eligible(settings: Settings, project: Project): boolean {
  return (
    project.web &&
    project.hostnames.length > 0 &&
    project.trackVisitors &&
    project.id !== settings.visitorsApp
  )
}

/** Why a project's visits are not counted, in words, or null when they are. */
export function notTrackedReason(
  settings: Settings,
  project: Project,
  runtime: { problem: VisitorsState | null; pluginReady: boolean } = {
    problem: problem?.state ?? null,
    pluginReady: plugin.ready,
  },
): string | null {
  if (project.id === settings.visitorsApp) return 'This is Umami itself.'
  if (!project.web) return 'This app is not a web page.'
  if (!project.hostnames.length) {
    return 'It has no public address. Visits are counted on public addresses only.'
  }
  if (!settings.visitorsApp) return 'Umami is not installed. An admin can install it from Apps.'
  if (!settings.visitorsOn) return 'An admin turned visitor tracking off under Settings.'
  if (!project.trackVisitors) return 'Turned off for this app, under its Settings.'
  if (runtime.problem)
    return 'Umami is not counting right now. An admin can see why under Settings → Visitors.'
  if (!project.visitorsSiteId)
    return 'Hangar is adding it to Umami; numbers appear within a minute.'
  if (!runtime.pluginReady) {
    return 'The proxy has not loaded visitor tracking yet. An admin can see why under Settings → Visitors.'
  }
  return null
}

interface Tracker {
  project: Project
  umami: Umami
}

/** The running Umami, or why there is none to talk to. */
async function tracker(ctx: Ctx, settings: Settings): Promise<Tracker> {
  if (!settings.visitorsApp) fail('not_installed', 'Install Umami from Apps to count visits.')
  const [row] = await listCurrentDeployments(ctx.db, settings.visitorsApp)
  if (!row) {
    const project = await getProject(ctx.db, settings.visitorsApp)
    if (!project) fail('not_installed', 'Install Umami from Apps to count visits.')
    fail('not_running', `${project.name} has not gone live yet. Open it to see its deployment.`)
  }
  if (row.project.desiredState !== 'running' || row.deployment.port === null) {
    fail('not_running', `${row.project.name} is stopped. Start it to count visits again.`)
  }
  const host = await upstreamHost(ctx, row.project, row.deployment.number)
  const origin = new URL(appUpstreamUrl({ host, port: row.deployment.port })).origin
  return { project: row.project, umami: createUmami(origin) }
}

/**
 * Signs in to Umami as its admin with the app's `UMAMI_PASSWORD`. A new Umami still has its
 * well-known starting password: Hangar replaces it with that secret the first time.
 */
async function signIn(ctx: Ctx, t: Tracker): Promise<string> {
  const current = session
  if (current?.appId === t.project.id) return current.token
  const password = (await getEnv(ctx, t.project.id))[UMAMI_PASSWORD_ENV]
  if (!password || password.length < 8) {
    fail(
      'signin_failed',
      `${t.project.name} has no ${UMAMI_PASSWORD_ENV}. Add it under its Environment tab: Hangar signs in to Umami as admin with it.`,
    )
  }
  let token = await t.umami.login(UMAMI_START_USER, password)
  if (!token) {
    const start = await t.umami.login(UMAMI_START_USER, UMAMI_START_PASSWORD)
    if (start) {
      token = await t.umami.changePassword(start, UMAMI_START_PASSWORD, password)
      ctx.log.info({ app: t.project.name }, 'Replaced Umami’s starting admin password')
    }
  }
  if (!token) {
    fail(
      'signin_failed',
      `Hangar cannot sign in to ${t.project.name} as admin. If you changed its password in Umami, put the new one in ${UMAMI_PASSWORD_ENV} under the app’s Environment tab.`,
    )
  }
  session = { appId: t.project.id, token }
  // Its password is Hangar's now: it may get its routes (D59).
  if ((await getSettings(ctx.db)).visitorsSecuredApp !== t.project.id) {
    await setSettings(ctx.db, { visitorsSecuredApp: t.project.id })
    ctx.log.info({ app: t.project.name }, 'Umami is secured; it gets its address now')
  }
  return token
}

/** Runs `work` with a token, signing in again once if Umami no longer takes the old one. */
async function withToken<T>(ctx: Ctx, t: Tracker, work: (token: string) => Promise<T>) {
  try {
    return await work(await signIn(ctx, t))
  } catch (error) {
    if (!(error instanceof UmamiError) || error.status !== 401) throw error
    session = null
    return work(await signIn(ctx, t))
  }
}

function stateOf(error: unknown): { state: VisitorsState; message: string } {
  if (error instanceof UmamiTwoFactorError) {
    return {
      state: 'signin_failed',
      message:
        'Two-factor sign-in is on for Umami’s admin, so Hangar cannot sign in. Turn it off in Umami, under that account’s security settings.',
    }
  }
  const state = (error as { visitorsState?: VisitorsState }).visitorsState
  if (state) return { state, message: (error as Error).message }
  if (error instanceof UmamiError && error.status === 0) {
    return { state: 'unreachable', message: 'Umami did not answer. It may still be starting.' }
  }
  return {
    state: 'unreachable',
    message: `Umami answered with an error (${(error as Error).message}). Its Radio tab shows what it printed.`,
  }
}

/**
 * Makes sure every public app has its website in Umami, then rewrites the routes so tracked pages
 * get the script. Runs every minute and after any change that matters; safe at any time.
 */
export async function syncVisitorSites(ctx: Ctx): Promise<void> {
  // One sync at a time, across processes: two could each create a website for the same app.
  await withAdvisoryLock(ctx.db, 'visitors', () => syncUnlocked(ctx))
}

async function syncUnlocked(ctx: Ctx): Promise<void> {
  const settings = await getSettings(ctx.db)
  // Nothing to do without Umami; turning tracking off rewrites the routes itself.
  if (!settings.visitorsApp) {
    problem = null
    return
  }
  // Even with tracking off, a new Umami's starting password is replaced (D59).
  if (!settings.visitorsOn && settings.visitorsSecuredApp === settings.visitorsApp) {
    problem = null
    return
  }
  try {
    const t = await tracker(ctx, settings)
    await withToken(ctx, t, async (token) => {
      if (!settings.visitorsOn) return
      for (const project of await listProjects(ctx.db)) {
        if (!eligible(settings, project)) continue
        await syncSite(ctx, t.umami, token, project)
      }
    })
    problem = null
  } catch (error) {
    const next = stateOf(error)
    if (next.message !== problem?.message) {
      ctx.log.warn({ state: next.state, reason: next.message }, 'Visitor tracking is not counting')
    }
    problem = next
  }
  await syncRouting(ctx)
}

async function syncSite(ctx: Ctx, umami: Umami, token: string, project: Project) {
  const site = { name: project.name, domain: project.hostnames[0]! }
  const key = `${site.name} ${site.domain}`
  if (project.visitorsSiteId) {
    const seen = checked.get(project.visitorsSiteId)
    if (seen?.key === key && Date.now() - seen.at < RECHECK_MS) return
    const found = await umami.website(token, project.visitorsSiteId)
    // Gone (Umami reinstalled without its data): made again with the same id.
    if (!found) await umami.createWebsite(token, { id: project.visitorsSiteId, ...site })
    else if (found.name !== site.name || found.domain !== site.domain) {
      await umami.updateWebsite(token, project.visitorsSiteId, site)
    }
    checked.set(project.visitorsSiteId, { key, at: Date.now() })
    return
  }
  const id = randomUUID()
  await umami.createWebsite(token, { id, ...site })
  await ctx.db.update(projects).set({ visitorsSiteId: id }).where(eq(projects.id, project.id))
  checked.set(id, { key, at: Date.now() })
  ctx.log.info({ project: project.name }, 'Added to Umami: its visits are counted')
}

/**
 * `UMAMI_PASSWORD` is only Hangar's copy: Umami keeps the password itself. So when someone edits
 * it, it is changed in Umami too, with the old one. If the old one no longer works there, the edit
 * is how they tell Hangar the password Umami already has. Best effort; the next sync reports.
 */
export async function followPasswordChange(
  ctx: Ctx,
  project: Project,
  before: string | undefined,
  after: string | undefined,
): Promise<void> {
  if (before === after) return
  const settings = await getSettings(ctx.db)
  if (settings.visitorsApp !== project.id) return
  session = null
  if (!before || !after || after.length < 8) return
  try {
    const { umami } = await tracker(ctx, settings)
    const token = await umami.login(UMAMI_START_USER, before)
    if (token) await umami.changePassword(token, before, after)
  } catch (error) {
    ctx.log.warn({ err: error }, 'Could not change the password in Umami')
  }
}

/** Called when an app is installed from the catalog: the first Umami becomes the tracker. */
export async function adoptTracker(ctx: Ctx, project: Project): Promise<void> {
  const settings = await getSettings(ctx.db)
  if (settings.visitorsApp && (await getProject(ctx.db, settings.visitorsApp))) return
  await setSettings(ctx.db, { visitorsApp: project.id, visitorsOn: true })
  session = null
}

/** Called before a project is deleted: deleting Umami stops tracking until another is installed. */
export async function forgetTracker(ctx: Ctx, projectId: string): Promise<void> {
  const settings = await getSettings(ctx.db)
  if (settings.visitorsApp !== projectId) return
  await setSettings(ctx.db, { visitorsApp: null })
  session = null
  problem = null
}

/** The switch and state for Settings → Visitors, after a fresh look at Umami. */
export async function visitorsSettings(ctx: Ctx): Promise<VisitorsSettingsView> {
  await syncVisitorSites(ctx)
  const pluginReady = await visitsPluginReady(ctx)
  const settings = await getSettings(ctx.db)
  const all = await listProjects(ctx.db)
  const app = settings.visitorsApp ? all.find((p) => p.id === settings.visitorsApp) : undefined
  const owners = new Map(
    (await ctx.db.select({ id: users.id, username: users.username }).from(users)).map((u) => [
      u.id,
      u.username,
    ]),
  )
  let state: VisitorsState = 'ready'
  let message: string | null = null
  if (!app) {
    state = 'not_installed'
    message = 'Install Umami from Apps: every app with a public address is then counted.'
  } else if (!settings.visitorsOn) {
    state = 'off'
  } else if (problem) {
    ;({ state, message } = problem)
  } else if (!pluginReady) {
    state = 'plugin_missing'
    message =
      'The proxy has not loaded Hangar’s visitor tracking, so pages do not get the script yet. Update Hangar with sudo hangar-update, which restarts the proxy with it (run it twice when coming from 0.4.0 or older).'
  }
  const runtime = { problem: problem?.state ?? null, pluginReady }
  return {
    on: settings.visitorsOn,
    app: app
      ? {
          id: app.id,
          name: app.name,
          url: settings.lanDomain ? `http://${appHostname(app.name, settings.lanDomain)}` : null,
        }
      : null,
    state,
    message,
    sites: all
      .filter((p) => p.web && p.hostnames.length && p.id !== settings.visitorsApp)
      .map((p) => {
        const reason = notTrackedReason(settings, p, runtime)
        return {
          app: p.name,
          owner: owners.get(p.ownerId) ?? '',
          hostnames: p.hostnames,
          tracked: reason === null,
          reason,
        }
      }),
  }
}

export async function setVisitorsOn(ctx: Ctx, on: boolean): Promise<VisitorsSettingsView> {
  await setSettings(ctx.db, { visitorsOn: on })
  // Off takes the script off every page at once; on adds it once Umami answers.
  await syncRouting(ctx)
  return visitorsSettings(ctx)
}

const RANGE_MS: Record<VisitorRange, number> = {
  '24h': 24 * 3_600_000,
  '7d': 7 * 24 * 3_600_000,
  '30d': 30 * 24 * 3_600_000,
}

const ZERO: VisitorTotals = { views: 0, visitors: 0, visits: 0, bounceRate: 0, averageSeconds: 0 }

function totalsOf(t: UmamiTotals | undefined): VisitorTotals {
  if (!t) return ZERO
  return {
    views: Math.round(t.pageviews),
    visitors: Math.round(t.visitors),
    visits: Math.round(t.visits),
    bounceRate: t.visits ? Math.min(1, t.bounces / t.visits) : 0,
    averageSeconds: t.visits ? t.totaltime / t.visits : 0,
  }
}

/**
 * Every hour (or day) of the range, oldest first, with Umami's counts where it had any. Umami
 * names buckets like `2026-12-08 14:00:00` or `2026-12-08T14:00:00Z`, in UTC as asked.
 */
export function fillSeries(
  range: VisitorRange,
  endAt: number,
  views: { x: string; y: number }[],
  visitors: { x: string; y: number }[],
): ProjectVisitorsView['series'] {
  const hourly = range === '24h'
  const step = hourly ? 3_600_000 : 86_400_000
  const length = hourly ? 13 : 10
  const key = (x: string) => x.replace('T', ' ').slice(0, length)
  const count = (rows: { x: string; y: number }[]) => {
    const map = new Map<string, number>()
    for (const row of rows) map.set(key(row.x), (map.get(key(row.x)) ?? 0) + row.y)
    return map
  }
  const v = count(views)
  const p = count(visitors)
  const buckets = Math.round(RANGE_MS[range] / step)
  const last = Math.floor(endAt / step) * step
  return Array.from({ length: buckets }, (_, i) => {
    const at = new Date(last - (buckets - 1 - i) * step).toISOString()
    const k = key(at)
    return { at, views: Math.round(v.get(k) ?? 0), visitors: Math.round(p.get(k) ?? 0) }
  })
}

/** An app's numbers for its Visitors tab, read from Umami for the owner. */
export async function projectVisitors(
  ctx: Ctx,
  project: Project,
  range: VisitorRange,
  admin: boolean,
): Promise<ProjectVisitorsView> {
  const settings = await getSettings(ctx.db)
  const empty = (reason: string): ProjectVisitorsView => ({
    tracked: false,
    reason,
    range,
    now: 0,
    totals: ZERO,
    previous: ZERO,
    series: fillSeries(range, Date.now(), [], []),
    pages: [],
    referrers: [],
    consoleUrl: null,
  })
  const reason = notTrackedReason(settings, project, {
    problem: problem?.state ?? null,
    pluginReady: await visitsPluginReady(ctx),
  })
  // The numbers so far stay readable while tracking is paused for this app.
  if (reason && !(project.visitorsSiteId && settings.visitorsApp)) return empty(reason)
  const siteId = project.visitorsSiteId!
  try {
    const t = await tracker(ctx, settings)
    const endAt = Date.now()
    const r = { startAt: endAt - RANGE_MS[range], endAt }
    const [now, stats, series, pages, referrers] = await withToken(ctx, t, (token) =>
      Promise.all([
        t.umami.active(token, siteId),
        t.umami.stats(token, siteId, r),
        t.umami.series(token, siteId, r, range === '24h' ? 'hour' : 'day'),
        t.umami.top(token, siteId, r, 'path', 8),
        t.umami.top(token, siteId, r, 'referrer', 8),
      ]),
    )
    return {
      tracked: reason === null,
      reason,
      range,
      now: Math.round(now),
      totals: totalsOf(stats),
      previous: totalsOf(stats.comparison),
      series: fillSeries(range, endAt, series.pageviews, series.sessions),
      pages: pages.map((row) => ({ path: row.x || '/', visitors: Math.round(row.y) })),
      referrers: referrers
        .filter((row) => row.x)
        .map((row) => ({ source: row.x!, visitors: Math.round(row.y) })),
      consoleUrl:
        admin && settings.lanDomain
          ? `http://${appHostname(t.project.name, settings.lanDomain)}/websites/${siteId}`
          : null,
    }
  } catch (error) {
    const { message } = stateOf(error)
    throw new UserError(
      502,
      'umami_unavailable',
      'Hangar could not read the numbers from Umami.',
      message,
    )
  }
}

import { type AppWidgetSetup, type AppWidgetView, isAppWidgetKind } from '@hangar/shared'
import { eq } from 'drizzle-orm'
import type { Ctx } from '../../context.ts'
import { appWidgets } from '../../db/schema.ts'
import { UserError } from '../../errors.ts'
import { appUpstreamUrl } from '../../platform/proxy.ts'
import { upstreamHost } from '../../worker/app-container.ts'
import type { Project } from '../projects/repo.ts'
import { listCurrentDeployments } from '../projects/repo.ts'
import { type AskApp, WidgetProblem, askAppAt, readWidget } from './readers.ts'

// App widgets (D74): the dashboard asks core, core asks the app over the account network with the
// owner's token, and only the parsed reading comes back. The token never leaves core.

const aad = (projectId: string) => `app-widget:${projectId}`
/** Several dashboards open at once share one look at the app. */
const CACHE_MS = 20_000
const cache = new Map<string, { view: AppWidgetView; at: number }>()

function kindOf(project: Project) {
  if (!isAppWidgetKind(project.catalogId)) {
    throw new UserError(400, 'no_widget', 'This app has no widget.')
  }
  return project.catalogId
}

async function appAsker(ctx: Ctx, project: Project): Promise<AskApp | null> {
  const [row] = await listCurrentDeployments(ctx.db, project.id)
  if (!row || row.project.desiredState !== 'running' || row.deployment.port === null) return null
  const origin = appUpstreamUrl({
    host: await upstreamHost(ctx, row.project, row.deployment.number),
    port: row.deployment.port,
  })
  return askAppAt(new URL(origin).origin)
}

async function look(
  ctx: Ctx,
  project: Project,
  token: string,
  entities: string[],
  ask?: AskApp,
): Promise<AppWidgetView> {
  const kind = kindOf(project)
  const base = { kind, configured: true, entities, at: new Date().toISOString() }
  const asker = ask ?? (await appAsker(ctx, project))
  if (!asker) return { ...base, reading: null, problem: 'The app is not running.' }
  try {
    return { ...base, reading: await readWidget(kind, asker, token, entities), problem: null }
  } catch (error) {
    if (!(error instanceof WidgetProblem)) throw error
    return { ...base, reading: null, problem: error.message }
  }
}

export async function appWidgetView(
  ctx: Ctx,
  project: Project,
  ask?: AskApp,
): Promise<AppWidgetView> {
  const kind = kindOf(project)
  const [row] = await ctx.db.select().from(appWidgets).where(eq(appWidgets.projectId, project.id))
  if (!row) {
    return { kind, configured: false, entities: [], reading: null, problem: null, at: null }
  }
  const hit = cache.get(project.id)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.view
  const view = await look(
    ctx,
    project,
    ctx.crypto.open(row.tokenSealed, aad(project.id)),
    row.entities,
    ask,
  )
  cache.set(project.id, { view, at: Date.now() })
  return view
}

/**
 * Saves the token only once the app accepts it, so a wrong paste is caught in the form. A token
 * the app refuses is not kept; one that cannot be checked because the app is down is.
 */
export async function setAppWidget(
  ctx: Ctx,
  project: Project,
  input: Required<AppWidgetSetup>,
  ask?: AskApp,
): Promise<AppWidgetView> {
  const kind = kindOf(project)
  const entities = kind === 'home-assistant' ? [...new Set(input.entities)] : []
  const view = await look(ctx, project, input.token, entities, ask)
  if (view.problem && view.problem !== 'The app is not running.') {
    throw new UserError(400, 'widget_token', view.problem)
  }
  const values = {
    tokenSealed: ctx.crypto.seal(input.token, aad(project.id)),
    entities,
    updatedAt: new Date(),
  }
  await ctx.db
    .insert(appWidgets)
    .values({ projectId: project.id, ...values })
    .onConflictDoUpdate({ target: appWidgets.projectId, set: values })
  cache.set(project.id, { view, at: Date.now() })
  return view
}

export async function clearAppWidget(ctx: Ctx, project: Project): Promise<AppWidgetView> {
  const kind = kindOf(project)
  await ctx.db.delete(appWidgets).where(eq(appWidgets.projectId, project.id))
  cache.delete(project.id)
  return { kind, configured: false, entities: [], reading: null, problem: null, at: null }
}

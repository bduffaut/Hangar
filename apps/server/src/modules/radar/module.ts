// Radar (D82): the security module. On by default, because it only reads: the computer's open
// ports and SSH settings through read-only probes, the apps' settings, Instruments' readings, failed
// sign-ins and the proxy's refused requests. The one change it makes, updating an app, happens
// only when its owner presses Fix.
import {
  contract,
  imageRepository,
  RADAR_MODULE_ID,
  type RadarOverview,
  RADAR_FINDINGS_LISTED,
  RADAR_SWEEPS,
  severityRank,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { defineModule } from '../../core/modules/types.ts'
import { UserError } from '../../errors.ts'
import { OK, route } from '../../http/server.ts'
import { queueBranchHead } from '../deployments/service.ts'
import { getProject, listProjects } from '../projects/repo.ts'
import { listUsableProjects } from '../teams/repo.ts'
import { canUse } from '../teams/service.ts'
import { updateProjectSettings } from '../projects/service.ts'
import { appVersion } from '../projects/versions.ts'
import { createExplainer, ExplainerError } from './explainer.ts'
import { radarSettings, type RadarSettings } from './settings.ts'
import {
  deleteState,
  type FindingRow,
  getFinding,
  getState,
  openFindings,
  setIgnored,
  setState,
} from './store.ts'
import { SWEEPS } from './sweeps.ts'
import { lookAtConnections } from './watch/connections.ts'
import { watchRoutes } from './watch/routes.ts'

const KEY_STATE = 'explainer-key'
const KEY_AAD = 'radar:explainer-key'

async function explainerKey(ctx: Ctx): Promise<string | null> {
  const sealed = await getState<string>(ctx.db, KEY_STATE)
  if (!sealed) return null
  try {
    return ctx.crypto.open(sealed, KEY_AAD)
  } catch {
    return null
  }
}

interface Viewer {
  id: string
  role: 'admin' | 'member'
}

/** Admins see everything; members see the findings of the apps they can use (D85). */
async function visible(ctx: Ctx, viewer: Viewer) {
  const projects = await listProjects(ctx.db)
  const names = new Map(projects.map((p) => [p.id, p.name]))
  const mine = new Set((await listUsableProjects(ctx.db, viewer.id)).map((p) => p.id))
  const canSee = (row: Pick<FindingRow, 'projectId'>) =>
    viewer.role === 'admin' || (row.projectId !== null && mine.has(row.projectId))
  return { names, canSee }
}

/** What Security found that `viewer` may see, most serious first. */
export async function radarOverview(
  ctx: Ctx,
  viewer: Viewer,
  settings: RadarSettings,
): Promise<RadarOverview> {
  const { names, canSee } = await visible(ctx, viewer)
  const rows = (await openFindings(ctx.db))
    .filter(canSee)
    .sort(
      (a, b) =>
        Number(a.ignoredAt !== null) - Number(b.ignoredAt !== null) ||
        severityRank(a.severity) - severityRank(b.severity) ||
        b.lastSeenAt.getTime() - a.lastSeenAt.getTime(),
    )
    .slice(0, RADAR_FINDINGS_LISTED)
  const admin = viewer.role === 'admin'
  const key = await explainerKey(ctx)
  const sweeps = Object.fromEntries(
    await Promise.all(
      RADAR_SWEEPS.map(async (s) => [s, await getState<string>(ctx.db, `sweep:${s}`)] as const),
    ),
  ) as RadarOverview['sweeps']
  const gaps = admin
    ? (await Promise.all(RADAR_SWEEPS.map((s) => getState<string[]>(ctx.db, `gaps:${s}`))))
        .flat()
        .filter((g): g is string => !!g)
    : []
  return {
    findings: rows.map((r) => ({
      key: r.key,
      check: r.check as RadarOverview['findings'][number]['check'],
      severity: r.severity,
      title: r.title,
      detail: r.detail,
      steps: r.steps,
      projectId: r.projectId,
      appName: r.projectId ? (names.get(r.projectId) ?? null) : null,
      fix: r.fix ? { label: r.fix.label, effect: r.fix.effect } : null,
      firstSeenAt: r.firstSeenAt.toISOString(),
      lastSeenAt: r.lastSeenAt.toISOString(),
      ignoredAt: r.ignoredAt?.toISOString() ?? null,
      ignoredReason: r.ignoredReason,
    })),
    sweeps,
    gaps,
    explainer: createExplainer(settings.explainer, key) !== null,
    explainerSetup: admin ? { provider: settings.explainer.provider, keySet: key !== null } : null,
  }
}

async function visibleFinding(ctx: Ctx, viewer: Viewer, key: string): Promise<FindingRow> {
  const row = await getFinding(ctx.db, key)
  if (!row || row.resolvedAt || !(await visible(ctx, viewer)).canSee(row)) {
    throw new UserError(
      404,
      'not_found',
      'Security has nothing open by that name. It may have been fixed already.',
    )
  }
  return row
}

/** Looks at everything now, instead of when each check is next due. */
export async function sweepNow(ctx: Ctx, settings: RadarSettings): Promise<void> {
  for (const sweep of RADAR_SWEEPS) await SWEEPS[sweep](ctx, settings)
}

/** Marks an open finding as one to live with, or watches it again. */
export async function ignoreFinding(
  ctx: Ctx,
  viewer: Viewer,
  key: string,
  ignored: boolean,
  reason: string | null = null,
): Promise<FindingRow> {
  const row = await visibleFinding(ctx, viewer, key)
  await setIgnored(ctx.db, key, ignored, reason)
  return row
}

export const radarModule = defineModule({
  id: RADAR_MODULE_ID,
  name: 'Security',
  description:
    'Counts the traffic to your apps, shows who is attacking and blocks them, and looks for weak spots, unusual behaviour and passwords being guessed.',
  settings: radarSettings,
  // Unless someone asks for blocking, it only reads, and uses no container of its own: on unless hangar.yml turns it off.
  defaultEnabled: true,
  pages: [{ path: '/m/radar', title: 'Security', icon: 'radar' }],
  tasks: [
    {
      name: 'posture',
      everyMinutes: 30,
      run: (ctx, settings, now) => SWEEPS.posture(ctx, settings, now).then(() => {}),
    },
    {
      name: 'anomaly',
      everyMinutes: 5,
      run: (ctx, settings, now) => SWEEPS.anomaly(ctx, settings, now).then(() => {}),
    },
    {
      name: 'threat',
      everyMinutes: 5,
      async run(ctx, settings, now) {
        // The check for odd connections reads what this look finds.
        await lookAtConnections(ctx, now)
        await SWEEPS.threat(ctx, settings, now)
      },
    },
  ],
  routes(http, module) {
    const { ctx } = http
    watchRoutes(http, module)
    const viewerOf = (auth: { user: { id: string; role: 'admin' | 'member' } } | null) => auth!.user

    route(http, contract.radarOverview, async ({ auth }) =>
      radarOverview(ctx, viewerOf(auth), await module.settings()),
    )

    route(http, contract.radarSweep, async ({ auth }) => {
      const settings = await module.settings()
      await sweepNow(ctx, settings)
      return radarOverview(ctx, viewerOf(auth), settings)
    })

    route(http, contract.radarFix, async ({ auth, params }) => {
      const viewer = viewerOf(auth)
      const row = await visibleFinding(ctx, viewer, params.key)
      if (row.fix?.id !== 'update-image' || !row.projectId) {
        throw new UserError(
          400,
          'no_fix',
          "Hangar can't fix this one itself. The steps say what to do.",
        )
      }
      const project = await getProject(ctx.db, row.projectId)
      if (!project) throw new UserError(404, 'not_found', 'That app is gone.')
      if (!(await canUse(ctx, viewer.id, project))) {
        throw new UserError(403, 'not_owner', `Only ${project.name}'s owner can update it.`)
      }
      const version = await appVersion(ctx, project)
      if (!version.newest || !project.image) {
        throw new UserError(409, 'up_to_date', `${project.name} has no newer version any more.`)
      }
      const updated = await updateProjectSettings(ctx, viewer.role, project, {
        image: `${imageRepository(project.image)}:${version.newest}`,
      })
      await queueBranchHead(ctx, updated, 'manual')
      // The next sweep would see it too, but the page should not offer the fix twice.
      await SWEEPS.posture(ctx, await module.settings())
      return radarOverview(ctx, viewer, await module.settings())
    })

    route(http, contract.radarIgnore, async ({ auth, params, body }) => {
      const viewer = viewerOf(auth)
      await ignoreFinding(ctx, viewer, params.key, body.ignored)
      return radarOverview(ctx, viewer, await module.settings())
    })

    route(http, contract.radarExplain, async ({ auth, params }) => {
      const viewer = viewerOf(auth)
      const row = await visibleFinding(ctx, viewer, params.key)
      const explain = createExplainer((await module.settings()).explainer, await explainerKey(ctx))
      if (!explain) {
        throw new UserError(
          409,
          'explainer_off',
          'Explain is not set up. An admin can choose a model in hangar.yml under modules.radar.explainer.',
        )
      }
      const appName = row.projectId
        ? ((await getProject(ctx.db, row.projectId))?.name ?? null)
        : null
      try {
        return {
          text: await explain({ title: row.title, detail: row.detail, steps: row.steps, appName }),
        }
      } catch (error) {
        if (error instanceof ExplainerError)
          throw new UserError(502, 'explainer_failed', error.message)
        throw error
      }
    })

    route(http, contract.radarExplainerKey, async ({ body }) => {
      const key = body.apiKey.trim()
      if (key) await setState(ctx.db, KEY_STATE, ctx.crypto.seal(key, KEY_AAD))
      else await deleteState(ctx.db, KEY_STATE)
      return OK
    })
  },
  commands: [
    {
      name: 'sweep',
      summary: 'Look now, and list what Security finds',
      adminOnly: true,
      async run(ctx, { settings, print }) {
        await sweepNow(ctx, settings)
        const rows = (await openFindings(ctx.db)).sort(
          (a, b) => severityRank(a.severity) - severityRank(b.severity),
        )
        if (!rows.length) print('Security found nothing.')
        for (const r of rows)
          print(`${r.severity.padEnd(6)} ${r.title}${r.ignoredAt ? ' (ignored)' : ''}`)
        for (const sweep of RADAR_SWEEPS) {
          for (const gap of (await getState<string[]>(ctx.db, `gaps:${sweep}`)) ?? [])
            print(`Note: ${gap}`)
        }
        return rows.some((r) => r.severity === 'high' && !r.ignoredAt) ? 1 : 0
      },
    },
  ],
})

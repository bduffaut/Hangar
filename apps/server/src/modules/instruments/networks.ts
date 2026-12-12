// Apps that read what Instruments keeps (D83): a catalog app whose manifest lists `instruments`
// under `moduleNetworks`, such as Grafana, joins Instruments' private network while the module is
// on, so it reaches Prometheus by name. Only apps an admin owns: Prometheus holds the whole
// computer's readings, which members don't see.
import type { CatalogApp } from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { adminIds } from '../alerts/repo.ts'
import { findTemplate } from '../catalog/templates.ts'
import { listProjects } from '../projects/repo.ts'
import { coreTarget, MODULE_ID, NETWORK } from './services.ts'

export interface ModuleNetworkApp {
  ownerRole: 'admin' | 'member'
  hostNetwork: boolean
  template: Pick<CatalogApp, 'moduleNetworks'> | null
}

/** Whether `app` should be on Instruments' network, given whether the module is on. Pure. */
export function joinsInstruments(app: ModuleNetworkApp, instrumentsOn: boolean): boolean {
  return (
    instrumentsOn &&
    !app.hostNetwork &&
    app.ownerRole === 'admin' &&
    (app.template?.moduleNetworks ?? []).includes('instruments')
  )
}

/** Makes sure the network exists, with core on it, before an app container joins it. */
export async function ensureInstrumentsNetwork(ctx: Ctx, extraPeers: string[] = []): Promise<void> {
  await ctx.docker.ensureModuleNetwork(NETWORK, MODULE_ID, [
    coreTarget(ctx.config.coreUrl).host,
    ...extraPeers,
  ])
}

export { NETWORK as INSTRUMENTS_NETWORK }

/**
 * Puts apps that read Instruments on its network while they run, for an app installed before
 * Instruments was turned on, or an owner who became an admin. A new deployment joins at start.
 */
export async function joinRunningApps(ctx: Ctx): Promise<number> {
  const candidates = (await listProjects(ctx.db)).filter(
    (p) => p.catalogId && findTemplate(ctx, p.catalogId)?.moduleNetworks?.includes('instruments'),
  )
  if (!candidates.length) return 0
  const admins = new Set(await adminIds(ctx.db))
  const names: string[] = []
  for (const project of candidates) {
    const app = {
      ownerRole: admins.has(project.ownerId) ? ('admin' as const) : ('member' as const),
      hostNetwork: project.hostNetwork,
      template: findTemplate(ctx, project.catalogId!),
    }
    if (!joinsInstruments(app, true)) continue
    const workloads = await ctx.runtime.list({ kind: 'app', projectId: project.id })
    names.push(...workloads.filter((w) => w.running).map((w) => w.name))
  }
  if (names.length) await ensureInstrumentsNetwork(ctx, names)
  return names.length
}

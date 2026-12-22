import { CONTAINER_STOP_GRACE_SECONDS, DEFAULT_APP_PORT, defaultDomain } from '@hangar/shared'
import { createHash } from 'node:crypto'
import type { Ctx } from '../context.ts'
import { projectLockKey, withAdvisoryLock } from '../db/lock.ts'
import { updateDeployment } from '../modules/deployments/repo.ts'
import {
  listCurrentDeployments,
  listProjectRoutes,
  listProjects,
} from '../modules/projects/repo.ts'
import { blocksForProxy } from '../modules/radar/watch/service.ts'
import { getSettings } from '../modules/settings/repo.ts'
import { getTunnelToken } from '../modules/settings/secrets.ts'
import { writeHttpsPorts } from '../modules/https/service.ts'
import { needsAdmin } from '../modules/storage/service.ts'
import { visitsPluginReady } from '../modules/visitors/service.ts'
import { getUser } from '../modules/users/repo.ts'
import { LABELS } from '../platform/docker.ts'
import { appContainerName, appCopyName, copyNumberOf } from '../platform/names.ts'
import type { WorkloadSummary } from '../core/runtime/types.ts'
import { copiesOf } from './copies.ts'
import { appServiceName, appUpstreamUrl, renderRouting } from '../platform/proxy.ts'
import { ensureOwnerNetwork, startAppContainer, upstreamHost } from './app-container.ts'
import { ensureStack, stopStack } from './stack.ts'

// There is one routing file, so every write to it is serialized across processes.
const ROUTING_LOCK = 'routing'

interface RouteTarget {
  deploymentNumber: number
  deploymentId: string
  port: number
}

/** Rewrites Traefik's routing file from the database. Safe to call at any time. */
export async function syncRouting(ctx: Ctx): Promise<void> {
  await withAdvisoryLock(ctx.db, ROUTING_LOCK, () => writeRouting(ctx))
}

/**
 * Routes `projectName` to a new container, then runs `confirm` (wait for Traefik, record the
 * deployment as live) before any other routing write can happen. If `confirm` returns false or
 * throws, routing is restored from the database.
 */
export async function switchRoute(
  ctx: Ctx,
  projectName: string,
  target: RouteTarget,
  confirm: () => Promise<boolean>,
): Promise<boolean> {
  return withAdvisoryLock(ctx.db, ROUTING_LOCK, async () => {
    await writeRouting(ctx, { [projectName]: target })
    let confirmed = false
    try {
      confirmed = await confirm()
      return confirmed
    } finally {
      if (!confirmed) await writeRouting(ctx)
    }
  })
}

/** The other copies of a deployment that run (D84), in order: `-r2`, `-r3`, ... */
export function runningCopies(
  workloads: WorkloadSummary[],
  projectId: string,
  projectName: string,
  deploymentNumber: number,
  deploymentId: string | null,
): string[] {
  return workloads
    .filter((w) => w.running && w.projectId === projectId && w.deploymentId === deploymentId)
    .map((w) => ({ name: w.name, copy: copyNumberOf(w.name, projectName, deploymentNumber) }))
    .filter((w): w is { name: string; copy: number } => w.copy !== null && w.copy > 1)
    .sort((a, b) => a.copy - b.copy)
    .map((w) => w.name)
}

/**
 * `leaving` names copies (D84) about to be removed: they are left out of the routing now, so no
 * visit reaches a copy in the moment between its removal and the next routing write.
 */
async function writeRouting(
  ctx: Ctx,
  overrides: Record<string, RouteTarget> = {},
  leaving: ReadonlySet<string> = new Set(),
): Promise<void> {
  const settings = await getSettings(ctx.db)
  if (!settings.lanIp || !settings.lanDomain) {
    ctx.log.warn('No LAN address configured yet (HANGAR_LAN_IP); routing is not written')
    return
  }

  const rows = await listProjectRoutes(ctx.db)
  // Copies of a deployment (D84) are routed while they run; the first always is, as before.
  const workloads = rows.some((r) => (r.advanced?.replicas ?? 1) > 1)
    ? await ctx.runtime.list({ kind: 'app' }).catch(() => [])
    : []
  const apps = await Promise.all(
    rows.map(async (row) => {
      const override = overrides[row.name]
      const number = override?.deploymentNumber ?? row.deploymentNumber
      const deploymentId = override?.deploymentId ?? row.deploymentId
      const port = override?.port ?? row.port
      const running = override !== undefined || row.desiredState === 'running'
      // An app that is not a web page (D51) is never routed: visitors get core's page for it.
      const routed = row.web && running && number !== null && port !== null
      // On the computer's own network (D54), the app is reached at the computer's address.
      const host = routed ? await upstreamHost(ctx, row, number).catch(() => null) : null
      const copies =
        host && !row.hostNetwork && number !== null
          ? runningCopies(workloads, row.id, row.name, number, deploymentId).filter(
              (copy) => !leaving.has(copy),
            )
          : []
      return {
        id: row.id,
        name: row.name,
        hostnames: row.hostnames,
        httpsPort: row.httpsPort,
        target: host && port !== null ? { host, port } : null,
        ...(copies.length ? { copies, healthPath: row.advanced?.healthPath ?? null } : {}),
        // A new Umami: no route until Hangar replaced its well-known password (D59).
        hidden: row.id === settings.visitorsApp && settings.visitorsSecuredApp !== row.id,
        // Visitor tracking (D59): the computer's switch, the owner's, and its website in Umami.
        visitorsSiteId:
          settings.visitorsOn && row.trackVisitors && row.id !== settings.visitorsApp
            ? row.visitorsSiteId
            : null,
      }
    }),
  )
  const tracker = settings.visitorsApp ? apps.find((a) => a.id === settings.visitorsApp) : null
  const visitors =
    tracker?.target && !tracker.hidden
      ? { target: tracker.target, pluginReady: await visitsPluginReady(ctx) }
      : undefined

  const changed = await ctx.proxy.apply(
    renderRouting({
      lanIp: settings.lanIp,
      lanDomain: settings.lanDomain,
      defaultDomain: defaultDomain(settings),
      privateHostname: ctx.config.tailscaleHostname,
      coreUrl: ctx.config.coreUrl,
      proxyApiKey: ctx.config.proxyApiKey,
      apps,
      visitors,
      https: settings.https,
      blocked: await blocksForProxy(ctx),
    }),
  )
  if (changed) ctx.log.info({ apps: apps.length }, 'Routing updated')
  // The computer's helper serves the https ports (D57); keep its list as current as the routes.
  await writeHttpsPorts(ctx)
}

/**
 * Converges Docker and Traefik to the database: each project's current deployment runs (or is
 * stopped) as desired, recreated from its image if the container is gone. Idempotent.
 */
export async function reconcile(ctx: Ctx): Promise<void> {
  await reconnectOwnerNetworks(ctx)
  for (const { project: listed } of await listCurrentDeployments(ctx.db)) {
    try {
      await withAdvisoryLock(ctx.db, projectLockKey(listed.id), () =>
        reconcileProject(ctx, listed.id),
      )
    } catch (error) {
      ctx.log.error({ err: error, project: listed.name }, 'Could not reconcile app container')
    }
  }
  await syncRouting(ctx)
  await ensureTunnel(ctx).catch((error: unknown) => {
    ctx.log.error({ err: error }, 'Could not start the Cloudflare tunnel')
  })
}

/**
 * Puts Traefik and core back on every account's network. They lose those attachments when they
 * are recreated, which an update can do to the proxy alone, and apps would stop answering.
 */
export async function reconnectOwnerNetworks(ctx: Ctx): Promise<void> {
  const owners = new Set((await listProjects(ctx.db)).map((p) => p.ownerId))
  for (const ownerId of owners) {
    await ensureOwnerNetwork(ctx, ownerId).catch((error: unknown) => {
      ctx.log.error({ err: error, ownerId }, 'Could not attach to an app network')
    })
  }
}

/** Converges one project (after start, stop, or a settings change) and the routing file. */
export async function reconcileOne(ctx: Ctx, projectId: string): Promise<void> {
  await withAdvisoryLock(ctx.db, projectLockKey(projectId), () => reconcileProject(ctx, projectId))
  await syncRouting(ctx)
}

// Pinned by digest; upgrade deliberately.
const CLOUDFLARED_IMAGE =
  'cloudflare/cloudflared:2026.9.3@sha256:072c067d25ccbe61d46e18f0d0723255f2bb5304f7317caa95b27031520ff92c'

/**
 * Runs `hangar-tunnel` if and only if a Cloudflare tunnel token is set, recreating it when the
 * token changes. The container is labelled with a hash of the token, never the token itself.
 */
export async function ensureTunnel(ctx: Ctx): Promise<void> {
  const token = await getTunnelToken(ctx)
  const existing = await ctx.docker.listTunnels()
  if (!token) {
    for (const container of existing) await ctx.runtime.remove(container.id, 10)
    return
  }
  const tokenHash = createHash('sha256').update(token).digest('hex').slice(0, 16)
  const current = existing.find((c) => c.labels[LABELS.tunnelToken] === tokenHash)
  if (current?.running && existing.length === 1) return
  if (current && existing.length === 1) {
    await ctx.runtime.start(current.id)
    return
  }
  for (const container of existing) await ctx.runtime.remove(container.id, 10)
  await ctx.docker.ensureImage(CLOUDFLARED_IMAGE)
  await ctx.docker.runTunnel({ image: CLOUDFLARED_IMAGE, token, tokenHash })
  ctx.log.info('Cloudflare tunnel started')
}

/** Call with the project lock held, so the current deployment cannot change underneath. */
async function reconcileProject(ctx: Ctx, projectId: string): Promise<void> {
  const [current] = await listCurrentDeployments(ctx.db, projectId)
  if (!current) return
  const { project, deployment } = current
  const name = appContainerName(project.name, deployment.number)
  const state = await ctx.runtime.inspect(name)
  if (project.desiredState === 'stopped') {
    if (state?.running) await ctx.runtime.stop(name, CONTAINER_STOP_GRACE_SECONDS)
    for (const copy of await copiesOfDeployment(ctx, project, deployment)) {
      if (copy.running) await ctx.runtime.stop(copy.id, CONTAINER_STOP_GRACE_SECONDS)
    }
    await stopStack(ctx, project)
    return
  }
  if (state) {
    // A stack's services (D44) come back first if one stopped or was removed. The app keeps
    // running meanwhile; a failure is logged and tried again on the next pass.
    try {
      await ensureStack(ctx, project)
    } catch (error) {
      ctx.log.warn({ err: error, project: project.name }, 'Could not bring a stack service up')
      return
    }
  }
  if (state && !state.running && !state.restarting) {
    await ctx.runtime.start(name)
    ctx.log.info({ container: name }, 'Started stopped app container')
  } else if (!state) {
    if (
      (await needsAdmin(ctx, project)) &&
      (await getUser(ctx.db, project.ownerId))?.role !== 'admin'
    ) {
      ctx.log.warn(
        { project: project.name },
        'Not recreating an app whose owner is no longer an admin',
      )
      return
    }
    if (!deployment.imageTag || !(await ctx.docker.imageExists(deployment.imageTag))) {
      ctx.log.error({ project: project.name }, 'Current deployment image is missing')
      return
    }
    const port = deployment.port ?? DEFAULT_APP_PORT
    const { id } = await startAppContainer(ctx, project, deployment, deployment.imageTag, port)
    await updateDeployment(ctx.db, deployment.id, { containerId: id })
    ctx.log.info({ container: name }, 'Recreated missing app container')
  }
  await reconcileCopies(ctx, project, deployment)
}

/** The current deployment's other copies (D84) that exist, running or not. */
async function copiesOfDeployment(
  ctx: Ctx,
  project: { id: string; name: string },
  deployment: { id: string; number: number },
): Promise<(WorkloadSummary & { copy: number })[]> {
  const workloads = await ctx.runtime.list({ kind: 'app', projectId: project.id })
  return workloads.flatMap((w) => {
    const copy = copyNumberOf(w.name, project.name, deployment.number)
    return w.deploymentId === deployment.id && copy !== null && copy > 1 ? [{ ...w, copy }] : []
  })
}

/**
 * Brings the running copies to the number asked for (D84): starts a stopped one, recreates a
 * missing one from the deployment's image, and removes copies beyond the number. A new copy is
 * routed by the next routing write, which follows every reconcile. Call with the project lock held.
 */
async function reconcileCopies(
  ctx: Ctx,
  project: Parameters<typeof startAppContainer>[1],
  deployment: Parameters<typeof startAppContainer>[2] & {
    imageTag: string | null
    port: number | null
  },
): Promise<void> {
  const existing = await copiesOfDeployment(ctx, project, deployment)
  const { count } = await copiesOf(ctx, project)
  const extras = existing.filter((c) => c.copy > count)
  const routed = extras.filter((c) => c.running)
  if (routed.length) {
    // Take them out of Traefik's list first, so no visit lands on a copy that is going away.
    const port = deployment.port ?? DEFAULT_APP_PORT
    await withAdvisoryLock(ctx.db, ROUTING_LOCK, async () => {
      await writeRouting(ctx, {}, new Set(routed.map((c) => c.name)))
      await ctx.proxy
        .waitForServiceWithout(
          appServiceName(project.name),
          routed.map((c) => appUpstreamUrl({ host: c.name, port })),
        )
        .catch((error: unknown) => {
          ctx.log.warn({ err: error, project: project.name }, 'Traefik kept a copy in its list')
        })
    })
  }
  for (const extra of extras) {
    await ctx.runtime.remove(extra.id, CONTAINER_STOP_GRACE_SECONDS)
    ctx.log.info({ container: extra.name }, 'Removed an app copy that is no longer asked for')
  }
  if (count <= 1) return
  if (!deployment.imageTag || !(await ctx.docker.imageExists(deployment.imageTag))) return
  for (let copy = 2; copy <= count; copy++) {
    const found = existing.find((c) => c.copy === copy)
    const name = appCopyName(project.name, deployment.number, copy)
    if (found?.running) continue
    if (found) {
      await ctx.runtime.start(found.id)
      ctx.log.info({ container: name }, 'Started a stopped app copy')
      continue
    }
    const port = deployment.port ?? DEFAULT_APP_PORT
    await startAppContainer(
      ctx,
      project,
      deployment,
      deployment.imageTag,
      port,
      undefined,
      undefined,
      copy,
    )
    ctx.log.info({ container: name }, 'Started an app copy')
  }
}

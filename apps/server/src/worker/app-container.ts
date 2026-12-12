import type { Ctx } from '../context.ts'
import type { WorkloadSpec } from '../core/runtime/types.ts'
import type { Deployment } from '../modules/deployments/repo.ts'
import { getEnv } from '../modules/env-vars/service.ts'
import type { Project } from '../modules/projects/repo.ts'
import { httpsUrlOf } from '../modules/https/service.ts'
import { listAppVolumes } from '../modules/storage/repo.ts'
import { keptVolumeName, resolveMounts } from '../modules/storage/service.ts'
import { appAlias, appCopyName, ownerNetworkName } from '../platform/names.ts'
import { ensureStack } from './stack.ts'
import { addressEnvValue, imageRepository, isTemplateFilePath } from '@hangar/shared'
import { writeFileIfMissing } from '../platform/host.ts'
import { findTemplate } from '../modules/catalog/templates.ts'
import { listAppDevices } from '../modules/devices/repo.ts'
import { listAppPorts } from '../modules/ports/repo.ts'
import { listSerialDevices } from '../platform/host.ts'
import { serialDeviceName } from '@hangar/shared'
import { portHost, portInUseMessage } from '../modules/ports/service.ts'
import { moduleRegistry } from '../core/modules/index.ts'
import {
  ensureInstrumentsNetwork,
  INSTRUMENTS_NETWORK,
  joinsInstruments,
} from '../modules/instruments/networks.ts'
import { getUser } from '../modules/users/repo.ts'

/**
 * Where Traefik and core reach a deployment's container: its name on the account's network, or,
 * for an app on the computer's own network (D54), that network's gateway, which is the computer.
 */
export async function upstreamHost(
  ctx: Ctx,
  project: { name: string; ownerId: string; hostNetwork: boolean },
  deploymentNumber: number,
  copy = 1,
): Promise<string> {
  if (!project.hostNetwork) return appCopyName(project.name, deploymentNumber, copy)
  const gateway = await ctx.docker.networkGateway(ownerNetworkName(project.ownerId))
  if (!gateway) throw new Error('Could not find the computer’s address on the app network')
  return gateway
}

/** Makes sure an account's network exists, with Traefik and core attached to reach its apps. */
export async function ensureOwnerNetwork(ctx: Ctx, ownerId: string): Promise<string> {
  const network = ownerNetworkName(ownerId)
  const peers = [ctx.config.proxyHost, new URL(ctx.config.coreUrl).hostname]
  await ctx.docker.ensureAppNetwork(network, ownerId, peers)
  return network
}

/**
 * Starts the container for a deployment with the project's env vars (current ones unless given),
 * `PORT`, memory limit, storage, libraries, the graphics chip if granted, and managed labels. It
 * is not routed until the routing file says so. A stack's services (D44) are brought up first,
 * and the container joins their private network.
 */
export async function startAppContainer(
  ctx: Ctx,
  project: Project,
  deployment: Pick<Deployment, 'id' | 'number'>,
  image: string,
  port: number,
  env?: Record<string, string>,
  log?: (line: string) => void,
  /** Which copy of the deployment (D84); the first is its own container. */
  copy = 1,
): Promise<{ name: string; id: string }> {
  const name = appCopyName(project.name, deployment.number, copy)
  // The first copy says what it does; the others do the same quietly.
  if (copy > 1) log = undefined
  env ??= await getEnv(ctx, project.id)
  // An app that must be told its own public addresses (D48).
  const addressEnv = project.catalogId
    ? findTemplate(ctx, project.catalogId)?.addressEnv
    : undefined
  if (addressEnv && project.hostnames.length) {
    env = { ...env, [addressEnv]: addressEnvValue(env[addressEnv], project.hostnames) }
  }
  // An app that must know its own https:// address (D57), like a password manager.
  const httpsEnv = project.catalogId
    ? findTemplate(ctx, project.catalogId)?.privateHttps?.env
    : undefined
  const httpsUrl = httpsUrlOf(ctx, project.httpsPort)
  if (httpsEnv && httpsUrl) env = { ...env, [httpsEnv]: httpsUrl }
  const network = await ensureOwnerNetwork(ctx, project.ownerId)
  const mounts = await resolveMounts(ctx, project, null, log)
  // A template's starting files (D53), into kept folders the app still has, only when missing.
  const template = project.catalogId ? findTemplate(ctx, project.catalogId) : null
  const ownVolumes = template?.files?.length ? await listAppVolumes(ctx.db, [project.id]) : []
  for (const file of copy > 1 ? [] : (template?.files ?? [])) {
    const own = ownVolumes.find((v) => v.name === file.volume && !v.service)
    const volume = keptVolumeName(project.name, own ?? { name: file.volume, libraryId: null })
    if (!isTemplateFilePath(file.path) || !mounts.some((m) => m.source === volume)) continue
    if (await writeFileIfMissing(ctx, volume, file.path, file.content)) {
      log?.(`Wrote ${file.path} into ${file.volume}, the starting settings for ${template!.name}`)
    }
  }
  const stackNetwork = await ensureStack(ctx, project, log)
  // A module's private network (D83), for an app like Grafana that reads what Instruments keeps.
  const moduleNetworks: string[] = []
  if (template?.moduleNetworks?.length) {
    const owner = await getUser(ctx.db, project.ownerId)
    const instrumentsOn = (await moduleRegistry(ctx).state('instruments')).enabled
    const app = { ownerRole: owner?.role ?? 'member', hostNetwork: project.hostNetwork, template }
    if (joinsInstruments(app, instrumentsOn)) {
      await ensureInstrumentsNetwork(ctx)
      moduleNetworks.push(INSTRUMENTS_NETWORK)
    }
  }
  const extraNetworks = project.hostNetwork
    ? []
    : [...(stackNetwork ? [stackNetwork] : []), ...moduleNetworks]
  // USB sticks (D55): each must be plugged in now; Docker follows the stable link at start.
  const devices = await listAppDevices(ctx.db, [project.id])
  if (devices.length) {
    const plugged = await listSerialDevices(ctx)
    const missing = devices.find((d) => !plugged.some((p) => p.path === d.path))
    if (missing) {
      throw new Error(
        `${serialDeviceName(missing.path)} is not plugged in. Plug it into the computer, then update the app again.`,
      )
    }
  }
  const alias = appAlias(project.name)
  // Ports that are not web pages (D51), on the Tailscale address only.
  const ports = await listAppPorts(ctx.db, [project.id])
  const { ip } = ports.length ? await portHost(ctx) : { ip: null }
  if (ports.length && !ip) {
    throw new Error(
      'This app publishes ports, but Hangar does not know this computer’s Tailscale address (HANGAR_LAN_IP). Run sudo hangar-tailscale.',
    )
  }
  const spec: WorkloadSpec = {
    name,
    kind: 'app',
    // Other apps of the account reach it by its name (D50).
    ...(alias ? { aliases: [alias] } : {}),
    ...(ports.length ? { ports: ports.map((p) => ({ ...p, hostIp: ip! })) } : {}),
    // A template's own command, while the app runs any version of the template's image.
    ...(template?.command &&
    project.image &&
    imageRepository(project.image) === imageRepository(template.image)
      ? { command: template.command }
      : {}),
    ...(devices.length
      ? { devices: devices.map(({ path, mountPath }) => ({ path, mountPath })) }
      : {}),
    image,
    owner: { projectId: project.id, deploymentId: deployment.id },
    env: { ...env, PORT: String(port) },
    // Advanced overrides (progressive disclosure): a CPU limit and a restart policy, if set.
    resources: {
      memoryMb: project.memoryLimitMb,
      ...(project.advanced.cpus ? { cpus: project.advanced.cpus } : {}),
    },
    ...(project.advanced.restart ? { restart: project.advanced.restart } : {}),
    network: project.hostNetwork ? 'host' : network,
    mounts,
    gpu: project.gpu,
    ...(extraNetworks.length ? { extraNetworks } : {}),
  }
  const id = await ctx.runtime.deploy(spec).catch((error: unknown) => {
    const inUse = portInUseMessage(error, ports)
    throw inUse ? new Error(inUse) : error
  })
  return { name, id }
}

import { PassThrough, type Readable } from 'node:stream'
import Dockerode from 'dockerode'
import type { LogRange, WorkloadSpec } from '../core/runtime/types.ts'

/**
 * The tunnel's network, shared with Traefik and core. Each account's apps and builds get a network
 * of their own (see `ensureAppNetwork`), so they cannot connect to the database or directly to
 * another account's containers. Traefik remains a way to reach any routed app, like any visitor.
 */

/**
 * How a bind mount sees mounts made on the computer later. Private, so nothing crosses either
 * way; except for a folder holding Docker's own data (Instruments reads `/`), where Docker 29 refuses
 * private and requires `rslave`, which still only lets mounts flow in from the computer, never out.
 */
export function bindPropagation(source: string): 'rprivate' | 'rslave' {
  const folder = source.replace(/\/+$/, '') || '/'
  const docker = '/var/lib/docker'
  const holdsDocker =
    folder === '/' ||
    docker.startsWith(`${folder}/`) ||
    folder === docker ||
    folder.startsWith(`${docker}/`)
  return holdsDocker ? 'rslave' : 'rprivate'
}
/**
 * What an app with the graphics chip switched on gets (D92): the render nodes under /dev/dri
 * (video transcoding on Intel and AMD), plus every NVIDIA card through Docker's `nvidia` runtime
 * when the computer has one (CUDA for machine learning). Without that runtime, only /dev/dri.
 */
export function gpuHostConfig(gpu: boolean | undefined, nvidia: boolean) {
  if (!gpu) return { devices: [], deviceRequests: [] }
  return {
    devices: [{ PathOnHost: '/dev/dri', PathInContainer: '/dev/dri', CgroupPermissions: 'rwm' }],
    deviceRequests: nvidia ? [{ Driver: 'nvidia', Count: -1, Capabilities: [['gpu']] }] : [],
  }
}

/** Whether Docker lists the NVIDIA runtime (installed by nvidia-container-toolkit). */
export function hasNvidiaRuntime(info: { Runtimes?: Record<string, unknown> }): boolean {
  return Boolean(info.Runtimes && 'nvidia' in info.Runtimes)
}

export const APP_NETWORK = 'hangar-apps'
const APP_PIDS_LIMIT = 4096
const APP_CPU_SHARES = 512
// Docker's defaults minus what a web app never needs: raw sockets (spoofing, ARP tricks on the
// bridge), device nodes, and writing to the audit log. Apps cannot gain privileges with setuid.
const APP_DROPPED_CAPABILITIES = ['NET_RAW', 'MKNOD', 'AUDIT_WRITE', 'SETFCAP']

// Every container Hangar creates carries these labels; cleanup finds containers by label, never by name.
export const LABELS = {
  managed: 'hangar.managed',
  kind: 'hangar.kind',
  project: 'hangar.project',
  deployment: 'hangar.deployment',
  /** On a network: the account whose apps run on it. */
  owner: 'hangar.owner',
  /** On the tunnel container: a hash of the token it runs with, to detect a changed token. */
  tunnelToken: 'hangar.tunnel-token',
  /** On a data volume: the app it was made for (by name), kept after the app is deleted. */
  app: 'hangar.app',
  /** On a stack service container (D44): its service name, and a hash of how it was made. */
  service: 'hangar.service',
  serviceSpec: 'hangar.service-spec',
  /** On a job's run container (D65): the run it belongs to. */
  run: 'hangar.run',
  /** On a module's service container (D77): the module it belongs to. */
  module: 'hangar.module',
} as const

/** One mount of an app container: a Hangar volume, or a library folder from the computer. */
export interface AppMount {
  type: 'volume' | 'bind'
  source: string
  target: string
  readOnly: boolean
}

export interface DataVolume {
  name: string
  /** The app it was made for, and the account that owned it. */
  app: string | null
  ownerId: string | null
  /** The folder on a drive it is bound to (D56); null for Docker's own storage. */
  device: string | null
}

export const TUNNEL_CONTAINER = 'hangar-tunnel'

/** A job's run (D65): a fresh container of the app's live image that runs one command, then goes. */
/** A short-lived backup helper (D68). */
export interface HelperSpec {
  name: string
  image: string
  command: string
  env: Record<string, string>
  mounts: { type: 'volume' | 'bind'; source: string; target: string; readOnly: boolean }[]
  /** None when null. */
  network: string | null
  memoryMb?: number
}
const HELPER_OUTPUT_MAX = 256 * 1024

export interface RunContainerSpec {
  name: string
  image: string
  projectId: string
  runId: string
  command: string
  env: Record<string, string>
  memoryLimitMb: number
  network: string
  extraNetworks?: string[]
  mounts?: AppMount[]
  hostNetwork?: boolean
}

/** Docker's view of a container's health: `none` when it has no health check. */
export type ContainerHealth = 'starting' | 'healthy' | 'unhealthy' | 'none'

export interface ManagedContainer {
  id: string
  name: string
  projectId: string | null
  deploymentId: string | null
  running: boolean
  labels: Record<string, string>
}

export interface PublishedPort {
  container: string
  image: string
  port: number
  protocol: 'tcp' | 'udp'
  projectId: string | null
}

export interface ContainerStats {
  cpuPercent: number
  memoryUsedBytes: number
}

export interface ContainerState {
  running: boolean
  restarting: boolean
  /** Restarts by the restart policy; above zero means the app has crashed at least once. */
  restartCount: number
  exitCode: number
  /** When the container last started, or null if it never has. */
  startedAt: Date | null
  /** It last stopped because it ran out of memory. */
  oomKilled: boolean
  /** The image's own health check, as Docker runs it; `none` without one. */
  health: ContainerHealth
  /** Health checks failed in a row; 0 without a health check. */
  failingStreak: number
  /** The hash of what it was made from (`hangar.service-spec`), or null. */
  fingerprint: string | null
}

/** Docker writes `0001-01-01T00:00:00Z` for a time that never happened. */
function validDate(value: string | undefined): Date | null {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) && date.getUTCFullYear() > 1970 ? date : null
}

const isNotFound = (error: unknown) => (error as { statusCode?: number }).statusCode === 404

/** Docker multiplexes stdout and stderr into frames: 1 byte stream, 3 padding, 4 bytes length. */
/** How much of a command's output is held while it runs, in characters. */
const EXEC_OUTPUT_KEPT = 4096

/** How far back the output from before a container's last start is looked for, in lines. */
export const BEFORE_START_LINES = 20_000

/** Something Docker did to one of Hangar's containers (D104). */
export interface ContainerEvent {
  action: 'kill' | 'oom' | 'die'
  containerId: string
  kind: string | null
  projectId: string | null
  service: string | null
  exitCode: number | null
  /** The signal of a `kill`, as Docker numbers it. */
  signal: string | null
  at: Date
  /** Docker's own time for it, to carry on from after a lost connection. */
  timeNano: string
}

/** One line of Docker's event stream, or null when it is not about a container of Hangar's. */
export function readContainerEvent(line: string): ContainerEvent | null {
  let event: {
    Type?: string
    Action?: string
    time?: number
    Actor?: { ID?: string; Attributes?: Record<string, string> }
  }
  try {
    event = JSON.parse(line)
  } catch {
    return null
  }
  const { Action: action, Actor: actor } = event
  if (event.Type !== 'container' || !actor?.ID || !event.time) return null
  if (action !== 'kill' && action !== 'oom' && action !== 'die') return null
  const about = actor.Attributes ?? {}
  const exitCode = Number.parseInt(about.exitCode ?? '', 10)
  return {
    action,
    containerId: actor.ID,
    kind: about[LABELS.kind] ?? null,
    projectId: about[LABELS.project] ?? null,
    service: about[LABELS.service] ?? null,
    exitCode: Number.isNaN(exitCode) ? null : exitCode,
    signal: about.signal ?? null,
    at: new Date(event.time * 1000),
    // Read from the text: as a number it is past what JavaScript holds exactly.
    timeNano: /"timeNano":(\d+)/.exec(line)?.[1] ?? `${event.time}000000000`,
  }
}

function demuxLogs(buffer: Buffer): string {
  let out = ''
  let offset = 0
  while (offset + 8 <= buffer.length) {
    const size = buffer.readUInt32BE(offset + 4)
    out += buffer.subarray(offset + 8, offset + 8 + size).toString('utf8')
    offset += 8 + size
  }
  return out
}

export function createDocker(docker = new Dockerode()) {
  // The runtime list only changes when the toolkit is installed, so it is read once per minute.
  let nvidia: { value: boolean; at: number } | null = null
  async function nvidiaRuntime(): Promise<boolean> {
    if (nvidia && Date.now() - nvidia.at < 60_000) return nvidia.value
    const value = await docker
      .info()
      .then((info: { Runtimes?: Record<string, unknown> }) => hasNvidiaRuntime(info))
      .catch(() => false)
    nvidia = { value, at: Date.now() }
    return value
  }

  /** A data volume's owner and, when it lives on a drive, the folder it is bound to (D56). */
  async function inspectDataVolume(
    name: string,
  ): Promise<{ ownerId: string | null; device: string | null } | null> {
    const existing = await docker
      .getVolume(name)
      .inspect()
      .catch((error: unknown) => {
        if (isNotFound(error)) return null
        throw error
      })
    if (!existing) return null
    const options = existing.Options as Record<string, string> | null | undefined
    return {
      ownerId: existing.Labels?.[LABELS.owner] ?? null,
      device: options?.o === 'bind' ? (options.device ?? null) : null,
    }
  }

  async function inspectContainer(idOrName: string) {
    try {
      return await docker.getContainer(idOrName).inspect()
    } catch (error) {
      if (isNotFound(error)) return null
      throw error
    }
  }

  /** A stopped container holding one volume at /data, for copying its files in or out (D71). */
  async function volumeCarrier(volume: string, image: string, readOnly: boolean) {
    await api.ensureImage(image)
    return docker.createContainer({
      name: `hangar-move-${Math.random().toString(16).slice(2, 10)}`,
      Image: image,
      Entrypoint: ['true'],
      Labels: { [LABELS.managed]: 'true', [LABELS.kind]: 'backup' },
      NetworkDisabled: true,
      HostConfig: {
        Mounts: [{ Type: 'volume', Source: volume, Target: '/data', ReadOnly: readOnly }],
        NetworkMode: 'none',
      },
    })
  }

  /** Limits shared by apps and stack services: memory, processes, CPU weight, capabilities. */
  function appHostConfig(spec: { network: string; memoryLimitMb: number; mounts?: AppMount[] }) {
    return {
      NetworkMode: spec.network,
      RestartPolicy: { Name: 'unless-stopped' },
      CapDrop: APP_DROPPED_CAPABILITIES,
      SecurityOpt: ['no-new-privileges'],
      Memory: spec.memoryLimitMb * 1024 * 1024,
      // Volumes and library folders. A bind source must already exist: Docker refuses a
      // missing folder instead of creating it as root (the Mounts API, not -v).
      Mounts: (spec.mounts ?? []).map((m) => ({
        Type: m.type,
        Source: m.source,
        Target: m.target,
        ReadOnly: m.readOnly,
        ...(m.type === 'bind' ? { BindOptions: { Propagation: bindPropagation(m.source) } } : {}),
      })),
      // A runaway app (fork loop, busy loop) must not starve the database or Hangar itself:
      // cap its processes, and give it half the default CPU weight when the CPU is contended.
      PidsLimit: APP_PIDS_LIMIT,
      CpuShares: APP_CPU_SHARES,
      LogConfig: { Type: 'json-file', Config: { 'max-size': '10m', 'max-file': '3' } },
    }
  }

  const api = {
    /** The machine Docker runs on (not this container): its name and operating system. */
    /** Whether apps with the graphics chip on also get NVIDIA cards (CUDA). */
    nvidiaRuntime,

    async hostInfo() {
      const info = (await docker.info()) as { Name?: string; OperatingSystem?: string }
      return { hostname: info.Name ?? null, os: info.OperatingSystem ?? null }
    },

    async imageExists(ref: string): Promise<boolean> {
      try {
        await docker.getImage(ref).inspect()
        return true
      } catch (error) {
        if (isNotFound(error)) return false
        throw error
      }
    },

    async exposedPorts(ref: string): Promise<number[]> {
      const image = await docker.getImage(ref).inspect()
      return Object.keys(image.Config.ExposedPorts ?? {})
        .filter((key) => key.endsWith('/tcp'))
        .map((key) => Number.parseInt(key, 10))
        .filter((port) => Number.isInteger(port))
    },

    /**
     * The image's own health check command (its `HEALTHCHECK`), as the argv to run inside the
     * container: `CMD-SHELL` becomes `/bin/sh -c`. Null for none or `HEALTHCHECK NONE`.
     */
    async imageHealthCheck(ref: string): Promise<string[] | null> {
      const image = await docker.getImage(ref).inspect()
      const test = (image.Config as { Healthcheck?: { Test?: string[] } }).Healthcheck?.Test
      if (!test?.length) return null
      if (test[0] === 'CMD-SHELL' && test[1]) return ['/bin/sh', '-c', test[1]]
      if (test[0] === 'CMD' && test.length > 1) return test.slice(1)
      return null
    },

    /**
     * Runs a command once inside a running container, as its own user, and returns its exit code
     * and the end of its output. A command still running after `timeoutMs` counts as failed.
     */
    async execOnce(
      idOrName: string,
      cmd: string[],
      timeoutMs: number,
    ): Promise<{ exitCode: number; output: string }> {
      const exec = await docker.getContainer(idOrName).exec({
        Cmd: cmd,
        AttachStdout: true,
        AttachStderr: true,
      })
      const stream = await exec.start({ hijack: true, stdin: false })
      // Only the end is kept while it streams: an image's own health check may print without end.
      const out = new PassThrough()
      docker.modem.demuxStream(stream, out, out)
      let printed = ''
      out.on('data', (chunk: Buffer) => {
        printed = (printed + chunk.toString('utf8')).slice(-EXEC_OUTPUT_KEPT)
      })
      const finished = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), timeoutMs)
        stream.on('end', () => {
          clearTimeout(timer)
          resolve(true)
        })
        stream.on('error', () => {
          clearTimeout(timer)
          resolve(false)
        })
      })
      if (!finished) stream.destroy()
      const info = await exec.inspect()
      const output = printed.trim().slice(-500)
      return { exitCode: finished ? (info.ExitCode ?? 1) : 124, output }
    },

    /** Every tag of Hangar's app images (`hangar/*:*`). */
    async listAppImageTags(): Promise<string[]> {
      const images = await docker.listImages({ filters: { reference: ['hangar/*'] } })
      return images
        .flatMap((image) => image.RepoTags ?? [])
        .filter((tag) => tag.startsWith('hangar/'))
    },

    /** Image tags in a repository, e.g. every `hangar/blog:*`. */
    async listTags(repository: string): Promise<string[]> {
      const images = await docker.listImages({ filters: { reference: [`${repository}:*`] } })
      return images
        .flatMap((image) => image.RepoTags ?? [])
        .filter((tag) => tag.startsWith(`${repository}:`))
    },

    async removeImage(ref: string): Promise<void> {
      try {
        await docker.getImage(ref).remove()
      } catch (error) {
        if (!isNotFound(error)) throw error
      }
    },

    /**
     * Creates an account's app network if needed and attaches `peers` (Traefik and core) to it.
     * Safe to repeat: a recreated proxy loses these attachments, and this puts them back.
     */
    async ensureAppNetwork(name: string, ownerId: string, peers: string[]): Promise<void> {
      const network = docker.getNetwork(name)
      const info = await network.inspect().catch(async (error: unknown) => {
        if (!isNotFound(error)) throw error
        await docker.createNetwork({
          Name: name,
          Driver: 'bridge',
          Labels: { [LABELS.managed]: 'true', [LABELS.owner]: ownerId },
        })
        return (await network.inspect()) as { Containers?: Record<string, { Name: string }> }
      })
      const attached = Object.values(
        (info as { Containers?: Record<string, { Name: string }> }).Containers ?? {},
      ).map((container) => container.Name)
      for (const peer of peers) {
        if (attached.includes(peer)) continue
        await network.connect({ Container: peer }).catch((error: unknown) => {
          // Not a container here (development and tests), or attached a moment ago.
          const status = (error as { statusCode?: number }).statusCode
          if (status !== 404 && status !== 403) throw error
        })
      }
    },

    /**
     * A module's own network (D81): internal, so nothing on it reaches the internet, and joined
     * only by the module's services and `peers` (core). Safe to repeat.
     */
    async ensureModuleNetwork(name: string, moduleId: string, peers: string[]): Promise<void> {
      const network = docker.getNetwork(name)
      const info = (await network.inspect().catch(async (error: unknown) => {
        if (!isNotFound(error)) throw error
        await docker.createNetwork({
          Name: name,
          Driver: 'bridge',
          Internal: true,
          Labels: { [LABELS.managed]: 'true', [LABELS.module]: moduleId },
        })
        return network.inspect()
      })) as { Containers?: Record<string, { Name: string }> }
      const attached = Object.values(info.Containers ?? {}).map((c) => c.Name)
      for (const peer of peers) {
        if (attached.includes(peer)) continue
        await network.connect({ Container: peer }).catch((error: unknown) => {
          // Not a container here (development and tests), or attached a moment ago.
          const status = (error as { statusCode?: number }).statusCode
          if (status !== 404 && status !== 403) throw error
        })
      }
    },

    /** A network's gateway: the computer itself, as seen from containers on that network. */
    async networkGateway(name: string): Promise<string | null> {
      const info = (await docker
        .getNetwork(name)
        .inspect()
        .catch(() => null)) as { IPAM?: { Config?: { Gateway?: string }[] } } | null
      return info?.IPAM?.Config?.find((c) => c.Gateway && !c.Gateway.includes(':'))?.Gateway ?? null
    },

    /** Removes an account's network, detaching the peers first. Missing networks are ignored. */
    async removeAppNetwork(name: string): Promise<void> {
      const network = docker.getNetwork(name)
      try {
        const info = (await network.inspect()) as { Containers?: Record<string, { Name: string }> }
        for (const container of Object.values(info.Containers ?? {})) {
          await network.disconnect({ Container: container.Name, Force: true })
        }
        await network.remove()
      } catch (error) {
        if (!isNotFound(error)) throw error
      }
    },

    /** Creates and starts an app container on its network. Replaces a leftover with the same name. */
    /**
     * Creates and starts a workload (D78): an app, a stack's service or a module's service, with
     * the same limits for each. Replaces a leftover with the same name. A failure to start leaves
     * nothing half made behind (a port another program holds, for example).
     */
    async runWorkload(spec: WorkloadSpec): Promise<string> {
      const leftover = await inspectContainer(spec.name)
      if (leftover) await docker.getContainer(leftover.Id).remove({ force: true, v: true })
      const hostNetwork = spec.network === 'host'
      const health = spec.healthCheck
      const gpu = gpuHostConfig(spec.gpu, spec.gpu ? await nvidiaRuntime() : false)
      const container = await docker.createContainer({
        name: spec.name,
        Image: spec.image,
        Env: Object.entries(spec.env).map(([key, value]) => `${key}=${value}`),
        ...(spec.entrypoint?.length ? { Entrypoint: spec.entrypoint } : {}),
        ...(spec.command?.length ? { Cmd: spec.command } : {}),
        ...(spec.ports?.length
          ? {
              ExposedPorts: Object.fromEntries(
                spec.ports.map((p) => [`${p.port}/${p.protocol}`, {}]),
              ),
            }
          : {}),
        Labels: {
          [LABELS.managed]: 'true',
          [LABELS.kind]: spec.kind,
          ...(spec.owner.projectId ? { [LABELS.project]: spec.owner.projectId } : {}),
          ...(spec.owner.deploymentId ? { [LABELS.deployment]: spec.owner.deploymentId } : {}),
          ...(spec.owner.service ? { [LABELS.service]: spec.owner.service } : {}),
          ...(spec.owner.module ? { [LABELS.module]: spec.owner.module } : {}),
          ...(spec.fingerprint ? { [LABELS.serviceSpec]: spec.fingerprint } : {}),
        },
        ...(health
          ? {
              Healthcheck: {
                Test: ['CMD-SHELL', health.command],
                Interval: health.intervalSeconds * 1e9,
                Timeout: health.timeoutSeconds * 1e9,
                Retries: health.retries,
                StartPeriod: health.startSeconds * 1e9,
              },
            }
          : {}),
        ...(spec.aliases?.length && !hostNetwork
          ? { NetworkingConfig: { EndpointsConfig: { [spec.network]: { Aliases: spec.aliases } } } }
          : {}),
        HostConfig: {
          ...appHostConfig({
            network: spec.network,
            memoryLimitMb: spec.resources.memoryMb,
            mounts: spec.mounts,
          }),
          RestartPolicy: { Name: spec.restart ?? 'unless-stopped' },
          ...(spec.resources.cpus ? { NanoCpus: Math.round(spec.resources.cpus * 1e9) } : {}),
          ...(spec.resources.shmMb ? { ShmSize: spec.resources.shmMb * 1024 * 1024 } : {}),
          PortBindings: Object.fromEntries(
            (spec.ports ?? []).map((p) => {
              if (!p.hostIp || p.hostIp === '0.0.0.0') throw new Error('Ports need an address')
              return [
                `${p.port}/${p.protocol}`,
                [{ HostIp: p.hostIp, HostPort: String(p.hostPort) }],
              ]
            }),
          ),
          ...(gpu.deviceRequests.length ? { DeviceRequests: gpu.deviceRequests } : {}),
          Devices: [
            ...gpu.devices,
            ...(spec.devices ?? []).map((d) => ({
              PathOnHost: d.path,
              PathInContainer: d.mountPath,
              CgroupPermissions: 'rwm',
            })),
          ],
        },
      })
      try {
        for (const network of hostNetwork ? [] : (spec.extraNetworks ?? [])) {
          await docker.getNetwork(network).connect({ Container: container.id })
        }
        await container.start()
      } catch (error) {
        await container.remove({ force: true }).catch(() => {})
        throw error
      }
      return container.id
    },

    /** Creates a stack's private network if needed. Only the stack's own containers join it. */
    async ensureStackNetwork(name: string, projectId: string): Promise<void> {
      const network = docker.getNetwork(name)
      await network.inspect().catch(async (error: unknown) => {
        if (!isNotFound(error)) throw error
        await docker.createNetwork({
          Name: name,
          Driver: 'bridge',
          Internal: false,
          Labels: { [LABELS.managed]: 'true', [LABELS.project]: projectId },
        })
      })
    },

    async containerState(idOrName: string): Promise<ContainerState | null> {
      const info = await inspectContainer(idOrName)
      if (!info) return null
      return {
        running: info.State.Running,
        restarting: info.State.Restarting,
        restartCount: info.RestartCount,
        exitCode: info.State.ExitCode,
        startedAt: validDate(info.State.StartedAt),
        oomKilled: info.State.OOMKilled,
        health: (info.State.Health?.Status as ContainerHealth | undefined) ?? 'none',
        failingStreak: info.State.Health?.FailingStreak ?? 0,
        fingerprint: info.Config.Labels?.[LABELS.serviceSpec] ?? null,
      }
    },

    async startContainer(idOrName: string): Promise<void> {
      await docker.getContainer(idOrName).start()
    },

    async stopContainer(idOrName: string, graceSeconds: number): Promise<void> {
      try {
        await docker.getContainer(idOrName).stop({ t: graceSeconds })
      } catch (error) {
        // 304: already stopped.
        if (!isNotFound(error) && (error as { statusCode?: number }).statusCode !== 304) throw error
      }
    },

    /** Stops with a grace period, then removes. Missing containers are ignored. */
    async removeContainer(idOrName: string, graceSeconds = 0): Promise<void> {
      try {
        const container = docker.getContainer(idOrName)
        if (graceSeconds > 0) await container.stop({ t: graceSeconds }).catch(() => {})
        await container.remove({ force: true, v: true })
      } catch (error) {
        if (!isNotFound(error)) throw error
      }
    },

    async containerLogTail(
      idOrName: string,
      lines: number,
      range: LogRange = {},
    ): Promise<string[]> {
      try {
        const container = docker.getContainer(idOrName)
        let until: number | undefined
        if (range.beforeStart) {
          const started = validDate((await container.inspect()).State.StartedAt)
          if (!started) return []
          until = started.getTime() / 1000
        }
        const output = await container.logs({
          stdout: true,
          stderr: true,
          // Docker counts back from the end before it looks at `until`, so ask for more, then cut.
          tail: until ? Math.max(lines, BEFORE_START_LINES) : lines,
          follow: false,
          ...(range.since ? { since: range.since.getTime() / 1000 } : {}),
          ...(until ? { until } : {}),
        })
        return demuxLogs(output).split(/\r?\n/).filter(Boolean).slice(-lines)
      } catch (error) {
        if (isNotFound(error)) return []
        throw error
      }
    },

    /**
     * Follows what happens to Hangar's containers, from just after `after` (a `timeNano`) when
     * given. Resolves when Docker ends the stream or `signal` aborts.
     */
    async followContainerEvents(
      onEvent: (event: ContainerEvent) => void,
      signal: AbortSignal,
      after?: string,
    ): Promise<void> {
      const from = after && String(BigInt(after) + 1n).padStart(10, '0')
      const stream = (await docker.getEvents({
        filters: {
          type: ['container'],
          event: ['kill', 'oom', 'die'],
          label: [`${LABELS.managed}=true`],
        },
        ...(from ? { since: `${from.slice(0, -9)}.${from.slice(-9)}` as unknown as number } : {}),
        abortSignal: signal,
      })) as Readable
      stream.setEncoding('utf8')
      let rest = ''
      try {
        for await (const chunk of stream) {
          const lines = (rest + String(chunk)).split('\n')
          rest = lines.pop()!
          for (const line of lines) {
            const event = readContainerEvent(line)
            if (event) onEvent(event)
          }
        }
      } catch (error) {
        if (!signal.aborted) throw error
      }
    },

    /**
     * Runs one command in a fresh container (D65) with the app's limits and networks, passing
     * what it prints to `onOutput` as it comes. Resolves with the exit code once it ends; abort
     * `signal` to stop it. The container is always removed afterwards.
     */
    async runOnce(
      spec: RunContainerSpec,
      onOutput: (text: string) => void,
      signal: AbortSignal,
    ): Promise<number> {
      const leftover = await inspectContainer(spec.name)
      if (leftover) await docker.getContainer(leftover.Id).remove({ force: true, v: true })
      const container = await docker.createContainer({
        name: spec.name,
        Image: spec.image,
        // `sh -c`, so a command can use pipes and `&&`; the image's own entrypoint is skipped.
        Entrypoint: ['sh', '-c'],
        Cmd: [spec.command],
        Env: Object.entries(spec.env).map(([key, value]) => `${key}=${value}`),
        Labels: {
          [LABELS.managed]: 'true',
          [LABELS.kind]: 'run',
          [LABELS.project]: spec.projectId,
          [LABELS.run]: spec.runId,
        },
        HostConfig: {
          ...appHostConfig(spec),
          RestartPolicy: { Name: 'no' },
          ...(spec.hostNetwork ? { NetworkMode: 'host' } : {}),
        },
      })
      try {
        for (const network of spec.hostNetwork ? [] : (spec.extraNetworks ?? [])) {
          await docker.getNetwork(network).connect({ Container: container.id })
        }
        const raw = (await container.attach({
          stream: true,
          stdout: true,
          stderr: true,
        })) as unknown as Readable
        const out = new PassThrough()
        docker.modem.demuxStream(raw, out, out)
        out.on('data', (chunk: Buffer) => onOutput(chunk.toString('utf8')))
        raw.on('error', () => {})
        await container.start()
        const stop = () => void container.stop({ t: 5 }).catch(() => {})
        if (signal.aborted) stop()
        signal.addEventListener('abort', stop, { once: true })
        try {
          const { StatusCode } = (await container.wait()) as { StatusCode: number }
          // Let the last of the output arrive before the stream is dropped.
          await new Promise((resolve) => setTimeout(resolve, 100))
          return StatusCode
        } finally {
          signal.removeEventListener('abort', stop)
          raw.destroy()
        }
      } finally {
        await container.remove({ force: true, v: true }).catch(() => {})
      }
    },

    /**
     * Runs a backup helper (D68) to the end and returns its exit code and the last of its output.
     * It has no capabilities but reading every file, and no network unless given one.
     */
    async runHelper(
      spec: HelperSpec,
      signal?: AbortSignal,
    ): Promise<{ exitCode: number; output: string }> {
      const leftover = await inspectContainer(spec.name)
      if (leftover) await docker.getContainer(leftover.Id).remove({ force: true, v: true })
      await api.ensureImage(spec.image)
      const container = await docker.createContainer({
        name: spec.name,
        Image: spec.image,
        Entrypoint: ['sh', '-c'],
        Cmd: [spec.command],
        User: '0:0',
        Env: Object.entries(spec.env).map(([key, value]) => `${key}=${value}`),
        Labels: { [LABELS.managed]: 'true', [LABELS.kind]: 'backup' },
        HostConfig: {
          Mounts: spec.mounts.map((m) => ({
            Type: m.type,
            Source: m.source,
            Target: m.target,
            ReadOnly: m.readOnly,
          })),
          NetworkMode: spec.network ?? 'none',
          // Reading (and, for a restore, writing) any file, whoever owns it; nothing more.
          CapDrop: ['ALL'],
          CapAdd: ['DAC_OVERRIDE', 'DAC_READ_SEARCH', 'CHOWN', 'FOWNER', 'FSETID'],
          SecurityOpt: ['no-new-privileges'],
          Memory: (spec.memoryMb ?? 1024) * 1024 * 1024,
          PidsLimit: 256,
        },
      })
      try {
        const raw = (await container.attach({
          stream: true,
          stdout: true,
          stderr: true,
        })) as unknown as Readable
        const out = new PassThrough()
        docker.modem.demuxStream(raw, out, out)
        let output = ''
        out.on('data', (chunk: Buffer) => {
          output = (output + chunk.toString('utf8')).slice(-HELPER_OUTPUT_MAX)
        })
        raw.on('error', () => {})
        await container.start()
        const stop = () => void container.stop({ t: 10 }).catch(() => {})
        if (signal?.aborted) stop()
        signal?.addEventListener('abort', stop, { once: true })
        try {
          const { StatusCode } = (await container.wait()) as { StatusCode: number }
          await new Promise((resolve) => setTimeout(resolve, 100))
          return { exitCode: StatusCode, output }
        } finally {
          signal?.removeEventListener('abort', stop)
          raw.destroy()
        }
      } finally {
        await container.remove({ force: true, v: true }).catch(() => {})
      }
    },

    /**
     * A volume's files as a tar stream, read through a container that is created and never started
     * (D71). Every path in the stream starts with `data/`. Call `close` when the stream is read.
     */
    async readVolume(
      volume: string,
      image: string,
    ): Promise<{ stream: Readable; close: () => Promise<void> }> {
      const container = await volumeCarrier(volume, image, true)
      try {
        const stream = (await container.getArchive({ path: '/data' })) as unknown as Readable
        return {
          stream,
          close: () => container.remove({ force: true, v: false }).then(() => undefined),
        }
      } catch (error) {
        await container.remove({ force: true, v: false }).catch(() => {})
        throw error
      }
    },

    /** Unpacks a tar stream from `readVolume` into a volume, keeping owners and modes (D71). */
    async writeVolume(volume: string, image: string, tar: Readable): Promise<void> {
      const container = await volumeCarrier(volume, image, false)
      try {
        await container.putArchive(tar, { path: '/' })
      } finally {
        await container.remove({ force: true, v: false }).catch(() => {})
      }
    },

    /** Freezes a container's processes, for a consistent copy of its storage (D68). */
    async pauseContainer(idOrName: string): Promise<void> {
      await docker.getContainer(idOrName).pause()
    },
    async unpauseContainer(idOrName: string): Promise<void> {
      await docker
        .getContainer(idOrName)
        .unpause()
        .catch((error: unknown) => {
          if (!isNotFound(error)) throw error
        })
    },

    /** The image and the networks of a container, such as Hangar's own database. */
    async containerPlacement(
      idOrName: string,
    ): Promise<{ image: string; networks: string[] } | null> {
      const info = await inspectContainer(idOrName)
      if (!info) return null
      return {
        image: info.Config.Image,
        networks: Object.keys(info.NetworkSettings.Networks ?? {}),
      }
    },

    listManagedRuns: () => listManaged('run'),
    listManagedApps: (projectId?: string) => listManaged('app', projectId),
    listManagedServices: (projectId?: string) => listManaged('service', projectId),
    listManagedModules: (module?: string) => listManaged('module', undefined, module),
    listTunnels: () => listManaged('tunnel'),
    listOtherContainers: listOthers,

    /** Pulls an image if it is not present yet. */
    async ensureImage(ref: string): Promise<void> {
      if (await api.imageExists(ref)) return
      const stream = await docker.pull(ref)
      await new Promise<void>((resolve, reject) =>
        docker.modem.followProgress(stream, (error) => (error ? reject(error) : resolve())),
      )
    },

    /** Starts cloudflared with the tunnel token in its environment (never on its command line). */
    async runTunnel(spec: { image: string; token: string; tokenHash: string }): Promise<void> {
      await api.removeContainer(TUNNEL_CONTAINER)
      const container = await docker.createContainer({
        name: TUNNEL_CONTAINER,
        Image: spec.image,
        Cmd: ['tunnel', '--no-autoupdate', 'run'],
        Env: [`TUNNEL_TOKEN=${spec.token}`],
        Labels: {
          [LABELS.managed]: 'true',
          [LABELS.kind]: 'tunnel',
          [LABELS.tunnelToken]: spec.tokenHash,
        },
        HostConfig: {
          NetworkMode: APP_NETWORK,
          RestartPolicy: { Name: 'unless-stopped' },
          CapDrop: ['ALL'],
          SecurityOpt: ['no-new-privileges'],
          LogConfig: { Type: 'json-file', Config: { 'max-size': '10m', 'max-file': '3' } },
        },
      })
      await container.start()
    },

    async restartContainer(idOrName: string, graceSeconds: number): Promise<void> {
      await docker.getContainer(idOrName).restart({ t: graceSeconds })
    },

    /**
     * Follows a container's output, starting with the last `tail` lines. Returns a text stream of
     * stdout and stderr combined; destroy it (or abort `signal`) to stop following.
     */
    async followLogs(idOrName: string, tail: number, signal: AbortSignal): Promise<Readable> {
      const container = docker.getContainer(idOrName)
      const raw = (await container.logs({
        stdout: true,
        stderr: true,
        follow: true,
        tail,
        abortSignal: signal,
      })) as unknown as Readable
      const out = new PassThrough()
      docker.modem.demuxStream(raw, out, out)
      raw.on('end', () => out.end())
      // A broken connection (ECONNRESET when Docker or the reader goes away) ends the output; it
      // must never surface as an unhandled stream error, which would stop the whole process.
      raw.on('error', () => {
        if (!out.destroyed) out.end()
      })
      out.on('close', () => raw.destroy())
      signal.addEventListener('abort', () => raw.destroy(), { once: true })
      return out
    },

    async containerStats(idOrName: string): Promise<ContainerStats | null> {
      try {
        const stats = await docker.getContainer(idOrName).stats({ stream: false })
        const cpuDelta =
          stats.cpu_stats.cpu_usage.total_usage - stats.precpu_stats.cpu_usage.total_usage
        const systemDelta =
          (stats.cpu_stats.system_cpu_usage ?? 0) - (stats.precpu_stats.system_cpu_usage ?? 0)
        const cpus = stats.cpu_stats.online_cpus ?? 1
        const cache =
          (stats.memory_stats.stats as { inactive_file?: number } | undefined)?.inactive_file ?? 0
        return {
          cpuPercent: systemDelta > 0 ? (cpuDelta / systemDelta) * cpus * 100 : 0,
          memoryUsedBytes: Math.max(0, (stats.memory_stats.usage ?? 0) - cache),
        }
      } catch (error) {
        if (isNotFound(error)) return null
        throw error
      }
    },

    /**
     * Pulls `ref` and returns the image's ID. Progress goes to `onLine` once per layer step, not
     * once per byte. `signal` aborts the pull.
     */
    async pullImage(
      ref: string,
      onLine: (line: string) => void,
      signal: AbortSignal,
    ): Promise<string> {
      const stream = (await docker.pull(ref, { abortSignal: signal })) as NodeJS.ReadableStream
      const seen = new Map<string, string>()
      await new Promise<void>((resolve, reject) => {
        const abort = () => reject(signal.reason ?? new Error('aborted'))
        signal.addEventListener('abort', abort, { once: true })
        docker.modem.followProgress(
          stream,
          (error) => {
            signal.removeEventListener('abort', abort)
            if (error) reject(error)
            else resolve()
          },
          (event: { id?: string; status?: string; error?: string }) => {
            if (event.error) return onLine(event.error)
            if (!event.status) return
            // "Downloading" and "Extracting" repeat with byte counts: report each step once.
            if (event.id && seen.get(event.id) === event.status) return
            if (event.id) seen.set(event.id, event.status)
            onLine(event.id ? `${event.id}: ${event.status}` : event.status)
          },
        )
      })
      const image = await docker.getImage(ref).inspect()
      return image.Id
    },

    /** Adds `target` (repository:tag) as another name of an image. */
    async tagImage(source: string, target: string): Promise<void> {
      const colon = target.lastIndexOf(':')
      await docker
        .getImage(source)
        .tag({ repo: target.slice(0, colon), tag: target.slice(colon + 1) })
    },

    /** Removes one name of an image, leaving the image while other names use it. */
    async untagImage(ref: string): Promise<void> {
      try {
        await docker.getImage(ref).remove({ noprune: true })
      } catch (error) {
        if (!isNotFound(error)) throw error
      }
    },

    /**
     * Makes sure an app's data volume exists. A volume left by a deleted app of the same name is
     * reused only by the same account; anyone else's is refused (`false`), so no one inherits
     * another account's data by choosing its old name. `device` (D56) makes a new volume a view of
     * a folder on a drive that must already exist; an existing volume is left as it is, and
     * `inspectDataVolume` tells the caller where it lives.
     */
    async ensureDataVolume(
      name: string,
      app: string,
      ownerId: string,
      device?: string,
    ): Promise<boolean> {
      const existing = await inspectDataVolume(name)
      if (existing) return existing.ownerId === ownerId
      await docker.createVolume({
        Name: name,
        ...(device ? { Driver: 'local', DriverOpts: { type: 'none', o: 'bind', device } } : {}),
        Labels: {
          [LABELS.managed]: 'true',
          [LABELS.kind]: 'data',
          [LABELS.app]: app,
          [LABELS.owner]: ownerId,
        },
      })
      return true
    },

    inspectDataVolume,

    async listDataVolumes(): Promise<DataVolume[]> {
      const { Volumes } = await docker.listVolumes({
        filters: { label: [`${LABELS.managed}=true`, `${LABELS.kind}=data`] },
      })
      return (Volumes ?? []).map((v) => ({
        name: v.Name,
        app: v.Labels?.[LABELS.app] ?? null,
        ownerId: v.Labels?.[LABELS.owner] ?? null,
        device:
          (v as { Options?: Record<string, string> | null }).Options?.o === 'bind'
            ? ((v as { Options: Record<string, string> }).Options.device ?? null)
            : null,
      }))
    },

    async removeVolume(name: string): Promise<void> {
      try {
        await docker.getVolume(name).remove()
      } catch (error) {
        if (!isNotFound(error)) throw error
      }
    },

    /**
     * The size of each data volume, from Docker's disk usage report. That report walks every
     * volume, so callers cache it (see modules/storage).
     */
    async dataVolumeSizes(): Promise<Map<string, number>> {
      const usage = (await docker.df()) as {
        Volumes?: { Name: string; Labels?: Record<string, string>; UsageData?: { Size: number } }[]
      }
      const sizes = new Map<string, number>()
      for (const v of usage.Volumes ?? []) {
        if (v.Labels?.[LABELS.kind] !== 'data') continue
        if (v.UsageData && v.UsageData.Size >= 0) sizes.set(v.Name, v.UsageData.Size)
      }
      return sizes
    },

    /**
     * Runs a short command in a throwaway container with no network, no capabilities, and a
     * read-only root, and returns its exit code and output. Used to look at the computer's
     * folders without giving core itself access to them.
     */
    async runProbe(spec: {
      image: string
      cmd: string[]
      binds: string[]
      /** Capabilities beyond reading; reading other users' folders by default. */
      capAdd?: string[]
      /**
       * Refuse a folder that is not there instead of letting Docker make it (a bind in `binds`
       * creates a missing source, as root, on whatever disk holds its parent). For drives (D56): a
       * drive that is unplugged must fail, not leave an empty folder on the main disk.
       */
      strict?: boolean
    }): Promise<{ exitCode: number; output: string }> {
      const container = await docker.createContainer({
        Image: spec.image,
        Entrypoint: [],
        Cmd: spec.cmd,
        User: '0:0',
        Labels: { [LABELS.managed]: 'true', [LABELS.kind]: 'probe' },
        HostConfig: {
          ...(spec.strict
            ? {
                // `source:target[:ro]`; a source starting with / is a folder, else a volume.
                Mounts: spec.binds.map((bind) => {
                  const [source = '', target = '', mode] = bind.split(':')
                  return {
                    Type: source.startsWith('/') ? ('bind' as const) : ('volume' as const),
                    Source: source,
                    Target: target,
                    ReadOnly: mode === 'ro',
                  }
                }),
              }
            : { Binds: spec.binds }),
          NetworkMode: 'none',
          // Only reading: DAC_READ_SEARCH lets it look into folders other users locked (a home
          // folder is usually 750), on a mount that is read-only anyway.
          CapDrop: ['ALL'],
          CapAdd: spec.capAdd ?? ['DAC_READ_SEARCH'],
          SecurityOpt: ['no-new-privileges'],
          ReadonlyRootfs: true,
          Memory: 64 * 1024 * 1024,
          PidsLimit: 64,
        },
      })
      try {
        await container.start()
        const { StatusCode } = (await container.wait()) as { StatusCode: number }
        const output = await container.logs({ stdout: true, stderr: true, follow: false })
        return { exitCode: StatusCode, output: demuxLogs(output).trim() }
      } finally {
        await container.remove({ force: true }).catch(() => {})
      }
    },

    /** The main process of each running container, as the computer numbers it (D101). */
    async containerPids(ids: string[]): Promise<Map<string, number>> {
      const found = await Promise.all(
        ids.map(async (id) => [id, (await inspectContainer(id))?.State.Pid ?? 0] as const),
      )
      return new Map(found.filter(([, pid]) => pid > 0))
    },

    /** The image a running container was created from (core's own, for probes). */
    async containerImage(idOrName: string): Promise<string | null> {
      const info = await inspectContainer(idOrName)
      if (!info) return null
      // Docker Desktop's image store can report an ID it cannot look up again; the name works.
      const usable = await docker
        .getImage(info.Image)
        .inspect()
        .then(() => true)
        .catch(() => false)
      return usable ? info.Image : (info.Config?.Image ?? null)
    },

    /** Total size of Hangar's app images (`hangar/*`). */
    async imageDiskUsage(): Promise<number> {
      const images = await docker.listImages({ filters: { reference: ['hangar/*'] } })
      return images.reduce((sum, image) => sum + image.Size, 0)
    },

    /**
     * Running containers with a port published on every address of the computer (0.0.0.0 or ::),
     * for Radar's posture sweep (D82). Hangar publishes app ports on one address only (D51), so
     * these are usually containers someone started by hand.
     */
    async publishedPorts(): Promise<PublishedPort[]> {
      const containers = await docker.listContainers()
      const found: PublishedPort[] = []
      for (const c of containers) {
        for (const port of c.Ports ?? []) {
          if (!port.PublicPort || (port.IP !== '0.0.0.0' && port.IP !== '::')) continue
          found.push({
            container: (c.Names[0] ?? '').replace(/^\//, ''),
            image: c.Image,
            port: port.PublicPort,
            protocol: port.Type === 'udp' ? 'udp' : 'tcp',
            projectId: c.Labels?.[LABELS.project] ?? null,
          })
        }
      }
      const seen = new Set<string>()
      return found.filter((p) => {
        const key = `${p.container}:${p.port}/${p.protocol}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    },
  }
  return api

  /** Containers Hangar did not start: read-only, for the System page. */
  async function listOthers() {
    const containers = await docker.listContainers({ all: true })
    return (
      containers
        // Hangar's own containers (its compose project) are Hangar, not "other".
        .filter(
          (c) =>
            c.Labels?.[LABELS.managed] !== 'true' &&
            !['hangar', 'hangar-dev'].includes(c.Labels?.['com.docker.compose.project'] ?? ''),
        )
        .map((c) => ({
          id: c.Id,
          name: (c.Names[0] ?? '').replace(/^\//, ''),
          image: c.Image,
          running: c.State === 'running',
          status: c.Status,
        }))
    )
  }

  async function listManaged(
    kind: 'app' | 'service' | 'tunnel' | 'run' | 'module',
    projectId?: string,
    module?: string,
  ): Promise<ManagedContainer[]> {
    const label = [`${LABELS.managed}=true`, `${LABELS.kind}=${kind}`]
    if (projectId) label.push(`${LABELS.project}=${projectId}`)
    if (module) label.push(`${LABELS.module}=${module}`)
    const containers = await docker.listContainers({ all: true, filters: { label } })
    return containers.map((c) => ({
      id: c.Id,
      name: (c.Names[0] ?? '').replace(/^\//, ''),
      projectId: c.Labels[LABELS.project] ?? null,
      deploymentId: c.Labels[LABELS.deployment] ?? null,
      running: c.State === 'running',
      labels: c.Labels,
    }))
  }
}

export type Docker = ReturnType<typeof createDocker>

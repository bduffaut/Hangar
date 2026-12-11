import {
  type CatalogService,
  type ComposeNote,
  type ComposePlan,
  ENV_KEY_PATTERN,
  PROJECT_NAME_MAX_LENGTH,
  type PortProtocol,
} from '@hangar/shared'
import { parse } from 'yaml'

// Compose import (D67): a docker-compose.yml read into what Hangar would create, before anything
// is created. One service becomes the app (routed, with its env and storage); the others become
// its stack's services (D44), reachable by name on the app's private network. Anything outside
// what Hangar allows is refused with the reason, never quietly run: privileged containers, the
// Docker socket, folders of the computer (they must become libraries), devices, extra powers.

export const MAX_COMPOSE_SERVICES = 10
const DEFAULT_SERVICE_MEMORY_MB = 512

export interface ComposeImport {
  plan: ComposePlan
  /** What to create: the app's own parts, and its other services. */
  app: {
    image: string
    port: number | null
    memoryLimitMb: number | null
    env: Record<string, string>
    volumes: { name: string; mountPath: string }[]
    ports: { port: number; protocol: PortProtocol }[]
  }
  services: CatalogService[]
  /** Values of the services' env vars, kept as the app's (encrypted) env vars (see serviceEnv). */
  serviceSecrets: Record<string, string>
}

type Raw = Record<string, unknown>
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const slug = (text: string, max = 32) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '') || 'app'

/** Reads "512m", "1g", "1.5G", or a number of bytes, as megabytes. */
export function parseMemory(value: unknown): number | null {
  if (typeof value === 'number') return Math.max(1, Math.round(value / 1024 ** 2))
  if (typeof value !== 'string') return null
  const match = /^(\d+(?:\.\d+)?)\s*([kmgt]?)i?b?$/i.exec(value.trim())
  if (!match) return null
  const units: Record<string, number> = {
    '': 1 / 1024 ** 2,
    k: 1 / 1024,
    m: 1,
    g: 1024,
    t: 1024 ** 2,
  }
  return Math.max(1, Math.round(Number(match[1]) * units[match[2]!.toLowerCase()]!))
}

/** Fills `${X:-default}` with its default; a variable with no default comes back in `missing`. */
export function interpolate(value: string, missing: Set<string>): string {
  return value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?-([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)|\$\$/g,
    (all, braced: string | undefined, fallback: string | undefined, bare: string | undefined) => {
      if (all === '$$') return '$'
      if (fallback !== undefined) return fallback
      missing.add((braced ?? bare)!)
      return ''
    },
  )
}

function envOf(raw: unknown): Record<string, string> {
  if (Array.isArray(raw)) {
    return Object.fromEntries(
      raw.map(String).map((line) => {
        const at = line.indexOf('=')
        return at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 1)]
      }),
    )
  }
  if (isObject(raw)) {
    return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v == null ? '' : String(v)]))
  }
  return {}
}

interface Mount {
  source: string | null
  target: string
  bind: boolean
}
function mountsOf(raw: unknown): Mount[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry): Mount[] => {
    if (typeof entry === 'string') {
      const [source, target] = entry.split(':')
      if (!target) return [{ source: null, target: source!, bind: false }]
      return [{ source: source!, target, bind: /^[./~]/.test(source!) }]
    }
    if (isObject(entry) && typeof entry.target === 'string') {
      const source = typeof entry.source === 'string' ? entry.source : null
      return [{ source, target: entry.target, bind: entry.type === 'bind' }]
    }
    return []
  })
}

interface PortMapping {
  host: number | null
  container: number
  protocol: PortProtocol
}
function portsOf(raw: unknown): PortMapping[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry): PortMapping[] => {
    if (typeof entry === 'number') return [{ host: null, container: entry, protocol: 'tcp' }]
    if (isObject(entry) && typeof entry.target === 'number') {
      const host = Number(entry.published)
      return [
        {
          host: Number.isInteger(host) ? host : null,
          container: entry.target,
          protocol: entry.protocol === 'udp' ? 'udp' : 'tcp',
        },
      ]
    }
    if (typeof entry !== 'string') return []
    const [spec, proto] = entry.split('/')
    const parts = spec!.split(':')
    const container = Number(parts.at(-1))
    const host = parts.length > 1 ? Number(parts.at(-2)) : null
    if (!Number.isInteger(container)) return []
    return [
      {
        host: host !== null && Number.isInteger(host) ? host : null,
        container,
        protocol: proto === 'udp' ? 'udp' : 'tcp',
      },
    ]
  })
}

function dependsOn(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String)
  if (isObject(raw)) return Object.keys(raw)
  return []
}

function healthCommand(raw: unknown): string | undefined {
  if (!isObject(raw)) return undefined
  const test = raw.test
  if (typeof test === 'string') return test
  if (Array.isArray(test) && test[0] === 'CMD-SHELL' && typeof test[1] === 'string') return test[1]
  if (Array.isArray(test) && test[0] === 'CMD') return test.slice(1).map(String).join(' ')
  return undefined
}

/** Starts dependencies first; a cycle keeps the file's order for what is left. */
function startOrder(names: string[], deps: Map<string, string[]>): string[] {
  const done: string[] = []
  const visiting = new Set<string>()
  const visit = (name: string) => {
    if (done.includes(name) || visiting.has(name) || !names.includes(name)) return
    visiting.add(name)
    for (const dep of deps.get(name) ?? []) visit(dep)
    visiting.delete(name)
    done.push(name)
  }
  names.forEach(visit)
  return done
}

/** Reads a compose file into a plan, and what to create when the plan has no refusals. */
export function planCompose(
  text: string,
  options: { name?: string; appService?: string } = {},
): ComposeImport {
  const notes: ComposeNote[] = []
  const note = (service: string | null, severity: ComposeNote['severity'], message: string) =>
    notes.push({ service, severity, message })
  const empty = (message: string): ComposeImport => ({
    plan: {
      name: options.name ?? 'app',
      appService: null,
      services: [],
      notes: [{ service: null, severity: 'refused', message }],
      canImport: false,
    },
    app: { image: '', port: null, memoryLimitMb: null, env: {}, volumes: [], ports: [] },
    services: [],
    serviceSecrets: {},
  })

  let doc: unknown
  try {
    doc = parse(text, { maxAliasCount: 50 })
  } catch (error) {
    return empty(`This is not valid YAML: ${(error as Error).message.split('\n')[0]}`)
  }
  if (!isObject(doc) || !isObject(doc.services) || Object.keys(doc.services).length === 0) {
    return empty('No services found. A compose file lists its containers under "services:".')
  }
  const raw = doc.services
  const names = Object.keys(raw)
  if (names.length > MAX_COMPOSE_SERVICES) {
    return empty(`Hangar imports at most ${MAX_COMPOSE_SERVICES} services from one file.`)
  }

  // The app: the one asked for, else the first service that publishes a port, else the first.
  const appName =
    (options.appService && names.includes(options.appService) && options.appService) ||
    names.find((n) => isObject(raw[n]) && portsOf((raw[n] as Raw).ports).length > 0) ||
    names[0]!
  const name = slug(options.name ?? appName, PROJECT_NAME_MAX_LENGTH)

  const deps = new Map(names.map((n) => [n, dependsOn(isObject(raw[n]) ? raw[n].depends_on : [])]))
  const order = startOrder(names, deps)
  const usedVolumeNames = new Set<string>()
  const result: ComposeImport = {
    plan: { name, appService: appName, services: [], notes, canImport: false },
    app: { image: '', port: null, memoryLimitMb: null, env: {}, volumes: [], ports: [] },
    services: [],
    serviceSecrets: {},
  }

  for (const serviceName of order) {
    const spec = raw[serviceName]
    const isApp = serviceName === appName
    if (!isObject(spec)) {
      note(serviceName, 'refused', 'This service has no settings.')
      continue
    }
    const internalName = slug(serviceName)
    // What Hangar does not run: each is refused with why, so the file can be changed.
    if (typeof spec.image !== 'string' || !spec.image.trim()) {
      note(
        serviceName,
        'refused',
        spec.build
          ? 'It is built from source here. Hangar runs published images: publish it from a repository as a project instead, or push the image to a registry.'
          : 'It names no image.',
      )
      continue
    }
    if (spec.privileged === true) {
      note(serviceName, 'refused', 'It asks to run privileged, which gives it the whole computer.')
    }
    if (spec.network_mode === 'host') {
      note(
        serviceName,
        'refused',
        'It asks for the computer’s own network. Hangar gives that only to catalog apps that need it, like Home Assistant.',
      )
    }
    if (spec.pid === 'host' || spec.ipc === 'host') {
      note(serviceName, 'refused', 'It asks to share the computer’s processes.')
    }
    if (spec.devices) {
      note(
        serviceName,
        'refused',
        'It asks for devices of the computer. Catalog apps that need a USB stick or the graphics chip ask for them on install.',
      )
    }
    if (spec.cap_add || spec.security_opt) {
      note(
        serviceName,
        'refused',
        'It asks for powers beyond a normal container (cap_add, security_opt).',
      )
    }

    const volumes: { name: string; mountPath: string }[] = []
    for (const mount of mountsOf(spec.volumes)) {
      if (mount.source === '/var/run/docker.sock' || mount.source === '/run/docker.sock') {
        note(
          serviceName,
          'refused',
          'It mounts the Docker socket, which controls every container on the computer.',
        )
      } else if (mount.bind) {
        note(
          serviceName,
          'refused',
          `It mounts a folder of the computer (${mount.source}). Add that folder under Settings → Storage as a library, import without this line, then give the app the library in its Storage.`,
        )
      } else {
        let volume = slug(mount.source ?? mount.target.split('/').filter(Boolean).at(-1) ?? 'data')
        if (usedVolumeNames.has(volume)) volume = slug(`${internalName}-${volume}`)
        usedVolumeNames.add(volume)
        volumes.push({ name: volume, mountPath: mount.target })
      }
    }

    const missing = new Set<string>()
    const env = Object.fromEntries(
      Object.entries(envOf(spec.environment)).map(([key, value]) => [
        key,
        interpolate(value, missing),
      ]),
    )
    const image = interpolate(spec.image.trim(), missing)
    for (const key of Object.keys(env)) {
      if (!ENV_KEY_PATTERN.test(key)) {
        note(
          serviceName,
          'changed',
          `${key} is not a name Hangar can keep as a variable, so it is left out.`,
        )
        delete env[key]
      }
    }
    for (const variable of missing) {
      note(
        serviceName,
        'changed',
        `\${${variable}} has no value in the file. Set it under the app’s Environment after importing, then update the app.`,
      )
    }
    if (spec.env_file) {
      note(
        serviceName,
        'changed',
        'Its env_file is not read. Add those variables under the app’s Environment.',
      )
    }
    if (spec.command || spec.entrypoint) {
      note(serviceName, 'changed', 'Its command is not used: Hangar runs the image’s own command.')
    }
    const memory =
      parseMemory(spec.mem_limit) ??
      parseMemory(
        isObject(spec.deploy) &&
          isObject(spec.deploy.resources) &&
          isObject(spec.deploy.resources.limits)
          ? spec.deploy.resources.limits.memory
          : undefined,
      )
    const ports = portsOf(spec.ports)

    if (isApp) {
      const web = ports[0] ?? null
      result.app = {
        image,
        port: web?.container ?? null,
        memoryLimitMb: memory,
        env,
        volumes,
        ports: [],
      }
      for (const extra of ports.slice(1)) {
        if (extra.host !== null && extra.host !== extra.container) {
          note(
            serviceName,
            'changed',
            `Port ${extra.host}:${extra.container} is published as ${extra.container}: Hangar publishes ports at the same number, on its Tailscale address only.`,
          )
        }
        result.app.ports.push({ port: extra.container, protocol: extra.protocol })
      }
      if (web)
        note(serviceName, 'info', `Its web page (port ${web.container}) becomes the app’s address.`)
      if (!web)
        note(
          serviceName,
          'info',
          'It publishes no port; Hangar will use the port its image declares.',
        )
      result.plan.services.push({
        name: serviceName,
        image,
        role: 'app',
        volumes,
        envKeys: Object.keys(env),
        memoryLimitMb: memory,
      })
      continue
    }

    if (ports.length) {
      note(
        serviceName,
        'info',
        `Its ports are not published. The app reaches it at ${internalName}:${ports[0]!.container}.`,
      )
    }
    // Service values are kept as the app's encrypted variables, and the service reads them back.
    const serviceEnv: Record<string, string> = {}
    for (const [key, value] of Object.entries(env)) {
      const stored = `${internalName.replace(/-/g, '_').toUpperCase()}_${key}`
      result.serviceSecrets[stored] = value
      serviceEnv[key] = `\${${stored}}`
    }
    result.services.push({
      name: internalName,
      image,
      memoryLimitMb: memory ?? DEFAULT_SERVICE_MEMORY_MB,
      env: serviceEnv,
      volumes: volumes.map((v) => ({ ...v, purpose: `Kept by ${serviceName}`, backup: true })),
      ...(healthCommand(spec.healthcheck)
        ? { healthCommand: healthCommand(spec.healthcheck) }
        : {}),
    })
    result.plan.services.push({
      name: serviceName,
      image,
      role: 'service',
      volumes,
      envKeys: Object.keys(env),
      memoryLimitMb: memory ?? DEFAULT_SERVICE_MEMORY_MB,
    })
  }

  if (internalNamesCollide(result.services)) {
    note(null, 'refused', 'Two services have names that read the same once simplified. Rename one.')
  }
  result.plan.canImport = !notes.some((n) => n.severity === 'refused') && result.app.image !== ''
  return result
}

const internalNamesCollide = (services: CatalogService[]) =>
  new Set(services.map((s) => s.name)).size !== services.length

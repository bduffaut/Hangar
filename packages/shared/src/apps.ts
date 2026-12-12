// Apps that run a published image (D42): the rules for image names, storage, and libraries, shared
// by the server (which enforces them) and the dashboard (which explains them as you type).
import { BUILT_IN_CATALOG } from './catalog.generated.ts'

/** How an app is made: built from a GitHub repository, or a published image pulled as is. */
export const APP_KINDS = ['source', 'image'] as const
export type AppKind = (typeof APP_KINDS)[number]

/**
 * Rolling: start the new version, switch, then stop the old (no downtime). Recreate: stop the old
 * first, so two copies never write to the same storage. Apps with storage default to recreate.
 */
export const DEPLOY_STRATEGIES = ['rolling', 'recreate'] as const
export type DeployStrategy = (typeof DEPLOY_STRATEGIES)[number]

// Ports that are not web pages (D51): a game server, DNS, MQTT. Published on the computer's
// Tailscale address only, never on every network it is on.

export const PORT_PROTOCOLS = ['tcp', 'udp'] as const
export type PortProtocol = (typeof PORT_PROTOCOLS)[number]

export const MAX_APP_PORTS = 8

/**
 * Ports an app can never take on the computer: SSH, and Hangar's own web entrypoint and HTTPS.
 * 8401–8499 are kept for apps' private HTTPS (D57): the first twenty are used, the rest are spare.
 */
export const RESERVED_HOST_PORTS = [22, 80, 443] as const
export const PRIVATE_HTTPS_PORTS = { from: 8401, to: 8499 } as const

/**
 * The ports an app's private HTTPS can use (D57): `https://<machine>.<tailnet>.ts.net:<port>`.
 * Each has an entrypoint of its own in the proxy's static config and a published loopback port, so
 * they are declared in advance; one app takes one.
 */
export const HTTPS_PORT_SLOTS = { from: 8401, to: 8420 } as const
export const MAX_HTTPS_APPS = HTTPS_PORT_SLOTS.to - HTTPS_PORT_SLOTS.from + 1

/** The entrypoint of the proxy that serves one HTTPS port (D57). */
export const httpsEntrypoint = (port: number) => `https${port}`

/** An app's private HTTPS address, on this machine's Tailscale name. */
export const privateHttpsUrl = (tailscaleHostname: string, port: number) =>
  `https://${tailscaleHostname}:${port}`

export type HostPortProblem = 'invalid' | 'reserved'

export function checkHostPort(port: number): HostPortProblem | null {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return 'invalid'
  if ((RESERVED_HOST_PORTS as readonly number[]).includes(port)) return 'reserved'
  if (port >= PRIVATE_HTTPS_PORTS.from && port <= PRIVATE_HTTPS_PORTS.to) return 'reserved'
  return null
}

export const hostPortProblemCopy: Record<HostPortProblem, string> = {
  invalid: 'A port is a whole number from 1 to 65535.',
  reserved: `Ports 22, 80, 443, and ${PRIVATE_HTTPS_PORTS.from}–${PRIVATE_HTTPS_PORTS.to} belong to the computer and Hangar itself.`,
}

/** How a port is written for people: `25565`, or `19132 (UDP)`. */
export function portLabel(port: { hostPort: number; protocol: PortProtocol }): string {
  return port.protocol === 'udp' ? `${port.hostPort} (UDP)` : String(port.hostPort)
}

/** A template file's path inside its kept folder: plain names, no `..`, no leading `/` (D53). */
export function isTemplateFilePath(path: string): boolean {
  return (
    /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(path) &&
    !path.split('/').some((part) => part === '.' || part === '..')
  )
}

// USB devices (D55): a Zigbee or Z-Wave stick, by its stable name under /dev/serial/by-id, which
// stays the same when the stick moves to another socket (ttyUSB0 does not).

export const SERIAL_DEVICE_DIR = '/dev/serial/by-id'

export function isSerialDevicePath(path: string): boolean {
  return /^\/dev\/serial\/by-id\/[A-Za-z0-9._:+-]+$/.test(path) && !path.endsWith('/..')
}

/** `usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_1234-if00-port0` → `ITead Sonoff Zigbee 3.0 USB Dongle Plus`. */
export function serialDeviceName(path: string): string {
  const base = path.split('/').pop() ?? path
  return base
    .replace(/^usb-/, '')
    .replace(/-if\d+(-port\d+)?$/, '')
    .replace(/_[0-9a-fA-F]{8,}$/, '')
    .replaceAll('_', ' ')
}

// Kept folders on another drive (D56). An admin marks a library as a place for storage; Hangar then
// makes `<library>/<app>/<folder>` inside it and gives the app that folder as its kept folder.

/** A file Hangar leaves in every folder it makes on a drive: it only ever deletes folders with it. */
export const DRIVE_MARKER = '.hangar-storage'

/** Where a kept folder lives on a drive: names are checked (app and folder names are slugs). */
export function driveFolder(libraryPath: string, app: string, folder: string): string {
  return `${libraryPath}/${app}/${folder}`
}

/** Whether two folders are the same or one holds the other: libraries may not overlap a drive. */
export function foldersOverlap(a: string, b: string): boolean {
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

export const MAX_APP_VOLUMES = 8
/** Env vars an installer may add to a catalog app while installing it (D60). */
export const MAX_INSTALL_ENV = 50
export const MAX_APP_LIBRARIES = 8
export const MAX_LIBRARIES = 32

// Image references

/**
 * `[registry[:port]/]path[:tag][@sha256:digest]`, as Docker accepts them, lowercase. A missing tag
 * means `latest`, which Hangar allows but shows as unpinned.
 */
const COMPONENT = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*'
const REGISTRY =
  '(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::\\d{1,5})?/)'
const IMAGE_PATTERN = new RegExp(
  `^${REGISTRY}?${COMPONENT}(?:/${COMPONENT})*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$`,
)

export function isValidImageRef(ref: string): boolean {
  return ref.length <= 255 && IMAGE_PATTERN.test(ref)
}

/** The tag of an image reference, or null when it has none (Docker then uses `latest`). */
export function imageTag(ref: string): string | null {
  const name = ref.split('@')[0]!
  const lastSlash = name.lastIndexOf('/')
  const colon = name.indexOf(':', lastSlash + 1)
  return colon === -1 ? null : name.slice(colon + 1)
}

/** The repository part of a reference, without version or digest: `ghcr.io/owner/app`. */
export function imageRepository(ref: string): string {
  const name = ref.split('@')[0]!
  const lastSlash = name.lastIndexOf('/')
  const colon = name.indexOf(':', lastSlash + 1)
  return colon === -1 ? name : name.slice(0, colon)
}

/** Whether a reference names a fixed version: a digest, or a tag other than latest. */
export function isPinnedImage(ref: string): boolean {
  if (ref.includes('@sha256:')) return true
  const tag = imageTag(ref)
  return tag !== null && tag !== 'latest'
}

/**
 * The newest release among `tags` in the same style as `current` (D47): the same `v` prefix and
 * the same number of parts, so `v3.4.2` only moves to tags like `v3.5.0` and `12.4` to `12.5`.
 * Anything else (`latest`, `nightly`, `3.5.0-rc1`, dates) is never offered. Null when `current`
 * is not a plain version or nothing newer exists.
 */
export function newerVersion(current: string, tags: string[]): string | null {
  const shape = /^(v?)(\d+(?:\.\d+){0,2})$/
  const parse = (tag: string) => {
    const match = shape.exec(tag)
    return match ? { prefix: match[1]!, parts: match[2]!.split('.').map(Number) } : null
  }
  const now = parse(current)
  if (!now) return null
  const compare = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!
    return 0
  }
  let best: { tag: string; parts: number[] } | null = null
  for (const tag of tags) {
    const v = parse(tag)
    if (!v || v.prefix !== now.prefix || v.parts.length !== now.parts.length) continue
    if (compare(v.parts, now.parts) <= 0) continue
    if (!best || compare(v.parts, best.parts) > 0) best = { tag, parts: v.parts }
  }
  return best?.tag ?? null
}

/** A version tag on its own, as Docker accepts it: `v3.4.2`, `35.0.3`, `2024.10.22-7ca5933`. */
export const IMAGE_TAG_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/

/**
 * The releases among `tags` in the same style as `current` (see `newerVersion`), newest first, at
 * most `limit`: the versions offered when installing a catalog app. Empty when `current` is not a
 * plain version.
 */
export function releaseVersions(current: string, tags: string[], limit = 12): string[] {
  const shape = /^(v?)(\d+(?:\.\d+){0,2})$/
  const now = shape.exec(current)
  if (!now) return []
  const size = now[2]!.split('.').length
  const parts = (tag: string) => shape.exec(tag)![2]!.split('.').map(Number)
  const releases = [...new Set(tags)].filter((tag) => {
    const v = shape.exec(tag)
    return v && v[1] === now[1] && v[2]!.split('.').length === size
  })
  return releases
    .sort((a, b) => {
      const pa = parts(a)
      const pb = parts(b)
      for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) return pb[i]! - pa[i]!
      return 0
    })
    .slice(0, limit)
}

// Storage

/** A volume's short name, unique within its app: `config`, `data`. */
export const VOLUME_NAME_PATTERN = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/

const SAFE_PATH = /^\/[A-Za-z0-9._@+\- /]*$/

/** Where storage is mounted inside an app's container. */
export type MountPathProblem = 'invalid' | 'reserved'

export function checkMountPath(target: string): MountPathProblem | null {
  if (target === '/') return 'reserved'
  if (!SAFE_PATH.test(target) || target.length > 200) return 'invalid'
  const parts = target.split('/').slice(1)
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return 'invalid'
  if (['proc', 'sys', 'dev'].includes(parts[0]!) || target === '/') return 'reserved'
  return null
}

// Libraries: folders on the computer an admin shares with apps

/**
 * Folders that hold the system, other people's data, or Hangar itself. A library may not be one of
 * these, sit inside one, or contain one.
 */
const SYSTEM_FOLDERS = [
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/lib',
  '/lib32',
  '/lib64',
  '/libx32',
  '/lost+found',
  '/opt/hangar',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/snap',
  '/sys',
  '/tmp',
  '/usr',
  '/var/lib',
  '/var/log',
  '/var/run',
  '/var/cache',
  '/var/spool',
  '/var/tmp',
  '/var/mail',
  '/var/backups',
]

export type LibraryPathProblem = 'invalid' | 'hidden' | 'system' | 'too_broad'

/**
 * Checks a folder before it can become a library. It must be an absolute, plain path. It may not
 * be hidden or a system folder. A home folder itself is refused because it holds keys and
 * settings; a folder inside it (`/home/you/Videos`) is fine. The server also checks the real
 * folder on the computer: that it exists and that no part of the path is a link.
 */
export function checkLibraryPath(input: string): LibraryPathProblem | null {
  const folder = input.trim()
  if (folder === '/') return 'too_broad'
  if (!SAFE_PATH.test(folder) || folder.length > 400 || folder !== folder.trim()) return 'invalid'
  const parts = folder.split('/').slice(1)
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return 'invalid'
  if (parts.some((p) => p.startsWith('.'))) return 'hidden'
  if (folder === '/' || folder === '/home' || folder === '/var' || folder === '/opt') {
    return 'too_broad'
  }
  if (parts[0] === 'home' && parts.length < 3) return 'too_broad'
  const within = (inner: string, outer: string) => inner === outer || inner.startsWith(`${outer}/`)
  if (SYSTEM_FOLDERS.some((s) => within(folder, s) || within(s, folder))) return 'system'
  return null
}

export const libraryPathProblemCopy: Record<LibraryPathProblem, string> = {
  invalid:
    'Enter the full path of a folder, like /srv/media/movies, using letters, digits, spaces, and . _ - @ +.',
  hidden:
    'Hidden folders (starting with a dot) cannot be shared; they usually hold settings or keys.',
  system:
    'That is a system folder, or contains one. Share a folder that only holds your files, like /srv/media.',
  too_broad:
    'That folder is too broad to share. Pick the folder that holds the files, like /home/you/Videos.',
}

// The catalog (D42, D43): templates the server installs as written; see docs/ROADMAP.md

/**
 * A supporting container of a stack (D44): a database, a cache, a worker. It runs on the app's
 * own private network, reachable from the app at its `name`, and is never routed.
 */
export interface CatalogService {
  /** Also its address inside the stack, e.g. `database` or `redis`. */
  name: string
  /**
   * A pinned image. `{version}` stands for the app's own version (its image tag), for parts that
   * must match the app, like Immich's machine learning.
   */
  image: string
  memoryLimitMb: number
  /** Env vars. `${NAME}` is replaced by the app's env var of that name, such as a secret. */
  env: Record<string, string>
  volumes: { name: string; mountPath: string; purpose: string; backup: boolean }[]
  /** A shell command Docker runs to check it, when the image has no health check of its own. */
  healthCommand?: string
  /** Shared memory, for databases that need more than Docker's 64 MB. */
  shmSizeMb?: number
}

/**
 * Something the installer must answer before install, used nowhere else (D52). `accept`: a box
 * that must be ticked (a licence), which sets `env` to `value`.
 */
export interface CatalogQuestion {
  env: string
  kind: 'accept'
  label: string
  /** A sentence under the box, and a link to read first. */
  hint: string
  link?: string
  value: string
}

/** Modules a catalog app can join the network of (D83). */
export const CATALOG_MODULE_NETWORKS = ['instruments'] as const
export type CatalogModuleNetwork = (typeof CATALOG_MODULE_NETWORKS)[number]

export interface CatalogApp {
  id: string
  name: string
  category:
    | 'media'
    | 'photos'
    | 'files'
    | 'passwords'
    | 'home'
    | 'smart-home'
    | 'monitoring'
    | 'games'
    | 'developer'
  summary: string
  /** A paragraph for the install page: what it does and what you need. */
  description: string
  website: string
  image: string
  /** The app's web port; for an app without a web page (`web: false`), the port its check opens. */
  port: number
  /** The command to run instead of the image's own, for images that need one (`ntfy serve`). */
  command?: string[]
  /** False for apps that are not web pages (a game server): no address in the browser (D51). */
  web?: false
  /** Ports published on the computer's Tailscale address, at the same number (D51). */
  ports?: { port: number; protocol: PortProtocol; purpose: string }[]
  /** Required answers before install (D52). */
  questions?: CatalogQuestion[]
  /**
   * Files written into one of the app's kept folders before it starts, only when missing, so the
   * owner's own edits are never overwritten (D53): a config file the app cannot start well without.
   */
  files?: { volume: string; path: string; content: string }[]
  /**
   * Modules whose private network the app also joins while the module is on, so it can read what
   * the module keeps (D83): Grafana reading Instruments' Prometheus. Only for apps an admin owns,
   * because a module's data covers the whole computer.
   */
  moduleNetworks?: CatalogModuleNetwork[]
  memoryLimitMb: number
  /** A longer download time limit than the default, for large apps (minutes). */
  buildTimeoutMinutes?: number
  /**
   * `bulk`: what the app keeps here can grow large (photos, documents), so an admin may put it on
   * another drive at install (D56). Small settings and databases stay on the main disk.
   */
  volumes: { name: string; mountPath: string; purpose: string; backup: boolean; bulk?: true }[]
  /** A library to ask for at install: the folder of files the app serves. */
  library?: { label: string; mountPath: string; hint: string; writable: boolean }
  /**
   * The app only works on an `https://` page (D57): a password manager's web vault, a browser
   * that records. Installing needs private HTTPS on this computer's Tailscale name, which Hangar
   * turns on for it. `env` names the variable Hangar sets to the app's HTTPS address at start.
   */
  privateHttps?: { why: string; env?: string }
  /** Offer the graphics chip when the computer has one. */
  gpu?: { hint: string }
  /**
   * A USB stick the app needs (D55), picked by an admin at install and passed in at `mountPath`.
   */
  device?: { label: string; hint: string; mountPath: string }
  /**
   * Offer the computer's own network (admins), for apps that find devices by listening on the home
   * network (D54). The app then answers on every network the computer is on, at its port.
   */
  hostNetwork?: { hint: string }
  env: Record<string, string>
  /** Env vars generated at install, a long random value each, kept encrypted like any env var. */
  secrets?: string[]
  /** Supporting containers, started in this order before the app (D44). */
  services?: CatalogService[]
  /**
   * An env var Hangar fills with the app's public addresses (`https://name, ...`) when it starts,
   * for apps that refuse requests from addresses they were not told about (D48). A value the owner
   * set is kept and the addresses are added to it.
   */
  addressEnv?: string
  /**
   * The app counts visits to every public site on this computer (D59): Umami. Hangar signs in to
   * it with the `UMAMI_PASSWORD` secret, adds each public app as a website, and puts its script on
   * their pages. One per computer.
   */
  visitorTracker?: true
  /**
   * Whoever opens it first becomes its admin (or it starts with a well-known password). Such an
   * app gets no public address at install: its owner finishes the setup first, then adds one.
   */
  firstVisitorIsAdmin: boolean
  /** What to do once it is live: shown on the app's page until dismissed. */
  firstSteps: string[]
  /**
   * `standard`: any account may install it. `elevated`: needs an admin, because it reads a library
   * or uses hardware. The server enforces this at install and at every deploy.
   */
  tier: 'standard' | 'elevated'
}

/**
 * Hangar's own catalog, built from catalog/apps/*.yml by `pnpm catalog` (D79). Each manifest is
 * checked by catalogAppSchema in catalog-schema.ts.
 */
export const CATALOG: CatalogApp[] = BUILT_IN_CATALOG

/** The image a service runs for an app at `appImage`: `{version}` becomes the app's tag. */
export function serviceImage(service: CatalogService, appImage: string): string {
  return service.image.replaceAll('{version}', imageTag(appImage) ?? 'latest')
}

/** The env var value for a template's `addressEnv` (D48): the owner's own origins, then each address. */
export function addressEnvValue(own: string | undefined, hostnames: string[]): string {
  const origins = [
    ...(own ?? '').split(',').map((o) => o.trim()),
    ...hostnames.map((h) => `https://${h}`),
  ].filter(Boolean)
  return [...new Set(origins)].join(',')
}

/** Fills each `${NAME}` in `env`'s values from `values`; unknown names become empty. */
export function fillEnv(
  env: Record<string, string>,
  values: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).map(([key, value]) => [
      key,
      value.replace(/\$\{([A-Z0-9_]+)\}/g, (_, name: string) => values[name] ?? ''),
    ]),
  )
}

/** Fills `${NAME}` in a service's env from the app's env vars; unknown names become empty. */
export function serviceEnv(
  service: CatalogService,
  appEnv: Record<string, string>,
): Record<string, string> {
  return fillEnv(service.env, appEnv)
}

/**
 * Apps from the server's own manifests in its config folder's catalog.d (D79), held to the same
 * schema as Hangar's. The server reads them; the dashboard gets them from GET /api/catalog/local.
 * One with the id of a built-in app is never added: Hangar's own copy wins.
 */
let localCatalog: CatalogApp[] = []

export function setLocalCatalog(apps: CatalogApp[]): void {
  const builtIn = new Set(CATALOG.map((app) => app.id))
  localCatalog = apps.filter((app) => !builtIn.has(app.id))
}

/** Every app that can be installed: Hangar's own catalog, then this server's own manifests. */
export function catalogApps(): CatalogApp[] {
  return localCatalog.length ? [...CATALOG, ...localCatalog] : CATALOG
}

export function catalogApp(id: string): CatalogApp | null {
  return CATALOG.find((app) => app.id === id) ?? localCatalog.find((app) => app.id === id) ?? null
}

/**
 * The image a template installs at `version` (D60): the template's own reference, digest and all,
 * for its own version or none; otherwise the same repository at that tag. Never another repository.
 */
export function catalogImage(template: Pick<CatalogApp, 'image'>, version?: string): string {
  if (!version || version === imageTag(template.image)) return template.image
  return `${imageRepository(template.image)}:${version}`
}

/**
 * Env var names an installer may not set at install (D60): the template's generated secrets and
 * question answers, the address Hangar gives it, and `PORT`, which Hangar sets itself.
 */
export function reservedInstallEnv(template: CatalogApp): Set<string> {
  return new Set([
    'PORT',
    ...(template.secrets ?? []),
    ...(template.questions ?? []).map((q) => q.env),
    ...(template.privateHttps?.env ? [template.privateHttps.env] : []),
  ])
}

/**
 * Whether an app may run without an admin (D43): it came from a standard template and still runs
 * that template's own image, at any version. Anything else from a published image needs an admin.
 */
export function isMemberCatalogApp(catalogId: string | null, image: string | null): boolean {
  const template = catalogId ? catalogApp(catalogId) : null
  if (!template || template.tier !== 'standard' || !image) return false
  return isValidImageRef(image) && imageRepository(image) === imageRepository(template.image)
}

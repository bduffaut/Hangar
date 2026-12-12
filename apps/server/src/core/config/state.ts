// One shape for "what an app is" on both sides of the reconciler: read from the database (what
// runs) and resolved from hangar.yml (what should run). planConfig compares two of these, so the
// comparison never has to know how either side stores things.
import {
  type AddonKind,
  DEFAULT_BUILD_TIMEOUT_MINUTES,
  DEFAULT_MEMORY_LIMIT_MB,
  type DeployStrategy,
  type PortProtocol,
  type TriggerMode,
} from '@hangar/shared'
import {
  type AppConfig,
  appKindOf,
  catalogRef,
  durationSeconds,
  type HangarConfig,
  type HttpsMode,
  type RestartPolicy,
} from '@hangar/shared/config'

export interface StorageState {
  name: string
  path: string
  /** A storage drive's name; null for Docker's own storage. */
  drive: string | null
}

export interface LibraryState {
  library: string
  path: string
  writable: boolean
}

export interface AppState {
  owner: string
  /** The team it is shared with (D85), or null. */
  team: string | null
  kind: 'source' | 'image' | 'catalog'
  repo: string | null
  branch: string | null
  root: string
  trigger: TriggerMode | null
  previews: boolean
  /** An image app's image. */
  image: string | null
  catalogId: string | null
  /** A catalog app's version tag, when it is not the template's own. */
  version: string | null
  state: 'running' | 'stopped'
  domains: string[]
  /** Plain values. Never logged, never written to the file without sealing. */
  env: Record<string, string>
  storage: StorageState[]
  libraries: LibraryState[]
  addons: AddonKind[]
  /** Questions accepted for a catalog install. Only read when the app is created. */
  accept: string[]
  privateHttps: boolean
  port: number | null
  memory: number
  cpus: number | null
  buildTimeout: number
  strategy: DeployStrategy
  restart: RestartPolicy
  healthPath: string
  /** Seconds. */
  healthTimeout: number
  /** Copies behind its address (D84). */
  replicas: number
  buildCommand: string | null
  startCommand: string | null
  ports: { port: number; protocol: PortProtocol }[]
  web: boolean
  trackVisitors: boolean
  gpu: boolean
  device: string | null
  hostNetwork: boolean
  compose: boolean
}

export interface ModuleState {
  enabled: boolean
  /** The module's own settings: its section of the file without `enabled`. */
  settings: Record<string, unknown>
}

export interface ServerState {
  domains: string[]
  visitors: boolean
  https: { mode: HttpsMode; staging: boolean }
  modules: Record<string, ModuleState>
}

export interface ConfigState {
  server: ServerState
  apps: Record<string, AppState>
}

/** The defaults an app gets when a setting is left out: Hangar's own, or its template's. */
export interface AppDefaults {
  memory: number
  buildTimeout: number
  port: number | null
  web: boolean
  ports: { port: number; protocol: PortProtocol }[]
}

export const BASE_DEFAULTS: AppDefaults = {
  memory: DEFAULT_MEMORY_LIMIT_MB,
  buildTimeout: DEFAULT_BUILD_TIMEOUT_MINUTES,
  port: null,
  web: true,
  ports: [],
}

export const DEFAULT_HEALTH_PATH = '/'
export const DEFAULT_HEALTH_TIMEOUT_SECONDS = 60
export const DEFAULT_RESTART: RestartPolicy = 'unless-stopped'

export interface ResolveContext {
  /** The account apps belong to when the file names none. */
  defaultOwner: string
  defaultsFor(catalogId: string | null): AppDefaults
}

/**
 * The state an entry of the file asks for. A setting left out takes its default, except the few
 * that Hangar chooses when an app is created (its branch, how it notices commits, its addresses,
 * and for a catalog app its memory): those keep what the app has, so a short file never undoes
 * Hangar's own choices.
 */
export function resolveApp(
  entry: AppConfig,
  env: Record<string, string>,
  current: AppState | undefined,
  context: ResolveContext,
): AppState {
  const kind = appKindOf(entry)
  const ref = catalogRef(entry)
  const defaults = context.defaultsFor(ref?.id ?? null)
  const advanced = entry.advanced ?? {}
  return {
    owner: entry.owner ?? current?.owner ?? context.defaultOwner,
    team: entry.team ?? null,
    kind,
    repo: entry.source?.repo ?? null,
    branch: entry.source ? (entry.source.branch ?? current?.branch ?? null) : null,
    root: entry.source?.root ?? '',
    trigger: entry.source ? (entry.source.trigger ?? current?.trigger ?? null) : null,
    previews: entry.source?.previews ?? false,
    image: entry.image ?? null,
    catalogId: ref?.id ?? null,
    version: ref?.version ?? null,
    state: entry.state ?? 'running',
    domains: entry.domains ?? current?.domains ?? [],
    env,
    storage: (entry.storage ?? []).map((s) => ({
      name: s.name,
      path: s.path,
      drive: s.drive ?? null,
    })),
    libraries: (entry.libraries ?? []).map((l) => ({
      library: l.library,
      path: l.path,
      writable: l.writable ?? false,
    })),
    addons: entry.addons ?? [],
    accept: entry.accept ?? [],
    privateHttps: entry.privateHttps ?? false,
    port: advanced.port ?? defaults.port,
    memory: advanced.memory ?? current?.memory ?? defaults.memory,
    cpus: advanced.cpus ?? null,
    buildTimeout: advanced.buildTimeout ?? defaults.buildTimeout,
    strategy: advanced.strategy ?? 'rolling',
    restart: advanced.restart ?? DEFAULT_RESTART,
    healthPath: advanced.healthCheck?.path ?? DEFAULT_HEALTH_PATH,
    healthTimeout: advanced.healthCheck?.timeout
      ? durationSeconds(advanced.healthCheck.timeout)
      : DEFAULT_HEALTH_TIMEOUT_SECONDS,
    replicas: advanced.replicas ?? 1,
    buildCommand: advanced.build?.command ?? null,
    startCommand: advanced.build?.start ?? null,
    ports: advanced.ports
      ? advanced.ports.map((p) => ({ port: p.port, protocol: p.protocol }))
      : defaults.ports,
    web: advanced.web ?? defaults.web,
    trackVisitors: advanced.trackVisitors ?? true,
    gpu: advanced.gpu ?? false,
    device: advanced.device ?? null,
    // Set when the app was installed; the file can only describe it.
    hostNetwork: advanced.hostNetwork ?? current?.hostNetwork ?? false,
    compose: entry.compose ?? false,
  }
}

/** The server-wide part of the file. */
export function resolveServer(config: HangarConfig): ServerState {
  return {
    domains: config.proxy.domains,
    visitors: config.server.visitors ?? true,
    https: {
      mode: config.proxy.https.mode,
      staging: config.proxy.https.staging ?? false,
    },
    modules: Object.fromEntries(
      Object.entries(config.modules).map(([id, { enabled, ...settings }]) => [
        id,
        { enabled: enabled ?? true, settings },
      ]),
    ),
  }
}

const seconds = (value: number) =>
  value % 86_400 === 0
    ? `${value / 86_400}d`
    : value % 3600 === 0
      ? `${value / 3600}h`
      : value % 60 === 0
        ? `${value / 60}m`
        : `${value}s`

/**
 * The entry the file shows for an app, leaving out every setting at its default so the file stays
 * short. `env` is passed in already sealed.
 */
export function toFileApp(
  app: AppState,
  env: Record<string, string>,
  context: ResolveContext,
): AppConfig {
  const defaults = context.defaultsFor(app.catalogId)
  const entry: AppConfig = {}
  if (app.owner !== context.defaultOwner) entry.owner = app.owner
  if (app.team) entry.team = app.team
  if (app.kind === 'source' && app.repo) {
    entry.source = { repo: app.repo }
    if (app.branch) entry.source.branch = app.branch
    if (app.root) entry.source.root = app.root
    if (app.trigger) entry.source.trigger = app.trigger
    if (app.previews) entry.source.previews = true
  } else if (app.kind === 'catalog' && app.catalogId) {
    entry.catalog = app.version ? { id: app.catalogId, version: app.version } : app.catalogId
  } else if (app.image) {
    entry.image = app.image
  }
  if (app.compose) entry.compose = true
  if (app.state !== 'running') entry.state = app.state
  if (app.domains.length) entry.domains = app.domains
  if (Object.keys(env).length) entry.env = env
  if (app.kind !== 'catalog' && app.storage.length) {
    entry.storage = app.storage.map((s) => ({
      name: s.name,
      path: s.path,
      ...(s.drive ? { drive: s.drive } : {}),
    }))
  }
  if (app.libraries.length) {
    entry.libraries = app.libraries.map((l) => ({
      library: l.library,
      path: l.path,
      ...(l.writable ? { writable: true } : {}),
    }))
  }
  if (app.addons.length) entry.addons = app.addons
  if (app.privateHttps) entry.privateHttps = true
  const advanced: NonNullable<AppConfig['advanced']> = {}
  if (app.port !== defaults.port && app.port !== null) advanced.port = app.port
  if (app.memory !== defaults.memory) advanced.memory = app.memory
  if (app.cpus !== null) advanced.cpus = app.cpus
  if (app.buildTimeout !== defaults.buildTimeout) advanced.buildTimeout = app.buildTimeout
  if (app.strategy !== 'rolling') advanced.strategy = app.strategy
  if (app.restart !== DEFAULT_RESTART) advanced.restart = app.restart
  if (
    app.healthPath !== DEFAULT_HEALTH_PATH ||
    app.healthTimeout !== DEFAULT_HEALTH_TIMEOUT_SECONDS
  ) {
    advanced.healthCheck = {
      ...(app.healthPath !== DEFAULT_HEALTH_PATH ? { path: app.healthPath } : {}),
      ...(app.healthTimeout !== DEFAULT_HEALTH_TIMEOUT_SECONDS
        ? { timeout: seconds(app.healthTimeout) }
        : {}),
    }
  }
  if (app.replicas !== 1) advanced.replicas = app.replicas
  if (app.buildCommand || app.startCommand) {
    advanced.build = {
      ...(app.buildCommand ? { command: app.buildCommand } : {}),
      ...(app.startCommand ? { start: app.startCommand } : {}),
    }
  }
  if (JSON.stringify(app.ports) !== JSON.stringify(defaults.ports)) advanced.ports = app.ports
  if (app.web !== defaults.web) advanced.web = app.web
  if (!app.trackVisitors) advanced.trackVisitors = false
  if (app.gpu) advanced.gpu = true
  if (app.device) advanced.device = app.device
  if (app.hostNetwork) advanced.hostNetwork = true
  if (Object.keys(advanced).length) entry.advanced = advanced
  return entry
}

/** The file's server-wide sections for a state. */
export function toFileServer(
  server: ServerState,
): Pick<HangarConfig, 'server' | 'proxy' | 'modules'> {
  return {
    server: server.visitors ? {} : { visitors: false },
    proxy: {
      https: {
        mode: server.https.mode,
        ...(server.https.staging ? { staging: true } : {}),
      },
      domains: server.domains,
    },
    modules: Object.fromEntries(
      Object.entries(server.modules).map(([id, m]) => [id, { enabled: m.enabled, ...m.settings }]),
    ),
  }
}

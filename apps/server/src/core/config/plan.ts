// The reconciler's thinking half: what would change to make `current` match `desired`. Pure, so
// the CLI can print a plan before anything happens and the tests can pin every rule.
//
// With `base` (the file as Hangar last wrote it), only what someone changed in the file since then
// counts. That is how an edit to the file and a click in the dashboard made a moment apart both
// survive: the click is already in `current`, and the edit is whatever differs from `base`.
import type { AppState, ConfigState, ModuleState, ServerState } from './state.ts'

/** Settings that can only be chosen when an app is created. */
const CREATE_ONLY = [
  'kind',
  'repo',
  'catalogId',
  'owner',
  'hostNetwork',
  'compose',
  'web',
  'ports',
] as const
/** Settings the running app picks up only from a fresh container. */
const NEEDS_DEPLOY: readonly (keyof AppState)[] = [
  'env',
  'image',
  'version',
  'port',
  'memory',
  'cpus',
  'restart',
  'healthPath',
  'healthTimeout',
  'buildCommand',
  'startCommand',
  'storage',
  'libraries',
  'gpu',
  'device',
  'root',
  'branch',
]

/** Fields compared, in the order a plan lists them. `accept` only matters at create. */
export const APP_FIELDS = [
  'state',
  'repo',
  'branch',
  'root',
  'trigger',
  'previews',
  'image',
  'version',
  'domains',
  'env',
  'storage',
  'libraries',
  'addons',
  'privateHttps',
  'port',
  'memory',
  'cpus',
  'buildTimeout',
  'strategy',
  'restart',
  'healthPath',
  'healthTimeout',
  'replicas',
  'buildCommand',
  'startCommand',
  'ports',
  'web',
  'trackVisitors',
  'gpu',
  'device',
  'team',
  ...CREATE_ONLY.filter((f) => !['repo', 'web', 'ports'].includes(f)),
] as const satisfies readonly (keyof AppState)[]

export type AppField = (typeof APP_FIELDS)[number]

export interface EnvChange {
  added: string[]
  changed: string[]
  removed: string[]
}

export type ConfigChange =
  | { kind: 'server'; field: 'domains' | 'visitors' | 'https'; to: ServerState[keyof ServerState] }
  | { kind: 'module'; id: string; to: ModuleState | null; enabledChanged: boolean }
  | { kind: 'create'; app: string; to: AppState }
  | {
      kind: 'update'
      app: string
      fields: AppField[]
      to: AppState
      /** Which variables changed, by name only. */
      env?: EnvChange
      /** Whether the running app needs a new deploy to pick the change up. */
      redeploy: boolean
    }
  | { kind: 'remove'; app: string }

export interface ConfigProblem {
  app?: string
  message: string
}

export interface ConfigPlan {
  changes: ConfigChange[]
  /** Changes the file asks for that Hangar cannot make this way. Nothing is applied for that app. */
  problems: ConfigProblem[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Arrays whose order does not matter compare as sets. */
const UNORDERED: readonly AppField[] = ['domains', 'addons']
const norm = (field: AppField, value: unknown) =>
  UNORDERED.includes(field) && Array.isArray(value) ? [...(value as string[])].sort() : value

function sameField(field: AppField, a: AppState, b: AppState) {
  return same(norm(field, a[field]), norm(field, b[field]))
}

function envChange(from: Record<string, string>, to: Record<string, string>): EnvChange {
  return {
    added: Object.keys(to).filter((k) => !(k in from)),
    changed: Object.keys(to).filter((k) => k in from && from[k] !== to[k]),
    removed: Object.keys(from).filter((k) => !(k in to)),
  }
}

/**
 * With a base, the env the file asks for: the current values, with only the variables someone
 * changed in the file since `base` applied on top.
 */
function mergeEnv(
  current: Record<string, string>,
  desired: Record<string, string>,
  base: Record<string, string>,
): Record<string, string> {
  const result = { ...current }
  for (const [key, value] of Object.entries(desired)) if (base[key] !== value) result[key] = value
  for (const key of Object.keys(base)) if (!(key in desired)) delete result[key]
  return result
}

const CREATE_ONLY_COPY: Record<(typeof CREATE_ONLY)[number], string> = {
  kind: 'changes what kind of app it is (source, image or catalog)',
  repo: 'changes its repository',
  catalogId: 'changes which catalog app it is',
  owner: 'changes its owner (move it from the dashboard instead)',
  hostNetwork: "changes whether it is on the computer's own network",
  compose: 'changes whether it came from a compose file',
  web: 'changes whether it is a web page',
  ports: 'changes the ports it opens on the computer',
}

function planApp(
  name: string,
  current: AppState,
  desired: AppState,
  base: AppState | undefined,
): { change?: ConfigChange; problem?: ConfigProblem } {
  const edited = (field: AppField) => !base || !sameField(field, desired, base)
  for (const field of CREATE_ONLY) {
    if (!sameField(field, current, desired) && edited(field)) {
      return {
        problem: {
          app: name,
          message: `The file ${CREATE_ONLY_COPY[field]}, which can only be chosen when an app is added. Remove the app and add it again to do that.`,
        },
      }
    }
  }
  const to: AppState = { ...current }
  const fields: AppField[] = []
  let env: EnvChange | undefined
  for (const field of APP_FIELDS) {
    if ((CREATE_ONLY as readonly string[]).includes(field)) continue
    if (field === 'env') {
      const wanted = base ? mergeEnv(current.env, desired.env, base.env) : desired.env
      if (!same(sortKeys(wanted), sortKeys(current.env))) {
        to.env = wanted
        env = envChange(current.env, wanted)
        fields.push('env')
      }
      continue
    }
    if (!sameField(field, current, desired) && edited(field)) {
      ;(to as unknown as Record<string, unknown>)[field] = desired[field]
      fields.push(field)
    }
  }
  if (!fields.length) return {}
  return {
    change: {
      kind: 'update',
      app: name,
      fields,
      to,
      ...(env ? { env } : {}),
      redeploy: fields.some((f) => NEEDS_DEPLOY.includes(f)),
    },
  }
}

const sortKeys = (env: Record<string, string>) =>
  Object.fromEntries(Object.entries(env).sort(([a], [b]) => a.localeCompare(b)))

/** How many apps a file may remove in one go before Hangar asks for `hangar config apply`. */
export const MASS_REMOVAL = 2

export interface PlanOptions {
  /** The file as Hangar last wrote it: only changes made since then count. */
  base?: ConfigState
  /** Nobody looked at the changes first: an edit on disk, which may have been read half-saved. */
  unseen?: boolean
}

export function planConfig(
  current: ConfigState,
  desired: ConfigState,
  options: PlanOptions = {},
): ConfigPlan {
  const { base } = options
  const changes: ConfigChange[] = []
  const problems: ConfigProblem[] = []

  for (const field of ['domains', 'visitors', 'https'] as const) {
    const a = field === 'domains' ? [...current.server.domains].sort() : current.server[field]
    const b = field === 'domains' ? [...desired.server.domains].sort() : desired.server[field]
    const was = base && (field === 'domains' ? [...base.server.domains].sort() : base.server[field])
    if (!same(a, b) && (!base || !same(b, was))) {
      changes.push({ kind: 'server', field, to: desired.server[field] })
    }
  }

  const moduleIds = new Set([
    ...Object.keys(current.server.modules),
    ...Object.keys(desired.server.modules),
  ])
  for (const id of [...moduleIds].sort()) {
    const from = current.server.modules[id] ?? null
    const to = desired.server.modules[id] ?? null
    const was = base ? (base.server.modules[id] ?? null) : undefined
    if (same(from, to) || (base && same(to, was))) continue
    // A module left out of the file keeps its settings: modules are listed when they are set up.
    if (to === null) continue
    changes.push({
      kind: 'module',
      id,
      to,
      enabledChanged: (from?.enabled ?? false) !== to.enabled,
    })
  }

  for (const [name, wanted] of Object.entries(desired.apps)) {
    const existing = current.apps[name]
    if (!existing) {
      // Removed in the dashboard since the file was written: the removal stands.
      if (base?.apps[name] && same(base.apps[name], wanted)) continue
      if (wanted.compose) {
        problems.push({
          app: name,
          message:
            'An app from a compose file is added from the dashboard, under Add app → Compose.',
        })
        continue
      }
      changes.push({ kind: 'create', app: name, to: wanted })
      continue
    }
    const { change, problem } = planApp(name, existing, wanted, base?.apps[name])
    if (problem) problems.push(problem)
    if (change) changes.push(change)
  }

  const removals: string[] = []
  for (const name of Object.keys(current.apps)) {
    if (name in desired.apps) continue
    // Added in the dashboard since the file was written: not a removal.
    if (base && !(name in base.apps)) continue
    removals.push(name)
  }
  if (
    base &&
    removals.length >= MASS_REMOVAL &&
    (options.unseen || removals.length === Object.keys(current.apps).length)
  ) {
    problems.push({
      message: `The file no longer lists ${removals.join(', ')}. Hangar does not remove that many apps from an edit by itself; run \`hangar config apply\` if that is what you want.`,
    })
  } else {
    for (const app of removals) changes.push({ kind: 'remove', app })
  }
  return { changes, problems }
}

const FIELD_COPY: Partial<Record<AppField, string>> = {
  state: 'state',
  branch: 'branch',
  root: 'folder',
  trigger: 'trigger',
  image: 'image',
  version: 'version',
  domains: 'addresses',
  storage: 'storage',
  libraries: 'libraries',
  addons: 'add-ons',
  privateHttps: 'private HTTPS',
  memory: 'memory',
  cpus: 'CPU limit',
  buildTimeout: 'build time limit',
  restart: 'restart policy',
  healthPath: 'health check path',
  healthTimeout: 'health check time',
  replicas: 'copies',
  buildCommand: 'build command',
  startCommand: 'start command',
  trackVisitors: 'visitor tracking',
  gpu: 'graphics chip',
  team: 'team',
}

/** One line per change, for `hangar config plan` and the history. Never shows an env value. */
export function describePlan(plan: ConfigPlan): string[] {
  const lines: string[] = []
  for (const change of plan.changes) {
    switch (change.kind) {
      case 'server':
        lines.push(`~ server ${change.field}`)
        break
      case 'module':
        lines.push(
          change.enabledChanged
            ? `${change.to?.enabled ? '+' : '-'} module ${change.id} ${change.to?.enabled ? 'on' : 'off'}`
            : `~ module ${change.id} settings`,
        )
        break
      case 'create': {
        const from = change.to.repo ?? change.to.catalogId ?? change.to.image
        lines.push(`+ ${change.app} (${change.to.kind}: ${from})`)
        break
      }
      case 'update': {
        const parts = change.fields.map((f) => {
          if (f === 'env' && change.env) {
            const { added, changed, removed } = change.env
            const keys = [
              ...added.map((k) => `+${k}`),
              ...changed.map((k) => `~${k}`),
              ...removed.map((k) => `-${k}`),
            ]
            return `env ${keys.join(' ')}`
          }
          return FIELD_COPY[f] ?? f
        })
        lines.push(`~ ${change.app}: ${parts.join(', ')}${change.redeploy ? ' (redeploys)' : ''}`)
        break
      }
      case 'remove':
        lines.push(`- ${change.app} (its kept data stays)`)
        break
    }
  }
  for (const problem of plan.problems) {
    lines.push(`! ${problem.app ? `${problem.app}: ` : ''}${problem.message}`)
  }
  return lines
}

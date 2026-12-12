// Turns modules on and off from what hangar.yml says (D77). The file's `modules.<id>` section is
// stored in settings by the config reconciler; this reads it back, starts and stops each module's
// services in the worker, and keeps its routes answering only while it is on.
import { MODULE_API_PREFIX, type ModuleView } from '@hangar/shared'
import { createHash } from 'node:crypto'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import type { Http } from '../../http/server.ts'
import { getSettings } from '../../modules/settings/repo.ts'
import type { HangarModule, ModuleHandle } from './types.ts'

/** How long the API trusts what it read about which modules are on. */
const STATE_CACHE_MS = 2000

export interface ModuleState {
  enabled: boolean
  settings: Record<string, unknown>
}

/** A module's section as stored: listed with no `enabled` means on, not listed means its default. */
export function resolveModuleState(
  module: HangarModule,
  stored: Record<string, unknown> | undefined,
  warn: (message: string) => void = () => {},
): ModuleState {
  const { enabled, ...rest } = stored ?? {}
  const parsed = module.settings.safeParse(rest)
  if (!parsed.success) warn(`Settings for module ${module.id} are not valid; using its defaults`)
  return {
    enabled: typeof enabled === 'boolean' ? enabled : stored ? true : module.defaultEnabled,
    settings: parsed.success
      ? (parsed.data as Record<string, unknown>)
      : (module.settings.parse({}) as Record<string, unknown>),
  }
}

const fingerprint = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')

export function createModuleRegistry(ctx: Ctx, modules: HangarModule[]) {
  const byId = new Map<string, HangarModule>()
  for (const module of modules) {
    if (byId.has(module.id)) throw new Error(`Two modules have the id ${module.id}`)
    byId.set(module.id, module)
  }
  let cache: { at: number; states: Map<string, ModuleState> } | null = null
  /** What the worker last converged each module's services to: a fingerprint, or null when off. */
  const converged = new Map<string, string | null>()
  /** Tasks still running, by `<module>/<task>`, so a slow one is never started twice. */
  const runningTasks = new Set<string>()

  async function states(fresh = false): Promise<Map<string, ModuleState>> {
    if (!fresh && cache && Date.now() - cache.at < STATE_CACHE_MS) return cache.states
    const stored = (await getSettings(ctx.db)).modules
    const result = new Map<string, ModuleState>()
    for (const module of modules) {
      result.set(
        module.id,
        resolveModuleState(module, stored[module.id], (message) => ctx.log.warn(message)),
      )
    }
    cache = { at: Date.now(), states: result }
    return result
  }

  function get(id: string): HangarModule {
    const module = byId.get(id)
    if (!module) {
      throw new UserError(404, 'no_such_module', `There is no module called ${id}.`)
    }
    return module
  }

  async function stateOf(id: string, fresh = false): Promise<ModuleState> {
    get(id)
    return (await states(fresh)).get(id)!
  }

  function handle(module: HangarModule): ModuleHandle<Record<string, unknown>> {
    return {
      settings: async () => (await stateOf(module.id)).settings,
      enabled: async () => (await stateOf(module.id)).enabled,
    }
  }

  async function view(module: HangarModule, admin: boolean): Promise<ModuleView> {
    const state = await stateOf(module.id)
    const services = admin
      ? await Promise.all(
          (module.services ?? []).map(async (service) => ({
            name: service.name,
            running: await service.running(ctx).catch(() => false),
          })),
        )
      : []
    return {
      id: module.id,
      name: module.name,
      description: module.description,
      enabled: state.enabled,
      pages: module.pages ?? [],
      services,
    }
  }

  return {
    modules,
    get,
    state: stateOf,
    /** Drops what the API remembers, after a change it made itself. */
    forget() {
      cache = null
    },

    /** Each module's settings schema, for checking hangar.yml. */
    schemas() {
      return Object.fromEntries(modules.map((m) => [m.id, m.settings]))
    },

    /** For GET /api/modules: members see modules that are on, admins see all of them. */
    async views(admin: boolean): Promise<ModuleView[]> {
      const all = await Promise.all(modules.map((m) => view(m, admin)))
      return admin ? all : all.filter((m) => m.enabled)
    },
    view: (id: string, admin: boolean) => view(get(id), admin),

    /** Registers every module's routes, each in its own scope that answers 404 while it is off. */
    registerRoutes(http: Http) {
      for (const module of modules) {
        if (!module.routes) continue
        const prefix = `${MODULE_API_PREFIX}${module.id}/`
        http.app.register(async (scope) => {
          scope.addHook('onRoute', (route) => {
            if (!route.url.startsWith(prefix)) {
              throw new Error(`Module ${module.id} registered ${route.url}, outside ${prefix}`)
            }
          })
          scope.addHook('onRequest', async () => {
            if ((await stateOf(module.id)).enabled) return
            throw new UserError(
              404,
              'module_off',
              `${module.name} is turned off.`,
              `An admin can turn it on in Settings, or with modules.${module.id}.enabled: true in hangar.yml.`,
            )
          })
          module.routes!({ ...http, app: scope }, handle(module))
        })
      }
    },

    /**
     * Worker: starts the services of modules that are on, stops those of modules that are off, and
     * re-runs `ensure` when a module's settings changed. Cheap when nothing changed: one read.
     * A service that fails is retried on the next call.
     */
    async reconcile(): Promise<void> {
      const current = await states(true)
      for (const module of modules) {
        if (!module.services?.length) continue
        const state = current.get(module.id)!
        const want = state.enabled ? fingerprint(state.settings) : null
        if (converged.has(module.id) && converged.get(module.id) === want) continue
        let ok = true
        for (const service of module.services) {
          try {
            if (state.enabled) await service.ensure(ctx, state.settings)
            else await service.stop(ctx)
          } catch (error) {
            ok = false
            ctx.log.warn(
              { err: error, module: module.id, service: service.name },
              state.enabled
                ? 'Could not start a module service'
                : 'Could not stop a module service',
            )
          }
        }
        if (ok) {
          converged.set(module.id, want)
          ctx.log.info(
            { module: module.id },
            state.enabled ? 'Module services are running' : 'Module services are stopped',
          )
        }
      }
    },

    /**
     * Worker, once a minute: starts each task of a module that is on whose time has come. Returns
     * once they finish, so a test can await them; the worker does not wait.
     */
    async runTasks(now = new Date()): Promise<void> {
      const minute = Math.floor(now.getTime() / 60_000)
      const current = await states(true)
      const started: Promise<void>[] = []
      for (const module of modules) {
        const state = current.get(module.id)!
        if (!state.enabled) continue
        for (const task of module.tasks ?? []) {
          const key = `${module.id}/${task.name}`
          if (minute % Math.max(1, task.everyMinutes) !== 0 || runningTasks.has(key)) continue
          runningTasks.add(key)
          started.push(
            task
              .run(ctx, state.settings, now)
              .catch((error: unknown) =>
                ctx.log.warn(
                  { err: error, module: module.id, task: task.name },
                  'A module task failed',
                ),
              )
              .finally(() => runningTasks.delete(key)),
          )
        }
      }
      await Promise.all(started)
    },

    /** Finds `hangar <id> <name>`. */
    command(id: string, name: string) {
      const module = get(id)
      const command = module.commands?.find((c) => c.name === name)
      return command ? { module, command } : null
    },
  }
}

export type ModuleRegistry = ReturnType<typeof createModuleRegistry>

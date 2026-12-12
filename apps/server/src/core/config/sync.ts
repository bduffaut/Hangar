// Keeps hangar.yml and what runs in step (D76), both ways:
//
// - An edit to the file is validated, then applied: only what changed in the file since Hangar
//   last wrote it, so a click in the dashboard a moment earlier survives. An invalid file is never
//   applied; admins get an alert with the line that is wrong, and the file is left as it is so the
//   edit is not lost.
// - A change made in the dashboard or the API is written back into the file within a second,
//   over the file's own text, so comments and the order of keys stay where people put them.
//
// Every step runs under one advisory lock, so the API and the worker never write the file at once.
import {
  type HangarConfig,
  parseConfigText,
  renderConfigText,
  CONFIG_VERSION,
  formatProblems,
  configSchemaWithModules,
} from '@hangar/shared/config'
import type { Ctx } from '../../context.ts'
import { withAdvisoryLock } from '../../db/lock.ts'
import { raise } from '../../modules/alerts/service.ts'
import { adminIds } from '../../modules/alerts/repo.ts'
import { type ApplyResult, applyConfig, type ModuleChangeHook } from './apply.ts'
import {
  type Account,
  latestRevision,
  latestWritten,
  listAccounts,
  readCurrentState,
  recordRevision,
  resolveContext,
  type Revision,
} from './current.ts'
import { moduleRegistry } from '../modules/index.ts'
import { type ConfigPlan, describePlan, planConfig } from './plan.ts'
import { openEnv, SealedValueError, sealEnv } from './seal.ts'
import {
  type ConfigState,
  resolveApp,
  resolveServer,
  type ResolveContext,
  toFileApp,
  toFileServer,
} from './state.ts'
import { type ConfigStore, createConfigStore, hashText } from './store.ts'

const CONFIG_LOCK = 'config:file'
/** How long after a change in the dashboard the file is written. Changes in a burst are written once. */
const EXPORT_DELAY_MS = 1000

export type ConfigSource = Revision['source']

export type { ConfigProblem as FileProblem } from '@hangar/shared/config'
import type { ConfigProblem as FileProblem } from '@hangar/shared/config'

export type PlanOutcome =
  | { ok: false; problems: FileProblem[] }
  | { ok: true; plan: ConfigPlan; lines: string[]; desired: ConfigState }

export type ApplyOutcome =
  | { ok: false; problems: FileProblem[] }
  | { ok: true; lines: string[]; failures: string[]; problems: string[] }

/** The state the file asks for, with env values opened. Throws SealedValueError. */
function desiredState(
  ctx: Ctx,
  config: HangarConfig,
  current: ConfigState,
  context: ResolveContext,
): ConfigState {
  return {
    server: resolveServer(config),
    apps: Object.fromEntries(
      Object.entries(config.apps).map(([name, entry]) => [
        name,
        resolveApp(entry, openEnv(ctx.crypto, name, entry.env), current.apps[name], context),
      ]),
    ),
  }
}

/** The file's text for `state`, written over `previous` to keep its comments and layout. */
function renderState(
  ctx: Ctx,
  state: ConfigState,
  context: ResolveContext,
  previous: HangarConfig | null,
  previousText: string | undefined,
): string {
  const config = {
    version: CONFIG_VERSION,
    ...toFileServer(state.server),
    apps: Object.fromEntries(
      Object.entries(state.apps).map(([name, app]) => [
        name,
        toFileApp(app, sealEnv(ctx.crypto, name, app.env, previous?.apps[name]?.env), context),
      ]),
    ),
  }
  return renderConfigText(config, previousText)
}

export function createConfigSync(ctx: Ctx, options: { onModuleChange?: ModuleChangeHook } = {}) {
  const hooks = { onModuleChange: options.onModuleChange }
  const store: ConfigStore = createConfigStore(ctx.config.configDir)
  let exportTimer: NodeJS.Timeout | null = null
  let warnedUnusable = false

  async function usable(): Promise<boolean> {
    if (await store.usable()) return true
    if (!warnedUnusable) {
      ctx.log.warn(
        { dir: store.dir },
        'The hangar.yml folder is missing or read-only; config as code is off',
      )
      warnedUnusable = true
    }
    return false
  }

  /** Writes the file from what runs. Assumes the lock is held. */
  async function writeFromCurrent(
    source: ConfigSource,
    changes: string[] = [],
    problems: string[] = [],
    accounts?: Account[],
  ): Promise<void> {
    const people = accounts ?? (await listAccounts(ctx))
    const context = resolveContext(ctx, people)
    const current = await readCurrentState(ctx, people)
    const file = await store.read()
    const parsed = file ? parseConfigText(file.text) : null
    const previous = parsed?.ok ? parsed.config : null
    const text = renderState(ctx, current, context, previous, parsed?.ok ? file!.text : undefined)
    const written = await store.write(text)
    const latest = await latestRevision(ctx)
    if (latest?.hash === written.hash && !changes.length && !problems.length) return
    await recordRevision(ctx, { hash: written.hash, text, source, changes, problems })
  }

  function problemsOf(text: string): FileProblem[] | HangarConfig {
    const parsed = parseConfigText(text, configSchemaWithModules(moduleRegistry(ctx).schemas()))
    if (!parsed.ok) return parsed.problems
    return parsed.config
  }

  /** The plan for the file as it stands. Assumes the lock is held. */
  async function planFile(full: boolean, accounts: Account[]): Promise<PlanOutcome> {
    const file = await store.read()
    if (!file)
      return {
        ok: false,
        problems: [{ path: '', line: null, message: 'There is no hangar.yml yet.' }],
      }
    const config = problemsOf(file.text)
    if (Array.isArray(config)) return { ok: false, problems: config }
    const context = resolveContext(ctx, accounts)
    const current = await readCurrentState(ctx, accounts)
    try {
      const desired = desiredState(ctx, config, current, context)
      let base: ConfigState | undefined
      if (!full) {
        const written = await latestWritten(ctx)
        const before = written ? problemsOf(written.text) : null
        if (before && !Array.isArray(before)) base = desiredState(ctx, before, current, context)
      }
      const plan = planConfig(current, desired, { base })
      return { ok: true, plan, lines: describePlan(plan), desired }
    } catch (error) {
      if (error instanceof SealedValueError) {
        return {
          ok: false,
          problems: [
            { path: `apps.${error.app}.env.${error.key}`, line: null, message: error.message },
          ],
        }
      }
      throw error
    }
  }

  /** Applies the file. Assumes the lock is held. */
  async function applyFile(source: 'file' | 'cli', full: boolean): Promise<ApplyOutcome> {
    const accounts = await listAccounts(ctx)
    const outcome = await planFile(full, accounts)
    const file = await store.read()
    if (!outcome.ok) {
      // The text of a bad file is not kept: it may hold values not sealed yet.
      if (file) {
        await recordRevision(ctx, {
          hash: file.hash,
          text: '',
          source,
          changes: [],
          problems: formatProblems(outcome.problems).split('\n'),
        })
        if (source === 'file') await alertInvalid(file.hash, outcome.problems)
      }
      return outcome
    }
    const result: ApplyResult = await applyConfig(
      ctx,
      outcome.plan,
      accounts,
      hooks.onModuleChange ?? (async () => moduleRegistry(ctx).forget()),
    )
    const problems = [
      ...outcome.plan.problems.map((p) => (p.app ? `${p.app}: ${p.message}` : p.message)),
      ...result.failures,
    ]
    const lines = describePlan({ changes: result.applied, problems: [] })
    await writeFromCurrent(source, lines, problems, accounts)
    if (problems.length && source === 'file' && file) {
      await alertInvalid(
        file.hash,
        problems.map((message) => ({ path: '', line: null, message })),
      )
    }
    if (lines.length) ctx.log.info({ source, changes: lines }, 'Applied hangar.yml')
    return {
      ok: true,
      lines,
      failures: result.failures,
      problems: outcome.plan.problems.map((p) => p.message),
    }
  }

  async function alertInvalid(hash: string, problems: FileProblem[]) {
    await raise(ctx, {
      userIds: await adminIds(ctx.db),
      kind: 'config_invalid',
      title: 'hangar.yml was not applied in full',
      body: `${formatProblems(problems.slice(0, 3))}\nThe rest of the server is as it was. Fix the file and save it again; \`hangar config validate\` checks it first.`,
      dedupeKey: `config:${hash}`,
      repeatAfterMinutes: 7 * 24 * 60,
    })
  }

  const locked = <T>(fn: () => Promise<T>) => withAdvisoryLock(ctx.db, CONFIG_LOCK, fn)

  return {
    store,

    /** Lets the module registry hear about a change to a module's section. */
    onModuleChange(hook: ModuleChangeHook) {
      hooks.onModuleChange = hook
    },

    /**
     * Worker, every few seconds and at start: writes the first file, or applies an edit someone
     * saved. Cheap when nothing changed: one read and one hash.
     */
    async check(): Promise<void> {
      if (!(await usable())) return
      const file = await store.read()
      const latest = await latestRevision(ctx)
      if (file && latest?.hash === file.hash) return
      await locked(async () => {
        const now = await store.read()
        const last = await latestRevision(ctx)
        if (!now) return writeFromCurrent('export')
        if (last?.hash === now.hash) return
        await applyFile('file', false)
      })
    },

    /** After a change in the dashboard: writes the file soon, once for a burst of changes. */
    scheduleExport(): void {
      if (exportTimer) return
      exportTimer = setTimeout(() => {
        exportTimer = null
        void this.exportNow().catch((error: unknown) =>
          ctx.log.warn({ err: error }, 'Could not write hangar.yml'),
        )
      }, EXPORT_DELAY_MS)
      exportTimer.unref()
    },

    /**
     * Writes the file from what runs. An edit to the file not applied yet goes first, so it is
     * not written over; a file that does not validate is left alone for its author to fix.
     */
    async exportNow(): Promise<void> {
      if (!(await usable())) return
      await locked(async () => {
        const file = await store.read()
        const latest = await latestRevision(ctx)
        if (file && latest?.hash !== file.hash) {
          await applyFile('file', false)
          return
        }
        if (file && latest && !latest.text && latest.hash === file.hash) return
        await writeFromCurrent('dashboard')
      })
    },

    /** `hangar config plan`: what `apply` would do. Changes nothing. */
    plan: (): Promise<PlanOutcome> => locked(async () => planFile(true, await listAccounts(ctx))),

    /** `hangar config apply`: makes what runs match the file in full. */
    apply: (): Promise<ApplyOutcome> => locked(() => applyFile('cli', true)),

    /** `hangar config validate`: whether a text would be accepted. Changes nothing. */
    validate(text: string): FileProblem[] {
      const config = problemsOf(text)
      if (Array.isArray(config)) return config
      const problems: FileProblem[] = []
      for (const [name, entry] of Object.entries(config.apps)) {
        try {
          openEnv(ctx.crypto, name, entry.env)
        } catch (error) {
          if (!(error instanceof SealedValueError)) throw error
          problems.push({
            path: `apps.${name}.env.${error.key}`,
            line: null,
            message: error.message,
          })
        }
      }
      return problems
    },

    /** The file as Hangar would write it now, for `hangar config show`. */
    async render(): Promise<string> {
      const accounts = await listAccounts(ctx)
      const file = await store.read()
      const parsed = file ? parseConfigText(file.text) : null
      return renderState(
        ctx,
        await readCurrentState(ctx, accounts),
        resolveContext(ctx, accounts),
        parsed?.ok ? parsed.config : null,
        parsed?.ok ? file!.text : undefined,
      )
    },
  }
}

export type ConfigSync = ReturnType<typeof createConfigSync>

const syncs = new WeakMap<Ctx, ConfigSync>()

/** The one sync for a context. */
export function configSync(ctx: Ctx): ConfigSync {
  let sync = syncs.get(ctx)
  if (!sync) {
    sync = createConfigSync(ctx)
    syncs.set(ctx, sync)
  }
  return sync
}

export { hashText }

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
  isSealed,
} from '@hangar/shared/config'
import { setTimeout as sleep } from 'node:timers/promises'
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
/** How long an edit on disk must stay the same before it is applied. */
const SETTLE_MS = 1000

export type ConfigSource = Revision['source']

export type { ConfigProblem as FileProblem } from '@hangar/shared/config'
import type { ConfigProblem as FileProblem } from '@hangar/shared/config'

export type PlanOutcome =
  | { ok: false; problems: FileProblem[] }
  | { ok: true; plan: ConfigPlan; lines: string[]; desired: ConfigState; current: ConfigState }

export type ApplyOutcome =
  | { ok: false; problems: FileProblem[] }
  | { ok: true; lines: string[]; failures: string[]; problems: string[] }

/** Why a plan may not go ahead for whoever proposed it, one line each; empty when it may. */
export type PlanGuard = (plan: ConfigPlan, current: ConfigState) => string[]

export type Proposal =
  /** Nothing would be, or was, written: `problems` says why. */
  | { state: 'refused'; problems: string[] }
  /** What it would do. `code` stands for exactly this change to exactly this file. */
  | { state: 'planned'; lines: string[]; code: string }
  /** The file, or what the change would do, is no longer what the code was given for. */
  | { state: 'changed' }
  | { state: 'applied'; lines: string[]; failures: string[] }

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
    /** The file these changes came from; one saved since then is left for the next check. */
    from?: string,
  ): Promise<void> {
    const people = accounts ?? (await listAccounts(ctx))
    const context = resolveContext(ctx, people)
    const current = await readCurrentState(ctx, people)
    const file = await store.read()
    const parsed = file ? parseConfigText(file.text) : null
    const previous = parsed?.ok ? parsed.config : null
    const text = renderState(ctx, current, context, previous, parsed?.ok ? file!.text : undefined)
    const plain = Object.values(previous?.apps ?? {}).some((app) =>
      Object.values(app.env ?? {}).some((value) => !isSealed(value)),
    )
    const newer = from !== undefined && file !== null && file.hash !== from
    const written = newer
      ? { hash: hashText(text) }
      : await store.write(text, { keepPrevious: !plain })
    const latest = await latestRevision(ctx)
    if (latest?.hash === written.hash && !changes.length && !problems.length) return
    await recordRevision(ctx, { hash: written.hash, text, source, changes, problems })
  }

  function problemsOf(text: string): FileProblem[] | HangarConfig {
    const parsed = parseConfigText(text, configSchemaWithModules(moduleRegistry(ctx).schemas()))
    if (!parsed.ok) return parsed.problems
    return parsed.config
  }

  /** The plan for the file as it stands, or for `text` in its place. Assumes the lock is held. */
  async function planFile(
    full: boolean,
    accounts: Account[],
    text?: string,
    unseen = false,
  ): Promise<PlanOutcome> {
    const file = text === undefined ? await store.read() : { text }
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
      const plan = planConfig(current, desired, { base, unseen })
      return { ok: true, plan, lines: describePlan(plan), desired, current }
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
  async function applyFile(
    source: 'file' | 'cli' | 'editor' | 'mcp',
    full: boolean,
  ): Promise<ApplyOutcome> {
    const accounts = await listAccounts(ctx)
    const file = await store.read()
    const outcome = await planFile(full, accounts, file?.text, source === 'file')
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
    await writeFromCurrent(source, lines, problems, accounts, file?.hash)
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
      // Some programs save in pieces; half a file can look like a whole one with fewer apps.
      if (file) await sleep(SETTLE_MS)
      await locked(async () => {
        const now = await store.read()
        if (file && now?.hash !== file.hash) return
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

    /** On shutdown: a change made a moment ago is written before Hangar stops. */
    async flush(): Promise<void> {
      if (!exportTimer) return
      clearTimeout(exportTimer)
      exportTimer = null
      await this.exportNow()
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

    /** For Settings → Configuration: the file as it is on disk, and whether it is all applied. */
    async read(): Promise<{
      available: boolean
      text: string | null
      hash: string | null
      pending: boolean
    }> {
      const available = await usable()
      const file = await store.read()
      if (!file) return { available, text: null, hash: null, pending: false }
      const latest = await latestRevision(ctx)
      const pending = latest?.hash !== file.hash || (latest !== null && !latest.text)
      return { available, text: file.text, hash: file.hash, pending }
    },

    /**
     * What saving `text` from the editor would do: its problems, or the changes. Only what differs
     * from the file Hangar last wrote counts, as for an edit saved on disk. Changes nothing.
     */
    async preview(
      text: string,
    ): Promise<{ problems: FileProblem[]; changes: string[]; warnings: string[] }> {
      const problems = this.validate(text)
      if (problems.length) return { problems, changes: [], warnings: [] }
      return locked(async () => {
        const outcome = await planFile(false, await listAccounts(ctx), text)
        if (!outcome.ok) return { problems: outcome.problems, changes: [], warnings: [] }
        return {
          problems: [],
          changes: outcome.lines,
          warnings: outcome.plan.problems.map((p) =>
            p.app ? `${p.app}: ${p.message}` : p.message,
          ),
        }
      })
    },

    /**
     * Saves `text` from the editor and applies it. `hash` is the file the edit started from: if the
     * file changed since (an edit on disk, a click elsewhere), nothing is written and `conflict` is
     * returned so the person can look again. A text with problems is never written.
     */
    async save(
      text: string,
      hash: string | null,
    ): Promise<{ conflict: true } | ({ conflict: false } & ApplyOutcome)> {
      if (!(await usable())) {
        return {
          conflict: false,
          ok: false,
          problems: [{ path: '', line: null, message: `Hangar cannot write ${store.file}.` }],
        }
      }
      return locked(async () => {
        const now = await store.read()
        if ((now?.hash ?? null) !== hash) return { conflict: true as const }
        const problems = this.validate(text)
        if (problems.length) return { conflict: false as const, ok: false as const, problems }
        await store.write(text)
        return { conflict: false as const, ...(await applyFile('editor', false)) }
      })
    },

    /**
     * A change to the file proposed by a program rather than a person at the editor (D102). Without
     * `code` it only says what would happen. With the code of that answer it is applied, unless the
     * file or the outcome is different by now. `edit` gets the text and returns the new one, and
     * `guard` refuses what this caller may not do; both run again before anything is written.
     */
    async propose(
      edit: (text: string) => string,
      guard: PlanGuard,
      code?: string,
    ): Promise<Proposal> {
      if (!(await usable())) {
        return { state: 'refused', problems: [`Hangar cannot write ${store.file}.`] }
      }
      return locked(async () => {
        const file = await store.read()
        if (!file) return { state: 'refused', problems: ['There is no hangar.yml yet.'] }
        const text = edit(file.text)
        const problems = this.validate(text)
        if (problems.length) {
          return { state: 'refused', problems: formatProblems(problems).split('\n') }
        }
        const outcome = await planFile(false, await listAccounts(ctx), text)
        if (!outcome.ok) {
          return { state: 'refused', problems: formatProblems(outcome.problems).split('\n') }
        }
        const refused = [
          ...outcome.plan.problems.map((p) => (p.app ? `${p.app}: ${p.message}` : p.message)),
          ...guard(outcome.plan, outcome.current),
        ]
        if (refused.length) return { state: 'refused', problems: refused }
        const now = hashText(JSON.stringify([file.hash, text, outcome.lines])).slice(0, 16)
        if (code === undefined) return { state: 'planned', lines: outcome.lines, code: now }
        if (code !== now) return { state: 'changed' }
        await store.write(text)
        const result = await applyFile('mcp', false)
        if (!result.ok) {
          return { state: 'refused', problems: formatProblems(result.problems).split('\n') }
        }
        return {
          state: 'applied',
          lines: result.lines,
          failures: [...result.failures, ...result.problems],
        }
      })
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

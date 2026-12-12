import { describe, expect, it } from 'vitest'
import { parseConfigText } from '@hangar/shared/config'
import { describePlan, planConfig } from './plan.ts'
import {
  type AppState,
  BASE_DEFAULTS,
  type ConfigState,
  resolveApp,
  resolveServer,
  type ResolveContext,
  toFileApp,
} from './state.ts'

const context: ResolveContext = {
  defaultOwner: 'ben',
  defaultsFor: (catalogId) =>
    catalogId === 'jellyfin'
      ? { ...BASE_DEFAULTS, memory: 2048, buildTimeout: 30, port: 8096 }
      : BASE_DEFAULTS,
}

/** The state a file describes, resolved over `current` the way the reconciler does. */
function stateOf(text: string, current?: ConfigState): ConfigState {
  const parsed = parseConfigText(text)
  if (!parsed.ok) throw new Error(parsed.problems.map((p) => p.message).join('; '))
  return {
    server: resolveServer(parsed.config),
    apps: Object.fromEntries(
      Object.entries(parsed.config.apps).map(([name, entry]) => [
        name,
        resolveApp(entry, entry.env ?? {}, current?.apps[name], context),
      ]),
    ),
  }
}

const BLOG = `
  blog:
    source: { repo: https://github.com/ben/blog, branch: main, trigger: poll }
    domains: [blog.example.com]
    env: { NODE_ENV: production, TOKEN: abc }
`
const file = (apps: string, extra = '') =>
  `version: 1\nproxy: { domains: [example.com] }\n${extra}apps:${apps || ' {}'}\n`

const current = stateOf(file(BLOG))

describe('planConfig', () => {
  it('finds nothing to do when the file matches', () => {
    expect(planConfig(current, stateOf(file(BLOG), current))).toEqual({ changes: [], problems: [] })
  })

  it('adds an app that is only in the file', () => {
    const plan = planConfig(current, stateOf(file(`${BLOG}  wiki: { catalog: wikijs }\n`), current))
    expect(plan.changes).toMatchObject([{ kind: 'create', app: 'wiki' }])
    expect(describePlan(plan)).toEqual(['+ wiki (catalog: wikijs)'])
  })

  it('changes the copies of an app without a new deployment, and writes them back (D84)', () => {
    const edited = stateOf(file(`${BLOG}    advanced: { replicas: 3 }\n`), current)
    const plan = planConfig(current, edited)
    expect(plan.changes).toMatchObject([{ kind: 'update', fields: ['replicas'], redeploy: false }])
    expect(describePlan(plan).join('\n')).toMatch(/copies/)
    expect(toFileApp(edited.apps.blog!, {}, context).advanced).toEqual({ replicas: 3 })
    expect(toFileApp(current.apps.blog!, {}, context).advanced).toBeUndefined()
  })

  it('shares an app with a team without a new deployment, and writes it back (D85)', () => {
    const edited = stateOf(file(`${BLOG}    team: Family\n`), current)
    const plan = planConfig(current, edited)
    expect(plan.changes).toMatchObject([{ kind: 'update', fields: ['team'], redeploy: false }])
    expect(describePlan(plan).join('\n')).toMatch(/team/)
    expect(toFileApp(edited.apps.blog!, {}, context).team).toBe('Family')
    expect(toFileApp(current.apps.blog!, {}, context).team).toBeUndefined()
  })

  it('removes an app that is no longer in the file', () => {
    const plan = planConfig(current, stateOf(file(''), current))
    expect(plan.changes).toEqual([{ kind: 'remove', app: 'blog' }])
    expect(describePlan(plan)).toEqual(['- blog (its kept data stays)'])
  })

  it('lists which variables changed without their values', () => {
    const desired = stateOf(file(BLOG.replace('TOKEN: abc', 'TOKEN: xyz, NEW: 1')), current)
    const plan = planConfig(current, desired)
    expect(plan.changes).toMatchObject([
      { kind: 'update', app: 'blog', fields: ['env'], env: { added: ['NEW'], changed: ['TOKEN'] } },
    ])
    expect(describePlan(plan)).toEqual(['~ blog: env +NEW ~TOKEN (redeploys)'])
    expect(describePlan(plan).join()).not.toContain('xyz')
  })

  it('redeploys for runtime settings but not for addresses or the trigger', () => {
    const memory = planConfig(
      current,
      stateOf(file(`${BLOG}    advanced: { memory: 1024 }\n`), current),
    )
    expect(memory.changes[0]).toMatchObject({ fields: ['memory'], redeploy: true })
    const trigger = planConfig(
      current,
      stateOf(
        file(BLOG.replace('trigger: poll', 'trigger: manual').replace('blog.example', 'b.example')),
        current,
      ),
    )
    expect(trigger.changes[0]).toMatchObject({ fields: ['trigger', 'domains'], redeploy: false })
  })

  it('keeps choices Hangar made when the file leaves them out', () => {
    const short = stateOf(
      file('\n  blog: { source: { repo: https://github.com/ben/blog } }\n'),
      current,
    )
    const plan = planConfig(current, short)
    // Branch, trigger and addresses were chosen at create; env is the file's to give.
    expect(plan.changes).toMatchObject([{ kind: 'update', fields: ['env'] }])
  })

  it('resets a setting with a plain default when it is left out', () => {
    const limited = stateOf(file(`${BLOG}    advanced: { cpus: 2, restart: always }\n`))
    const plan = planConfig(limited, stateOf(file(BLOG), limited))
    expect(plan.changes[0]).toMatchObject({ fields: ['cpus', 'restart'] })
  })

  it('refuses to change what can only be chosen at create, and applies nothing else to it', () => {
    const plan = planConfig(
      current,
      stateOf(file(`\n  blog: { image: nginx:1.27, env: { NODE_ENV: x } }\n`), current),
    )
    expect(plan.changes).toEqual([])
    expect(plan.problems[0]).toMatchObject({ app: 'blog' })
    expect(plan.problems[0]!.message).toMatch(/what kind of app/)
  })

  it('changes server settings and modules', () => {
    const desired = stateOf(
      `version: 1\nproxy: { domains: [example.com, ben.dev], https: { mode: off } }\nmodules: { instruments: { retention: 30d } }\napps:${BLOG}`,
      current,
    )
    const plan = planConfig(current, desired)
    expect(plan.changes).toMatchObject([
      { kind: 'server', field: 'domains' },
      { kind: 'server', field: 'https' },
      { kind: 'module', id: 'instruments', enabledChanged: true },
    ])
    expect(describePlan(plan)).toContain('+ module instruments on')
  })

  it('compares addresses and add-ons as sets', () => {
    const two = stateOf(file(BLOG.replace('[blog.example.com]', '[blog.example.com, example.com]')))
    const swapped = stateOf(
      file(BLOG.replace('[blog.example.com]', '[example.com, blog.example.com]')),
    )
    expect(planConfig(two, swapped).changes).toEqual([])
  })
})

describe('planConfig with a base (an edit to the file)', () => {
  it('keeps a dashboard change the file has not caught up with', () => {
    const base = current
    // The dashboard raised the memory after the file was written.
    const now: ConfigState = { ...current, apps: { blog: { ...current.apps.blog!, memory: 2048 } } }
    // Someone edited the file's env meanwhile, from the old text.
    const edited = stateOf(file(BLOG.replace('TOKEN: abc', 'TOKEN: new')), now)
    const plan = planConfig(now, edited, { base })
    expect(plan.changes).toMatchObject([{ kind: 'update', fields: ['env'] }])
    const change = plan.changes[0] as { to: AppState }
    expect(change.to.memory).toBe(2048)
    expect(change.to.env.TOKEN).toBe('new')
  })

  it('merges env by variable', () => {
    const now: ConfigState = {
      ...current,
      apps: { blog: { ...current.apps.blog!, env: { ...current.apps.blog!.env, ADDED: 'dash' } } },
    }
    const edited = stateOf(file(BLOG.replace('TOKEN: abc', 'TOKEN: new')), now)
    const change = planConfig(now, edited, { base: current }).changes[0] as { to: AppState }
    expect(change.to.env).toEqual({ NODE_ENV: 'production', TOKEN: 'new', ADDED: 'dash' })
  })

  it('does not remove an app added in the dashboard since', () => {
    const now = stateOf(file(`${BLOG}  wiki: { catalog: wikijs }\n`))
    expect(planConfig(now, stateOf(file(BLOG), now), { base: current }).changes).toEqual([])
  })

  it('does not bring back an app removed in the dashboard since', () => {
    const empty = stateOf(file(''))
    expect(planConfig(empty, stateOf(file(BLOG)), { base: current }).changes).toEqual([])
  })

  it('will not remove every app from one edit', () => {
    const two = stateOf(file(`${BLOG}  wiki: { catalog: wikijs }\n`))
    const plan = planConfig(two, stateOf(file('')), { base: two })
    expect(plan.changes).toEqual([])
    expect(plan.problems[0]!.message).toMatch(/hangar config apply/)
    // Without a base (hangar config apply), it does.
    expect(planConfig(two, stateOf(file(''))).changes).toHaveLength(2)
  })
})

describe('toFileApp', () => {
  it('writes back what it read, leaving defaults out', () => {
    const blog = current.apps.blog!
    const entry = toFileApp(blog, blog.env, context)
    expect(entry).toEqual({
      source: { repo: 'https://github.com/ben/blog', branch: 'main', trigger: 'poll' },
      domains: ['blog.example.com'],
      env: { NODE_ENV: 'production', TOKEN: 'abc' },
    })
    expect(resolveApp(entry, blog.env, blog, context)).toEqual(blog)
  })

  it("leaves out a catalog app's own defaults", () => {
    const jellyfin = stateOf(file('\n  tv: { catalog: { id: jellyfin, version: "10.9" } }\n')).apps
      .tv!
    expect(jellyfin.memory).toBe(2048)
    expect(toFileApp(jellyfin, {}, context)).toEqual({
      catalog: { id: 'jellyfin', version: '10.9' },
    })
  })

  it('writes every advanced override it holds', () => {
    const tuned = stateOf(
      file(
        `${BLOG}    state: stopped\n    advanced: { cpus: 1.5, restart: on-failure, healthCheck: { path: /healthz, timeout: 2m }, build: { start: node server.js } }\n`,
      ),
    ).apps.blog!
    expect(toFileApp(tuned, {}, context)).toMatchObject({
      state: 'stopped',
      advanced: {
        cpus: 1.5,
        restart: 'on-failure',
        healthCheck: { path: '/healthz', timeout: '2m' },
        build: { start: 'node server.js' },
      },
    })
  })

  it('names the owner only when it is not the default one', () => {
    const app = { ...current.apps.blog!, owner: 'sam' }
    expect(toFileApp(app, {}, context).owner).toBe('sam')
  })
})

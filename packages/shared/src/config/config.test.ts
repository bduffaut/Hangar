import { z } from 'zod'
import { describe, expect, it } from 'vitest'
import {
  appKindOf,
  catalogRef,
  configSchemaWithModules,
  durationSeconds,
  EMPTY_CONFIG,
  formatProblems,
  hangarConfigSchema,
  parseConfigText,
  renderConfigText,
} from './index.ts'

const parse = (text: string) => parseConfigText(text)

function problems(text: string): string[] {
  const result = parse(text)
  if (result.ok) throw new Error('expected problems')
  return result.problems.map((p) => `${p.path}@${p.line}: ${p.message}`)
}

describe('hangar.yml schema', () => {
  it('accepts an empty server and fills in the defaults', () => {
    const result = parse('version: 1\n')
    expect(result.ok && result.config).toEqual(EMPTY_CONFIG)
    expect(EMPTY_CONFIG.proxy.https.mode).toBe('tailscale')
    expect(EMPTY_CONFIG.apps).toEqual({})
  })

  it('accepts a full example', () => {
    const result = parse(`
version: 1
server:
  visitors: false
proxy:
  https: { mode: acme, staging: true }
  domains: [Example.com]
modules:
  instruments: { enabled: true, retention: 15d }
apps:
  blog:
    owner: ben
    source: { repo: https://github.com/ben/blog, branch: main, root: site, trigger: webhook }
    domains: [blog.example.com, example.com]
    env:
      API_KEY: plain
      PORT_HINT: 8080
      DEBUG: false
    storage: [{ name: data, path: /data }]
    addons: [postgres]
    advanced:
      memory: 256
      cpus: 0.5
      restart: on-failure
      healthCheck: { path: /healthz, timeout: 90s }
      build: { command: npm run build, start: node dist/server.js }
  photos:
    catalog: { id: immich, version: v3.4.3 }
    state: stopped
  whoami:
    image: traefik/whoami:v1.11
    advanced: { ports: [{ port: 25565 }], web: false }
`)
    if (!result.ok) throw new Error(formatProblems(result.problems))
    const { config } = result
    expect(config.proxy.domains).toEqual(['example.com'])
    expect(config.apps.blog!.env).toEqual({ API_KEY: 'plain', PORT_HINT: '8080', DEBUG: 'false' })
    expect(config.apps.whoami!.advanced!.ports).toEqual([{ port: 25565, protocol: 'tcp' }])
    expect(config.modules.instruments).toEqual({ enabled: true, retention: '15d' })
    expect(appKindOf(config.apps.blog!)).toBe('source')
    expect(appKindOf(config.apps.photos!)).toBe('catalog')
    expect(appKindOf(config.apps.whoami!)).toBe('image')
    expect(catalogRef(config.apps.photos!)).toEqual({ id: 'immich', version: 'v3.4.3' })
  })

  it('names the line of each problem', () => {
    expect(
      problems(`version: 1
apps:
  blog:
    image: nginx:1.27
    advanced:
      memory: 12
`),
    ).toEqual(['apps.blog.advanced.memory@6: Too small: expected number to be >=64'])
  })

  it('needs exactly one of source, image, or catalog', () => {
    expect(problems('version: 1\napps:\n  a:\n    owner: ben\n')).toEqual([
      'apps.a@4: needs one of source, image or catalog',
    ])
    expect(problems('version: 1\napps:\n  a: { image: nginx, catalog: jellyfin }\n')).toEqual([
      'apps.a@3: has image and catalog; pick one',
    ])
  })

  it('refuses unknown keys, so a typo is never silently ignored', () => {
    expect(problems('version: 1\napps:\n  a: { image: nginx, memroy: 5 }\n')[0]).toMatch(
      /apps\.a@3: Unrecognized key: "memroy"/,
    )
    expect(problems('version: 1\nextra: true\n')[0]).toMatch(/Unrecognized key/)
  })

  it('refuses reserved and invalid app names', () => {
    expect(problems('version: 1\napps:\n  tower: { image: nginx }\n')).toEqual([
      'apps.tower@3: tower is reserved',
    ])
    expect(problems('version: 1\napps:\n  My_App: { image: nginx }\n')[0]).toMatch(/lowercase/)
  })

  it('refuses repositories with a password in them', () => {
    expect(
      problems(
        'version: 1\napps:\n  a:\n    source: { repo: "https://me:pw@github.com/a/b" }\n',
      )[0],
    ).toMatch(/without a password/)
  })

  it('checks addresses against the domains', () => {
    expect(
      problems('version: 1\napps:\n  a: { image: nginx, domains: [a.example.com] }\n'),
    ).toEqual(['apps.a.domains[0]@3: needs its domain in proxy.domains first'])
    const text = (hostname: string) =>
      `version: 1\nproxy: { domains: [example.com] }\napps:\n  a: { image: nginx, domains: [${hostname}] }\n`
    expect(parse(text('a.example.com')).ok).toBe(true)
    expect(parse(text('example.com')).ok).toBe(true)
    expect(problems(text('a.b.example.com'))[0]).toMatch(/at most one name under/)
    expect(problems(text('a.other.com'))[0]).toMatch(/must be on one of proxy.domains/)
  })

  it('gives each address to one app', () => {
    const text = `version: 1
proxy: { domains: [example.com] }
apps:
  a: { image: nginx, domains: [x.example.com] }
  b: { image: nginx, domains: [x.example.com] }
`
    expect(problems(text)).toEqual(["apps.b.domains[0]@5: is already a's address"])
  })

  it('takes acme without a contact address, and refuses the old email field', () => {
    expect(parse('version: 1\nproxy: { https: { mode: acme } }\n').ok).toBe(true)
    expect(problems('version: 1\nproxy: { https: { mode: acme, email: a@b.co } }\n')[0]).toMatch(
      /email/,
    )
  })

  it('keeps build overrides to apps built from a repository', () => {
    expect(
      problems(
        'version: 1\napps:\n  a: { image: nginx, advanced: { build: { command: make } } }\n',
      ),
    ).toEqual(['apps.a.advanced.build@3: only applies to apps built from a repository'])
  })

  it('lets a catalog app keep its own storage', () => {
    expect(
      problems('version: 1\napps:\n  a: { catalog: jellyfin, storage: [{ name: x, path: /x }] }\n'),
    ).toEqual(['apps.a.storage@3: is set by the catalog app itself'])
  })

  it('reports YAML syntax errors with their line', () => {
    const [problem] = problems('version: 1\napps:\n  a: [unclosed\n')
    expect(problem).toMatch(/^@\d/)
    expect(problems('version: 1\nversion: 1\n')[0]).toMatch(/unique/i)
  })

  it('needs the version', () => {
    expect(problems('apps: {}\n')).toEqual(['version@1: must be 1'])
    expect(problems('- a\n')).toEqual(['@1: must be a map of settings'])
  })

  it('reads durations', () => {
    expect(durationSeconds('15d')).toBe(15 * 86_400)
    expect(durationSeconds('30s')).toBe(30)
    expect(() => durationSeconds('2w')).toThrow()
  })

  it('validates module sections loosely here and leaves the rest to each module', () => {
    const result = hangarConfigSchema.safeParse({
      version: 1,
      modules: { instruments: { enabled: 'yes' } },
    })
    expect(result.success).toBe(false)
  })
})

describe('writing hangar.yml', () => {
  it('writes a fresh file with a header and reads it back the same', () => {
    const config = { version: 1, apps: { blog: { image: 'nginx:1.27', state: 'running' } } }
    const text = renderConfigText(config)
    expect(text).toMatch(/^# Hangar's desired state/)
    const back = parse(text)
    expect(back.ok && back.config.apps.blog).toEqual({ image: 'nginx:1.27', state: 'running' })
  })

  it('keeps comments and key order when it writes over a file', () => {
    const previous = `# my server
version: 1
apps:
  # the blog
  blog:
    image: nginx:1.27 # pinned
    state: running
  old:
    image: busybox
`
    const text = renderConfigText(
      {
        version: 1,
        apps: { blog: { image: 'nginx:1.28', state: 'running' }, new: { image: 'x' } },
      },
      previous,
    )
    expect(text).toBe(`# my server
version: 1
apps:
  # the blog
  blog:
    image: nginx:1.28 # pinned
    state: running
  new:
    image: x
`)
  })

  it('replaces a list only when it changed', () => {
    const previous = 'version: 1\nproxy:\n  domains: [a.com, b.com] # mine\n'
    expect(renderConfigText({ version: 1, proxy: { domains: ['a.com', 'b.com'] } }, previous)).toBe(
      previous,
    )
    expect(renderConfigText({ version: 1, proxy: { domains: ['a.com'] } }, previous)).toBe(
      'version: 1\nproxy:\n  domains: [a.com] # mine\n',
    )
  })

  it('starts over when the previous file does not parse', () => {
    expect(renderConfigText({ version: 1 }, 'version: [')).toMatch(/^# Hangar/)
  })
})

describe('configSchemaWithModules', () => {
  const schema = configSchemaWithModules({
    instruments: z.object({ retention: z.string().default('15d') }),
  })
  it('checks each module section with its own schema, with line numbers', () => {
    const ok = parseConfigText('version: 1\nmodules:\n  instruments: { retention: 30d }\n', schema)
    expect(ok.ok).toBe(true)
    const bad = parseConfigText(
      'version: 1\nmodules:\n  instruments:\n    enabled: true\n    retention: 30\n    colour: red\n',
      schema,
    )
    expect(bad.ok).toBe(false)
    if (bad.ok) return
    expect(bad.problems).toEqual([
      expect.objectContaining({ path: 'modules.instruments.retention', line: 5 }),
      expect.objectContaining({
        path: 'modules.instruments',
        message: 'has no setting "colour"',
      }),
    ])
  })
  it('names the installed modules when one is unknown', () => {
    const bad = parseConfigText('version: 1\nmodules:\n  radar: {}\n', schema)
    expect(!bad.ok && bad.problems[0]).toMatchObject({
      path: 'modules.radar',
      line: 3,
      message: 'is not an installed module (installed: instruments)',
    })
  })
})

describe('a value that starts with *', () => {
  it('is a problem with its line, not a crash', () => {
    const parsed = parseConfigText('version: 1\ndomains: [*.example.com]\n')
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) {
      expect(parsed.problems[0]!.line).toBe(2)
      expect(parsed.problems[0]!.message).toContain('needs quotes')
    }
  })
})

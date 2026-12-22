// The API in-process against a throwaway database: setup, sign-in, sessions, CSRF and origin
// checks, validation, env vars, and webhook signatures. Needs Postgres from the dev stack.
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { catalogApp, contract, imageRepository, imageTag, streams } from '@hangar/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../../src/app.ts'
import { loadConfig } from '../../src/config.ts'
import { createContext } from '../../src/context.ts'
import { runMigrations } from '../../src/db/migrate.ts'
import { createLogger } from '../../src/logger.ts'
import { refreshAddresses } from '../../src/modules/addresses/service.ts'
import { issueSetupCode } from '../../src/modules/auth/service.ts'
import { configSync } from '../../src/core/config/sync.ts'
import { insertQueuedDeployment } from '../../src/modules/deployments/repo.ts'
import { goLive } from '../../src/modules/deployments/service.ts'
import { getEnv } from '../../src/modules/env-vars/service.ts'
import { getProject } from '../../src/modules/projects/repo.ts'
import { recordSweep } from '../../src/modules/radar/store.ts'
import { getSettings, setSettings } from '../../src/modules/settings/repo.ts'
import { getGithubToken, TUNNEL_TOKEN_AAD } from '../../src/modules/settings/secrets.ts'
import { GithubError } from '../../src/platform/github.ts'
import { seedSettings } from '../../src/modules/settings/service.ts'
import { needsAdmin } from '../../src/modules/storage/service.ts'
import { redeemLink } from '../../src/modules/users/service.ts'
import { DEV_DATABASE_URL, devCoreEnv, REPO_ROOT } from './harness.ts'

const TEST_DB = 'hangar_api_test'
const ORIGIN = 'http://localhost:5173'
const HOST = 'localhost:5173'

async function recreateDatabase() {
  const admin = new pg.Client({ connectionString: DEV_DATABASE_URL })
  await admin.connect()
  await admin.query(`drop database if exists ${TEST_DB} with (force)`)
  await admin.query(`create database ${TEST_DB}`)
  await admin.end()
  const url = new URL(DEV_DATABASE_URL)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

// A stand-in for the built dashboard.
const webDir = mkdtempSync(path.join(tmpdir(), 'hangar-api-web-'))
writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>Hangar</title>')
mkdirSync(path.join(webDir, 'assets'))
writeFileSync(path.join(webDir, 'assets', 'app-abc123.js'), 'console.log(1)')

const config = loadConfig({
  ...devCoreEnv(),
  HANGAR_WEB_DIR: webDir,
  DATABASE_URL: await recreateDatabase(),
  HANGAR_DEV_ORIGINS: ORIGIN,
  HANGAR_LAN_IP: '127.0.0.1',
  // Routing for this throwaway instance goes nowhere near the dev stack's Traefik.
  HANGAR_TRAEFIK_DYNAMIC_DIR: mkdtempSync(path.join(tmpdir(), 'hangar-api-test-')),
  HANGAR_STATE_DIR: mkdtempSync(path.join(tmpdir(), 'hangar-api-state-')),
  HANGAR_CONFIG_DIR: mkdtempSync(path.join(tmpdir(), 'hangar-api-config-')),
  HANGAR_MIGRATIONS_DIR: path.join(REPO_ROOT, 'apps/server/drizzle'),
  LOG_LEVEL: 'warn',
})
const { ctx, close } = createContext(config, createLogger({ ...config, logLevel: 'warn' }))
const app = buildApp(ctx)

interface Call {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  url: string
  body?: unknown
  cookie?: string
  csrf?: string
  origin?: string | null
  host?: string
  headers?: Record<string, string>
  /** The client address; sign-in endpoints are rate limited per address. */
  remoteAddress?: string
}

async function call({
  method = 'GET',
  url,
  body,
  cookie,
  csrf,
  origin = ORIGIN,
  host = HOST,
  headers,
  remoteAddress,
}: Call) {
  const response = await app.inject({
    method,
    url,
    payload: body as object | undefined,
    ...(remoteAddress ? { remoteAddress } : {}),
    headers: {
      host,
      ...(origin ? { origin } : {}),
      ...(cookie ? { cookie } : {}),
      ...(csrf ? { 'x-csrf-token': csrf } : {}),
      ...headers,
    },
  })
  const setCookie = response.headers['set-cookie']
  const sessionCookie = [setCookie].flat().find((c) => c?.startsWith('hangar_session='))
  return {
    status: response.statusCode,
    json: () => response.json(),
    text: response.body,
    cookie: sessionCookie?.split(';')[0],
  }
}

/** A local repository with one commit on main; development allows file:// URLs. */
function localRepo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'hangar-api-repo-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir })
  git('init', '--quiet', '-b', 'main')
  writeFileSync(path.join(dir, 'index.html'), 'hi')
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init')
  return `file://${dir}`
}
const repoUrl = localRepo()

let cookie = ''
let csrf = ''

beforeAll(async () => {
  await runMigrations(ctx.db.$client, config.migrationsDir)
  await seedSettings(ctx)
  await app.ready()
})

afterAll(async () => {
  await app.close()
  await close()
})

describe('first-run setup', () => {
  it('reports that setup is needed', async () => {
    expect((await call({ url: '/api/setup/status' })).json()).toEqual({
      needsSetup: true,
      githubSignIn: false,
    })
  })

  it('rejects a wrong boarding pass', async () => {
    await issueSetupCode(ctx)
    const res = await call({
      method: 'POST',
      url: '/api/setup/complete',
      body: { setupCode: 'WRONG-CODE', username: 'admin', password: 'correct horse battery' },
    })
    expect(res.status).toBe(400)
    expect(res.json().error.code).toBe('invalid_setup_code')
  })

  it('rejects a weak password', async () => {
    const res = await call({
      method: 'POST',
      url: '/api/setup/complete',
      body: { setupCode: 'X', username: 'admin', password: 'short' },
    })
    expect(res.status).toBe(400)
    expect(res.json().error.code).toBe('invalid_input')
  })

  it('creates the account with the right code and signs in', async () => {
    const code = (await issueSetupCode(ctx))!
    expect(code).toMatch(/^([0-9A-Z]{4}-){6}[0-9A-Z]{4}$/)
    const res = await call({
      method: 'POST',
      url: '/api/setup/complete',
      // Codes are accepted in any case and without dashes.
      body: {
        setupCode: code.toLowerCase().replaceAll('-', ' '),
        username: 'Admin',
        password: 'correct horse battery',
      },
    })
    expect(res.status).toBe(200)
    expect(res.json().user.username).toBe('admin')
    expect(res.cookie).toBeDefined()
    cookie = res.cookie!
    csrf = res.json().csrfToken
  })

  it('cannot run twice', async () => {
    expect(await issueSetupCode(ctx)).toBeNull()
    expect((await call({ url: '/api/setup/status' })).json()).toEqual({
      needsSetup: false,
      githubSignIn: false,
    })
    const res = await call({
      method: 'POST',
      url: '/api/setup/complete',
      body: { setupCode: 'ANY', username: 'intruder', password: 'correct horse battery' },
    })
    expect(res.status).toBe(409)
  })
})

describe('sessions', () => {
  it('returns the signed-in user', async () => {
    const res = await call({ url: '/api/auth/me', cookie })
    expect(res.json()).toEqual({
      user: { id: expect.any(String), username: 'admin', role: 'admin' },
      csrfToken: csrf,
    })
  })

  it('requires a session', async () => {
    expect((await call({ url: '/api/projects' })).status).toBe(401)
    expect((await call({ url: '/api/projects', cookie: 'hangar_session=forged' })).status).toBe(401)
  })

  it('requires the CSRF token on changes', async () => {
    const body = { vars: {} }
    const missing = await call({ method: 'PATCH', url: '/api/settings', body, cookie })
    expect(missing.status).toBe(403)
    expect(missing.json().error.code).toBe('bad_csrf_token')
    const wrong = await call({
      method: 'PATCH',
      url: '/api/settings',
      body,
      cookie,
      // Random tokens can start with any character, so "x" alone would sometimes be right.
      csrf: (csrf.startsWith('x') ? 'y' : 'x') + csrf.slice(1),
    })
    expect(wrong.status).toBe(403)
  })

  it('refuses changes from other origins, even with a valid session', async () => {
    for (const origin of [null, 'http://blog.127-0-0-1.sslip.io', 'https://evil.example']) {
      const res = await call({
        method: 'PATCH',
        url: '/api/settings',
        body: {},
        cookie,
        csrf,
        origin,
      })
      expect(res.status).toBe(403)
      expect(res.json().error.code).toBe('bad_origin')
    }
  })

  it('serves the API only on Control Tower hostnames', async () => {
    const res = await call({ url: '/api/auth/me', cookie, host: 'blog.127-0-0-1.sslip.io' })
    expect(res.status).toBe(404)
    expect(res.text).toContain("This app isn't running")
    const tower = await call({ url: '/api/auth/me', cookie, host: 'tower.127-0-0-1.sslip.io' })
    expect(tower.status).toBe(200)
  })

  it('refuses the public entrypoint unless the tower is exposed', async () => {
    const res = await call({
      url: '/api/auth/me',
      cookie,
      host: 'tower.127-0-0-1.sslip.io',
      headers: { 'x-hangar-entrypoint': 'public' },
    })
    expect(res.status).toBe(404)
  })

  it('rejects a wrong password with a plain message', async () => {
    const res = await call({
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'admin', password: 'nope nope nope' },
    })
    expect(res.status).toBe(401)
    expect(res.json().error.message).toBe('The username or password is not correct.')
    const unknown = await call({
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'ghost', password: 'nope nope nope' },
    })
    expect(unknown.json().error.message).toBe('The username or password is not correct.')
  })

  it('signs in and out', async () => {
    const login = await call({
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'admin', password: 'correct horse battery' },
    })
    expect(login.status).toBe(200)
    const second = { cookie: login.cookie!, csrf: login.json().csrfToken }
    expect((await call({ method: 'POST', url: '/api/auth/logout', ...second })).status).toBe(200)
    expect((await call({ url: '/api/auth/me', cookie: second.cookie })).status).toBe(401)
    // The first session is unaffected.
    expect((await call({ url: '/api/auth/me', cookie })).status).toBe(200)
  })
})

describe('dashboard layout', () => {
  const widget = { id: 'hangar.cpu', type: 'hangar.cpu', x: 0, y: 0, w: 2, h: 27 }

  it('starts with no saved layout', async () => {
    const res = await call({ url: '/api/me/dashboard', cookie })
    expect(res.json()).toEqual({ layout: null })
  })

  it('saves and returns the layout, keeping fields the grid adds', async () => {
    const layout = [
      { ...widget, collapsed: true, breakpoints: { narrow: { x: 0, y: 0, w: 2, h: 27 } } },
    ]
    const saved = await call({
      method: 'PUT',
      url: '/api/me/dashboard',
      body: { layout },
      cookie,
      csrf,
    })
    expect(saved.status).toBe(200)
    expect((await call({ url: '/api/me/dashboard', cookie })).json()).toEqual({ layout })
  })

  it('rejects malformed and oversized layouts', async () => {
    const put = (layout: unknown) =>
      call({ method: 'PUT', url: '/api/me/dashboard', body: { layout }, cookie, csrf })
    expect((await put([{ ...widget, w: -1 }])).status).toBe(400)
    expect((await put([{ id: 'x' }])).status).toBe(400)
    expect((await put('not a list')).status).toBe(400)
    const huge = [{ ...widget, props: { text: 'x'.repeat(40_000) } }]
    expect((await put(huge)).status).toBe(400)
  })
})

describe('flight stats', () => {
  it('counts the account’s deployments, day by day for two weeks', async () => {
    const res = await call({ url: '/api/stats', cookie })
    expect(res.status).toBe(200)
    const stats = res.json()
    expect(stats.days).toHaveLength(14)
    expect(stats.days.at(-1).date).toBe(new Date().toISOString().slice(0, 10))
    expect(stats).toMatchObject({ deploys7d: expect.any(Number), ready7d: expect.any(Number) })
  })
})

describe('radar (D82)', () => {
  it('is on by default and lists its page', async () => {
    const res = await call({ url: '/api/modules', cookie })
    expect(res.status).toBe(200)
    const radar = res.json().modules.find((m: { id: string }) => m.id === 'radar')
    expect(radar).toMatchObject({ enabled: true, pages: [{ path: '/m/radar' }] })
  })

  it('looks when asked and returns what it found, with what it could not check', async () => {
    const swept = await call({ method: 'POST', url: '/api/m/radar/sweep', cookie, csrf })
    expect(swept.status).toBe(200)
    const overview = swept.json()
    expect(overview).toMatchObject({ findings: expect.any(Array), explainer: false })
    expect(overview.sweeps.posture).toEqual(expect.any(String))
    expect(overview.sweeps.threat).toEqual(expect.any(String))
    // Instruments is off in a fresh hangar, so the anomaly sweep says it could not look.
    expect(overview.gaps.join(' ')).toMatch(/Metrics/)
    const read = await call({ url: '/api/m/radar/overview', cookie })
    expect(read.json().findings).toEqual(overview.findings)
  })

  it('ignores and watches again, and refuses Explain until it is set up', async () => {
    const draft = {
      check: 'refused-burst' as const,
      subject: '203.0.113.7',
      severity: 'low' as const,
      title: 'Many refused requests from 203.0.113.7',
      detail: 'A test finding.',
      steps: [],
      projectId: null,
      fix: null,
    }
    await recordSweep(ctx.db, 'threat', [draft], [])
    const { findings } = (await call({ url: '/api/m/radar/overview', cookie })).json()
    const finding = findings.find((f: { key: string }) => f.key === 'refused-burst:203.0.113.7')
    expect(finding).toMatchObject({ severity: 'low', appName: null, ignoredAt: null })
    const url = `/api/m/radar/findings/${encodeURIComponent(finding.key)}`
    const ignored = await call({
      method: 'PUT',
      url: `${url}/ignored`,
      body: { ignored: true },
      cookie,
      csrf,
    })
    expect(ignored.status).toBe(200)
    const after = ignored.json().findings.find((f: { key: string }) => f.key === finding.key)
    expect(after.ignoredAt).toEqual(expect.any(String))
    const back = await call({
      method: 'PUT',
      url: `${url}/ignored`,
      body: { ignored: false },
      cookie,
      csrf,
    })
    expect(
      back.json().findings.find((f: { key: string }) => f.key === finding.key).ignoredAt,
    ).toBeNull()

    expect((await call({ method: 'POST', url: `${url}/explain`, cookie, csrf })).status).toBe(409)
    const unknown = await call({
      method: 'PUT',
      url: '/api/m/radar/findings/port-open:port:1/ignored',
      body: { ignored: true },
      cookie,
      csrf,
    })
    expect(unknown.status).toBe(404)
  })
})

describe('settings', () => {
  it('never returns secrets', async () => {
    const res = await call({ url: '/api/settings', cookie })
    expect(res.json()).toEqual({
      lanIp: '127.0.0.1',
      lanDomain: '127-0-0-1.sslip.io',
      publicDomains: [],
      defaultDomain: null,
      githubConnected: false,
      tunnelConfigured: false,
      towerUrl: 'http://tower.127-0-0-1.sslip.io',
      memberQuota: { apps: 10, memoryMb: 4096, storageGb: 50 },
      // The dev stack has a made-up Tailscale name with HTTPS (compose.dev.yml), for D57.
      privateUrl: 'https://hangar.test.ts.net',
    })
  })

  it('validates the public domains', async () => {
    const settings = (body: unknown) =>
      call({ method: 'PATCH', url: '/api/settings', body, cookie, csrf })
    expect((await settings({ publicDomains: ['x'] })).status).toBe(400)
    const nested = await settings({ publicDomains: ['example.com', 'apps.example.com'] })
    expect(nested.json().error.code).toBe('nested_domain')
    const saved = await settings({
      publicDomains: ['https://Example.com/', 'other.dev', 'example.com'],
    })
    expect(saved.json()).toMatchObject({
      publicDomains: ['example.com', 'other.dev'],
      defaultDomain: 'example.com',
    })
    expect((await settings({ publicDomains: [] })).json().publicDomains).toEqual([])
  })
})

describe('projects and env vars', () => {
  let projectId = ''

  it.each([
    [{ name: 'tower', repoUrl: 'https://github.com/a/b' }, 'reserved'],
    [{ name: 'Bad Name', repoUrl: 'https://github.com/a/b' }, 'lowercase'],
    [{ name: 'ok', repoUrl: 'http://github.com/a/b' }, 'HTTPS'],
    [{ name: 'ok', repoUrl: 'https://user:pw@github.com/a/b' }, 'HTTPS'],
    [
      { name: 'ok', repoUrl: 'https://github.com/a/b', branch: '--upload-pack=x', deploy: false },
      'branch',
    ],
    [
      {
        name: 'ok',
        repoUrl: 'https://github.com/a/b',
        branch: 'main',
        rootDir: '../etc',
        deploy: false,
      },
      'root directory',
    ],
  ])('rejects %j', async (body, message) => {
    const res = await call({ method: 'POST', url: '/api/projects', body, cookie, csrf })
    expect(res.status).toBe(400)
    expect(res.json().error.message.toLowerCase()).toContain(message.toLowerCase())
  })

  it('checks the branch before saving anything', async () => {
    const res = await call({
      method: 'POST',
      url: '/api/projects',
      body: { name: 'typo', repoUrl, branch: 'mian' },
      cookie,
      csrf,
    })
    expect(res.status).toBe(400)
    expect(res.json().error.message).toContain('"mian" was not found')
    expect((await call({ url: '/api/projects', cookie })).json()).toEqual([])
  })

  it('creates a project without deploying', async () => {
    const res = await call({
      method: 'POST',
      url: '/api/projects',
      body: {
        name: 'blog',
        repoUrl,
        deploy: false,
      },
      cookie,
      csrf,
    })
    expect(res.status, res.text).toBe(200)
    const project = res.json()
    projectId = project.id
    expect(project).toMatchObject({
      name: 'blog',
      triggerMode: 'poll',
      url: 'http://blog.127-0-0-1.sslip.io',
      current: null,
      latest: null,
    })
    expect(project).not.toHaveProperty('webhookSecret')
    const again = await call({
      method: 'POST',
      url: '/api/projects',
      body: {
        name: 'blog',
        repoUrl,
        deploy: false,
      },
      cookie,
      csrf,
    })
    expect(again.status).toBe(409)
  })

  it('chooses public addresses on the owner domains, with name.<default> as the default', async () => {
    const settings = (body: unknown) =>
      call({ method: 'PATCH', url: '/api/settings', body, cookie, csrf })
    const patch = (body: unknown) =>
      call({ method: 'PATCH', url: `/api/projects/${projectId}`, body, cookie, csrf })
    const create = (name: string, extra: object = {}) =>
      call({
        method: 'POST',
        url: '/api/projects',
        body: { name, repoUrl, branch: 'main', deploy: false, ...extra },
        cookie,
        csrf,
      })
    await settings({ publicDomains: ['example.com', 'other.dev'] })

    // No addresses given: public at <name>.<default domain>. An empty list keeps it private.
    const auto = await create('auto')
    expect(auto.json()).toMatchObject({
      hostnames: ['auto.example.com'],
      publicUrls: ['https://auto.example.com'],
      triggerMode: 'webhook',
    })
    expect((await create('quiet', { hostnames: [] })).json().hostnames).toEqual([])

    expect((await patch({ hostnames: ['https://blog.example.com/'] })).json().hostnames).toEqual([
      'blog.example.com',
    ])
    const both = await patch({ hostnames: ['blog.example.com', 'blog.other.dev', 'other.dev'] })
    expect(both.json().hostnames).toEqual(['blog.example.com', 'blog.other.dev', 'other.dev'])

    const notMine = await patch({ hostnames: ['blog.unknown.org'] })
    expect(notMine.status).toBe(400)
    expect(notMine.json().error.message).toContain('not under one of your domains')
    expect((await patch({ hostnames: ['a.b.example.com'] })).json().error.message).toContain(
      'one level',
    )
    expect((await patch({ hostnames: ['tower.example.com'] })).status).toBe(400)
    // hangar. was the public Control Tower before D40; an admin may give it to an app now (D41).
    expect((await create('site', { hostnames: ['hangar.example.com'] })).json().hostnames).toEqual([
      'hangar.example.com',
    ])
    const taken = await patch({ hostnames: ['auto.example.com'] })
    expect(taken.status).toBe(409)
    expect(taken.json().error.message).toContain('already in use by another project')

    // A domain in use cannot be removed.
    const removing = await settings({ publicDomains: ['example.com'] })
    expect(removing.status).toBe(409)
    expect(removing.json().error.message).toContain('blog still uses blog.other.dev')

    // Checks only ever go to the owner's own addresses, and need a tunnel.
    const check = (body: unknown) =>
      call({ method: 'POST', url: '/api/settings/check-address', body, cookie, csrf })
    expect((await check({ hostname: 'evil.internal' })).status).toBe(400)
    expect((await check({ hostname: 'blog.other.dev' })).json().status).toBe('no_tunnel')

    expect((await patch({ hostnames: [] })).json().hostnames).toEqual([])
    for (const name of ['auto', 'quiet']) {
      const project = (await call({ url: '/api/projects', cookie }))
        .json()
        .find((p: { name: string }) => p.name === name)
      await call({ method: 'DELETE', url: `/api/projects/${project.id}`, cookie, csrf })
    }
    await settings({ publicDomains: [] })
  })

  it('keeps a build time limit per app, within bounds', async () => {
    const patch = (buildTimeoutMinutes: unknown) =>
      call({
        method: 'PATCH',
        url: `/api/projects/${projectId}`,
        body: { buildTimeoutMinutes },
        cookie,
        csrf,
      })
    const before = await call({ url: `/api/projects/${projectId}`, cookie })
    expect(before.json().buildTimeoutMinutes).toBe(15)
    for (const bad of [0, 121, 2.5, 'ten']) expect((await patch(bad)).status).toBe(400)
    expect((await patch(0)).json().error.message).toContain('from 1 to 120')
    const raised = await patch(45)
    expect(raised.status).toBe(200)
    expect(raised.json().buildTimeoutMinutes).toBe(45)
  })

  it('stores env vars encrypted and lists only keys', async () => {
    const put = await call({
      method: 'PUT',
      url: `/api/projects/${projectId}/env`,
      body: { vars: { API_KEY: 's3cret', DEBUG: '1' } },
      cookie,
      csrf,
    })
    expect(put.json()).toEqual({ keys: ['API_KEY', 'DEBUG'] })
    expect((await call({ url: `/api/projects/${projectId}/env`, cookie })).json()).toEqual({
      keys: ['API_KEY', 'DEBUG'],
    })
    const reveal = await call({ url: `/api/projects/${projectId}/env/API_KEY/reveal`, cookie })
    expect(reveal.json()).toEqual({ key: 'API_KEY', value: 's3cret' })
    const { rows } = await ctx.db.$client.query('select value_encrypted from env_vars')
    expect(
      rows.every((r: { value_encrypted: string }) => r.value_encrypted.startsWith('v1.')),
    ).toBe(true)
    expect(JSON.stringify(rows)).not.toContain('s3cret')
    const bad = await call({
      method: 'PUT',
      url: `/api/projects/${projectId}/env`,
      body: { vars: { 'BAD-KEY': 'x' } },
      cookie,
      csrf,
    })
    expect(bad.status).toBe(400)
  })

  it('returns 404 for unknown and malformed IDs', async () => {
    expect(
      (await call({ url: '/api/projects/0190a0a0-0000-7000-8000-000000000000', cookie })).status,
    ).toBe(404)
    expect((await call({ url: '/api/projects/not-a-uuid', cookie })).status).toBe(400)
  })

  it('verifies webhook signatures before doing anything', async () => {
    const webhook = (await call({ url: `/api/projects/${projectId}/webhook`, cookie })).json()
    expect(webhook.secret).toMatch(/^[0-9a-f]{64}$/)
    const payload = JSON.stringify({ ref: 'refs/heads/main', after: 'a'.repeat(40) })
    const sign = (secret: string) =>
      `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`
    const post = (signature: string, event = 'push') =>
      app.inject({
        method: 'POST',
        url: `/api/webhooks/github/${projectId}`,
        payload,
        headers: {
          host: 'hooks.example.com',
          'x-hangar-entrypoint': 'public',
          'content-type': 'application/json',
          'x-github-event': event,
          'x-hub-signature-256': signature,
        },
      })
    expect((await post(sign('wrong'))).statusCode).toBe(401)
    expect((await post(sign(webhook.secret), 'ping')).statusCode).toBe(200)
    // Signed correctly, but the project polls instead of using webhooks.
    const ignored = await post(sign(webhook.secret))
    expect(ignored.statusCode).toBe(202)
    expect(ignored.json()).toHaveProperty('ignored')
  })

  it('fixes a known log warning by setting its env var and deploying', async () => {
    const fix = (advice: string) =>
      call({
        method: 'POST',
        url: `/api/projects/${projectId}/log-fixes/${advice}`,
        cookie,
        csrf,
      })
    expect((await fix('made-up')).status).toBe(404)
    expect((await fix('Not_Valid')).status).toBe(400)
    const res = await fix('nuxt-trust-proxy')
    expect(res.status, res.text).toBe(200)
    expect(res.json()).toMatchObject({ trigger: 'manual' })
    expect((await call({ url: `/api/projects/${projectId}/env`, cookie })).json()).toEqual({
      keys: expect.arrayContaining(['API_KEY', 'DEBUG', 'NUXT_TRUST_PROXY']),
    })
    const value = await call({
      url: `/api/projects/${projectId}/env/NUXT_TRUST_PROXY/reveal`,
      cookie,
    })
    expect(value.json()).toEqual({ key: 'NUXT_TRUST_PROXY', value: 'true' })
  })

  it('deletes the project', async () => {
    expect(
      (await call({ method: 'DELETE', url: `/api/projects/${projectId}`, cookie, csrf })).status,
    ).toBe(200)
    expect((await call({ url: `/api/projects/${projectId}`, cookie })).status).toBe(404)
  })
})

describe('hangar.yml follows the worker (D76)', () => {
  it('is written again when a deploy by hand starts a stopped app', async () => {
    const created = await call({
      method: 'POST',
      url: '/api/projects',
      body: { name: 'parked-app', repoUrl, deploy: false, hostnames: [] },
      cookie,
      csrf,
    })
    const id: string = created.json().id
    await ctx.db.execute(`update projects set desired_state = 'stopped' where id = '${id}'`)
    const { deployment } = await insertQueuedDeployment(ctx.db, {
      projectId: id,
      commitSha: 'b'.repeat(40),
      branch: 'main',
      trigger: 'manual',
    })
    await ctx.db.execute(
      `update deployments set status = 'deploying' where id = '${deployment.id}'`,
    )

    const sync = configSync(ctx)
    const scheduled = vi.spyOn(sync, 'scheduleExport').mockImplementation(() => {})
    try {
      expect(await goLive(ctx, { ...deployment, status: 'deploying' })).toBe('live')
      expect((await getProject(ctx.db, id))?.desiredState).toBe('running')
      expect(scheduled).toHaveBeenCalled()
    } finally {
      scheduled.mockRestore()
    }
    await call({ method: 'DELETE', url: `/api/projects/${id}`, cookie, csrf })
  })
})

describe('hangar.yml in Settings → Configuration', () => {
  it('reads, checks, saves and lists the file without a terminal', async () => {
    await configSync(ctx).exportNow()
    const file = (await call({ url: '/api/config', cookie })).json()
    expect(file).toMatchObject({ available: true, pending: false })
    expect(file.text).toContain('version:')

    const broken = await call({
      method: 'POST',
      url: '/api/config/check',
      body: { text: `${file.text}\nnot valid: [` },
      cookie,
      csrf,
    })
    expect(broken.json().problems.length).toBeGreaterThan(0)

    const same = await call({
      method: 'POST',
      url: '/api/config/check',
      body: { text: file.text },
      cookie,
      csrf,
    })
    // Unchanged text changes nothing. Apps made earlier in this file build from a local test
    // repository that the file's rules would refuse, so the text may come back with problems
    // here; on a real server every repository is an https:// address.
    const unchanged = same.json()
    expect(unchanged.changes).toEqual([])
    expect(unchanged.problems.every((p: { path: string }) => p.path.endsWith('source.repo'))).toBe(
      true,
    )
    const clean = unchanged.problems.length === 0

    const stale = await call({
      method: 'PUT',
      url: '/api/config',
      body: { text: file.text, hash: 'not-the-hash' },
      cookie,
      csrf,
    })
    expect(stale.status).toBe(409)
    expect(stale.json().error.code).toBe('config_changed')

    const refused = await call({
      method: 'PUT',
      url: '/api/config',
      body: { text: 'version: [', hash: file.hash },
      cookie,
      csrf,
    })
    expect(refused.json()).toMatchObject({ ok: false })
    // A text with problems is never written.
    expect((await call({ url: '/api/config', cookie })).json().hash).toBe(file.hash)

    const saved = await call({
      method: 'PUT',
      url: '/api/config',
      body: { text: file.text, hash: file.hash },
      cookie,
      csrf,
    })
    expect(saved.json()).toMatchObject(
      clean ? { ok: true, changes: [], failures: [] } : { ok: false },
    )

    const history = (await call({ url: '/api/config/history', cookie })).json()
    expect(history.revisions.length).toBeGreaterThan(0)
  })
})

describe('accounts', () => {
  const PASSWORD = 'a long enough password'
  const ADMIN_PASSWORD = 'correct horse battery'
  let member = { cookie: '', csrf: '', id: '' }
  let adminProject = ''
  let adminDeployment = ''

  const invite = async (body: object = {}) =>
    (await call({ method: 'POST', url: '/api/invites', body, cookie, csrf })).json().token as string

  async function join(token: string, username: string, password = PASSWORD) {
    const res = await call({
      method: 'POST',
      url: '/api/auth/link/redeem',
      body: { token, username, password },
    })
    const body = res.json()
    return { res, cookie: res.cookie ?? '', csrf: body.csrfToken as string, id: body.user?.id }
  }

  it('has no way to sign up without an invite', async () => {
    const res = await join('made-up-token', 'stranger')
    expect(res.res.status).toBe(400)
    expect(res.res.json().error.code).toBe('invalid_link')
  })

  it('creates a member from a one-time invite', async () => {
    const token = await invite({ label: 'for a friend' })
    const open = (await call({ url: '/api/invites', cookie })).json()
    expect(open).toHaveLength(1)
    // The list never holds the link itself: only its hash is stored.
    expect(JSON.stringify(open)).not.toContain(token)
    expect(
      (await call({ method: 'POST', url: '/api/auth/link/check', body: { token } })).json(),
    ).toEqual({ valid: true, kind: 'invite', username: null })

    const joined = await join(token, 'member')
    expect(joined.res.status).toBe(200)
    expect(joined.res.json().user.role).toBe('member')
    member = { cookie: joined.cookie, csrf: joined.csrf, id: joined.id }

    expect((await join(token, 'second')).res.json().error.code).toBe('invalid_link')
    expect((await call({ url: '/api/invites', cookie })).json()).toHaveLength(0)
  })

  it('keeps an invite usable when the username is taken, and honours its role', async () => {
    const token = await invite({ role: 'admin' })
    expect((await join(token, 'member')).res.status).toBe(409)
    const second = await join(token, 'second-admin')
    expect(second.res.json().user.role).toBe('admin')
    await call({
      method: 'DELETE',
      url: `/api/users/${second.id}`,
      cookie,
      csrf,
    })
  })

  it('refuses expired and revoked invites', async () => {
    const revoked = await invite()
    const [open] = (await call({ url: '/api/invites', cookie })).json()
    await call({ method: 'DELETE', url: `/api/invites/${open.id}`, cookie, csrf })
    expect((await join(revoked, 'revoked')).res.status).toBe(400)

    const expired = await invite()
    await ctx.db.execute(`update access_links set expires_at = now() - interval '1 minute'`)
    expect((await join(expired, 'expired')).res.status).toBe(400)
  })

  it('stores passwords with strong argon2id settings', async () => {
    const { rows } = await ctx.db.execute(`select password_hash from users where username='member'`)
    expect(String(rows[0]!.password_hash)).toContain('$argon2id$')
    expect(String(rows[0]!.password_hash)).toContain('m=19456,t=2,p=1')
  })

  it('hides every project and deployment of another account behind the same 404', async () => {
    const created = await call({
      method: 'POST',
      url: '/api/projects',
      body: { name: 'admins-app', repoUrl, deploy: false, hostnames: [] },
      cookie,
      csrf,
    })
    adminProject = created.json().id
    const { deployment } = await insertQueuedDeployment(ctx.db, {
      projectId: adminProject,
      commitSha: 'a'.repeat(40),
      branch: 'main',
      trigger: 'manual',
    })
    adminDeployment = deployment.id

    // A body and path values valid for every endpoint here, so each answer is about ownership
    // and not the request's shape.
    const someId = '01a26684-69aa-7e00-8610-d08a749be8d2'
    const body = {
      hostnames: [],
      vars: {},
      name: 'x',
      token: 'x'.repeat(20),
      kind: 'postgres',
      command: 'true',
      schedule: '0 3 * * *',
      timezone: 'UTC',
      passphrase: 'a long enough passphrase',
      runId: someId,
      teamId: null,
    }
    const values: Record<string, string> = {
      key: 'KEY',
      kind: 'postgres',
      jobId: someId,
      runId: someId,
    }
    const scoped = [
      ...Object.values(contract).filter((e) => e.access === 'session' && e.path.includes(':id')),
      { method: 'GET', path: streams.runtimeLogs },
      { method: 'GET', path: streams.deploymentLogs },
    ]
    expect(scoped.length).toBeGreaterThan(15)
    for (const endpoint of scoped) {
      const id = endpoint.path.includes('/deployments/') ? adminDeployment : adminProject
      const res = await call({
        method: endpoint.method as 'GET',
        url: endpoint.path.replace(/:(\w+)/g, (_, name: string) =>
          name === 'id' ? id : values[name]!,
        ),
        ...(endpoint.method === 'GET' ? {} : { body }),
        cookie: member.cookie,
        csrf: member.csrf,
      })
      expect([endpoint.path, res.status]).toEqual([endpoint.path, 404])
    }
    expect((await call({ url: '/api/projects', cookie: member.cookie })).json()).toEqual([])
    // Still there, untouched, for its owner.
    expect((await call({ url: `/api/projects/${adminProject}`, cookie })).status).toBe(200)
  })

  it('shares an app with a team, keeping delete, move and the team choice for its owner (D85)', async () => {
    const people = (await call({ url: '/api/users', cookie })).json() as {
      id: string
      username: string
      role: string
    }[]
    const adminId = people.find((p) => p.role === 'admin')!.id
    const made = await call({
      method: 'POST',
      url: '/api/teams',
      body: { name: 'Family', memberIds: [adminId, member.id] },
      cookie,
      csrf,
    })
    expect(made.status).toBe(200)
    const team = made.json()
    expect(team.members.map((m: { username: string }) => m.username).sort()).toEqual(
      ['member', people.find((p) => p.role === 'admin')!.username].sort(),
    )
    expect(
      (
        await call({
          method: 'POST',
          url: '/api/teams',
          body: { name: 'Family' },
          cookie,
          csrf,
        })
      ).json().error.code,
    ).toBe('team_name_taken')
    expect((await call({ url: '/api/me/teams', cookie: member.cookie })).json()).toEqual([
      { id: team.id, name: 'Family' },
    ])

    const shared = await call({
      method: 'PUT',
      url: `/api/projects/${adminProject}/team`,
      body: { teamId: team.id },
      cookie,
      csrf,
    })
    expect(shared.json().team).toEqual({ id: team.id, name: 'Family' })

    // The teammate sees it, with whose it is, and can use it.
    const theirs = (await call({ url: '/api/projects', cookie: member.cookie })).json()
    expect(theirs.map((p: { name: string }) => p.name)).toEqual(['admins-app'])
    expect(theirs[0].owner.id).toBe(adminId)
    expect(
      (await call({ url: `/api/deployments/${adminDeployment}`, cookie: member.cookie })).status,
    ).toBe(200)
    expect(
      (await call({ url: `/api/projects/${adminProject}/env`, cookie: member.cookie })).status,
    ).toBe(200)
    // But only the owner deletes it, moves it or chooses its team.
    const asMember = { cookie: member.cookie, csrf: member.csrf }
    const refused = await call({
      method: 'DELETE',
      url: `/api/projects/${adminProject}`,
      ...asMember,
    })
    expect([refused.status, refused.json().error.code]).toEqual([403, 'not_owner'])
    const exported = await call({
      method: 'POST',
      url: `/api/projects/${adminProject}/export`,
      body: { passphrase: 'a long enough passphrase' },
      ...asMember,
    })
    expect(exported.status).toBe(403)
    const unshare = await call({
      method: 'PUT',
      url: `/api/projects/${adminProject}/team`,
      body: { teamId: null },
      ...asMember,
    })
    expect(unshare.json().error.code).toBe('not_owner')

    // Off the team, the app is out of reach again, behind the same 404 as any other.
    await call({
      method: 'PUT',
      url: `/api/teams/${team.id}`,
      body: { name: 'Family', memberIds: [adminId] },
      cookie,
      csrf,
    })
    expect(
      (await call({ url: `/api/projects/${adminProject}`, cookie: member.cookie })).status,
    ).toBe(404)
    expect((await call({ url: '/api/projects', cookie: member.cookie })).json()).toEqual([])

    // An owner can only share with a team they are on.
    const other = (
      await call({
        method: 'POST',
        url: '/api/teams',
        body: { name: 'Others', memberIds: [member.id] },
        cookie,
        csrf,
      })
    ).json()
    const notOn = await call({
      method: 'PUT',
      url: `/api/projects/${adminProject}/team`,
      body: { teamId: other.id },
      cookie,
      csrf,
    })
    expect(notOn.json().error.code).toBe('not_on_team')

    // Deleting a team unshares its apps and deletes nothing else.
    for (const id of [team.id, other.id]) {
      expect((await call({ method: 'DELETE', url: `/api/teams/${id}`, cookie, csrf })).status).toBe(
        200,
      )
    }
    const after = (await call({ url: `/api/projects/${adminProject}`, cookie })).json()
    expect(after.team).toBeNull()
  })

  it('keeps every admin endpoint from members', async () => {
    const admin = Object.values(contract).filter((e) => e.access === 'admin')
    expect(admin.length).toBeGreaterThan(8)
    // A module that is off answers 404 to everyone, so its gate only shows while it is on.
    const modules = async (enabled: boolean) => {
      for (const id of ['cluster', 'mcp']) {
        const url = `/api/modules/${id}`
        expect((await call({ method: 'PUT', url, body: { enabled }, cookie, csrf })).status).toBe(
          200,
        )
      }
    }
    await modules(true)
    for (const endpoint of admin) {
      const res = await call({
        method: endpoint.method as 'GET',
        url: endpoint.path.replace(':id', member.id),
        ...(endpoint.method === 'GET' ? {} : { body: {} }),
        cookie: member.cookie,
        csrf: member.csrf,
      })
      expect([endpoint.path, res.status]).toEqual([endpoint.path, 403])
    }
    await modules(false)
  })

  it('takes reports from an added computer and from nobody else (D90)', async () => {
    const send = (method: 'PUT' | 'POST', url: string, body: object) =>
      call({ method, url, body, cookie, csrf })
    await send('PUT', '/api/modules/cluster', { enabled: true })
    const added = await send('POST', '/api/m/cluster/computers', { name: 'gaming-pc' })
    expect(added.status).toBe(200)
    const key = String(added.json().command).split(' ').at(-1)
    const report = (authorization: string) =>
      call({
        method: 'POST',
        url: '/api/m/cluster/agent/report',
        headers: { authorization },
        body: {
          idleSeconds: 5,
          signedIn: true,
          fullScreen: false,
          signedInAt: null,
          cores: 32,
          memoryGb: 27,
          gpu: null,
          joined: true,
        },
      })
    expect((await report('Bearer not-the-key-of-any-computer')).status).toBe(401)
    expect((await report(`Bearer ${key}`)).json()).toMatchObject({
      state: 'in_use',
      keepAwake: false,
    })

    const tooBig = await send('POST', '/api/m/cluster/jobs', {
      name: 'big',
      image: 'alpine:3',
      memoryGb: 64,
    })
    expect(tooBig.json().error.code).toBe('too_big')
    const queued = await send('POST', '/api/m/cluster/jobs', { name: 'ok', image: 'alpine:3' })
    expect(queued.json().jobs[0]).toMatchObject({ name: 'ok', status: 'waiting' })
    await send('PUT', '/api/modules/cluster', { enabled: false })
  })

  it('does not show one account another account deployments on the live stream', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' })
    const { port } = app.server.address() as { port: number }
    const firstEvent = (sessionCookie: string) =>
      new Promise<string>((resolve, reject) => {
        const req = request(
          { port, path: '/api/events', headers: { host: HOST, cookie: sessionCookie } },
          (res) => {
            let text = ''
            res.on('data', (chunk) => {
              text += chunk
              if (text.includes('event: snapshot')) {
                req.destroy()
                resolve(text)
              }
            })
          },
        )
        req.on('error', reject)
        req.end()
      })
    expect(await firstEvent(cookie)).toContain(adminDeployment)
    expect(await firstEvent(member.cookie)).not.toContain(adminDeployment)
  })

  it('gives each account its own GitHub token', async () => {
    const { rows } = await ctx.db.execute(`select id from users where username = 'admin'`)
    const adminId = String(rows[0]!.id)
    await ctx.db.execute(
      `update users set github_token = '${ctx.crypto.seal('admin-token', `user:${adminId}:githubToken`)}' where id = '${adminId}'`,
    )
    expect(await getGithubToken(ctx, adminId)).toBe('admin-token')
    expect(await getGithubToken(ctx, member.id)).toBeNull()
    expect((await call({ url: '/api/settings', cookie })).json().githubConnected).toBe(true)
    const theirs = await call({ url: '/api/settings', cookie: member.cookie })
    expect(theirs.json().githubConnected).toBe(false)
    expect((await call({ url: '/api/github/repos', cookie: member.cookie })).status).toBe(409)
  })

  it('moves the old shared GitHub token to the first admin on start', async () => {
    const { rows } = await ctx.db.execute(`select id from users where username = 'admin'`)
    await setSettings(ctx.db, { githubToken: ctx.crypto.seal('shared', 'setting:githubToken') })
    await seedSettings(ctx)
    expect(await getGithubToken(ctx, String(rows[0]!.id))).toBe('shared')
    expect(await getGithubToken(ctx, member.id)).toBeNull()
    expect((await getSettings(ctx.db)).githubToken).toBeNull()
  })

  it('keeps project limits and addresses on members', async () => {
    await setSettings(ctx.db, { publicDomains: ['example.com'] })
    const create = (body: object) =>
      call({
        method: 'POST',
        url: '/api/projects',
        body: { name: 'mine', repoUrl, deploy: false, ...body },
        cookie: member.cookie,
        csrf: member.csrf,
      })
    expect((await create({ hostnames: ['example.com'] })).status).toBe(400)
    expect((await create({ hostnames: ['www.example.com'] })).status).toBe(400)
    const internal = await create({ repoUrl: 'https://hangar-db/repo', hostnames: [] })
    expect(internal.status).toBe(400)
    const mine = await create({ hostnames: ['mine.example.com'] })
    expect(mine.status).toBe(200)
    // A taken address says nothing about who has it.
    const taken = await call({
      method: 'PATCH',
      url: `/api/projects/${adminProject}`,
      body: { hostnames: ['mine.example.com'] },
      cookie,
      csrf,
    })
    expect(taken.status).toBe(409)
    expect(taken.json().error.message).not.toContain('mine.example.com is already used by mine')
  })

  it('shows what a real request to an address found, and pushes nothing it did not see', async () => {
    const [mine] = (await call({ url: '/api/projects', cookie: member.cookie })).json()
    expect(mine.addresses[0].status).toBe('checking')
    await ctx.db.execute(`update projects set desired_state = 'stopped' where id = '${mine.id}'`)
    await refreshAddresses(ctx, mine.id)
    const stopped = (await call({ url: `/api/projects/${mine.id}`, cookie: member.cookie })).json()
    // Nothing is deployed, so no request is needed to know the app cannot answer.
    expect(stopped.addresses[0]).toMatchObject({ status: 'not_running', lastLiveAt: null })

    await ctx.db.execute(
      `update projects set desired_state = 'running', current_deployment_id = '${adminDeployment}' where id = '${mine.id}'`,
    )
    await setSettings(ctx.db, {
      cloudflareTunnelToken: ctx.crypto.seal('tunnel-token', TUNNEL_TOKEN_AAD),
    })
    let appStatus = 200
    const fetchStub = vi.fn(async (input: string) => {
      const url = new URL(input)
      if (url.pathname.startsWith('/.well-known/hangar-check/')) {
        // Answered by core's own handler, as Cloudflare and the tunnel would deliver it.
        const res = await app.inject({
          url: url.pathname,
          headers: { host: url.host, 'x-hangar-entrypoint': 'public' },
        })
        return new Response(res.body, { status: res.statusCode })
      }
      return new Response('app', { status: appStatus })
    })
    vi.stubGlobal('fetch', fetchStub)
    try {
      const statusAfter = async () => {
        await refreshAddresses(ctx, mine.id)
        return (await call({ url: `/api/projects/${mine.id}`, cookie: member.cookie })).json()
          .addresses[0]
      }
      const live = await statusAfter()
      expect(live.status).toBe('live')
      expect(live.lastLiveAt).not.toBeNull()
      expect(fetchStub).toHaveBeenCalledTimes(2)

      appStatus = 502
      const down = await statusAfter()
      expect(down.status).toBe('app_down')
      expect(down.lastLiveAt).toBe(live.lastLiveAt)

      fetchStub.mockImplementation(async () => new Response('another server', { status: 200 }))
      expect((await statusAfter()).status).toBe('elsewhere')

      fetchStub.mockImplementation(async () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })
      })
      expect((await statusAfter()).status).toBe('unreachable')
    } finally {
      vi.unstubAllGlobals()
      await setSettings(ctx.db, { cloudflareTunnelToken: null })
      await ctx.db.execute(
        `update projects set current_deployment_id = null where id = '${mine.id}'`,
      )
    }
  })

  it('changes a password only with the current one, ending other sessions', async () => {
    const other = await call({
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'member', password: PASSWORD },
    })
    const change = (currentPassword: string) =>
      call({
        method: 'POST',
        url: '/api/me/password',
        body: { currentPassword, newPassword: 'a different long password' },
        cookie: member.cookie,
        csrf: member.csrf,
      })
    expect((await change('wrong')).status).toBe(400)
    const changed = await change(PASSWORD)
    expect(changed.status).toBe(200)
    expect((await call({ url: '/api/auth/me', cookie: other.cookie })).status).toBe(401)
    expect((await call({ url: '/api/auth/me', cookie: member.cookie })).status).toBe(401)
    member.cookie = changed.cookie!
    member.csrf = changed.json().csrfToken
    expect((await call({ url: '/api/auth/me', cookie: member.cookie })).status).toBe(200)
  })

  it('resets a password from an admin link, once, and signs the account out', async () => {
    const link = await call({
      method: 'POST',
      url: `/api/users/${member.id}/reset-link`,
      cookie,
      csrf,
    })
    const { token } = link.json()
    expect(
      (await call({ method: 'POST', url: '/api/auth/link/check', body: { token } })).json(),
    ).toEqual({ valid: true, kind: 'reset', username: 'member' })
    const redeem = () =>
      call({
        method: 'POST',
        url: '/api/auth/link/redeem',
        body: { token, password: PASSWORD },
      })
    const reset = await redeem()
    expect(reset.status).toBe(200)
    expect((await call({ url: '/api/auth/me', cookie: member.cookie })).status).toBe(401)
    expect((await redeem()).status).toBe(400)
    member.cookie = reset.cookie!
    member.csrf = reset.json().csrfToken
  })

  it('always keeps an admin', async () => {
    const { rows } = await ctx.db.execute(`select id from users where username = 'admin'`)
    const adminId = String(rows[0]!.id)
    const demote = await call({
      method: 'PATCH',
      url: `/api/users/${adminId}`,
      body: { role: 'member' },
      cookie,
      csrf,
    })
    expect(demote.json().error.code).toBe('last_admin')
    const self = await call({ method: 'DELETE', url: `/api/users/${adminId}`, cookie, csrf })
    expect(self.json().error.code).toBe('cannot_delete_self')
    const own = await call({
      method: 'POST',
      url: '/api/me/delete',
      body: { confirm: 'admin' },
      cookie,
      csrf,
    })
    expect(own.json().error.code).toBe('last_admin')
  })

  it('lets people delete their own account', async () => {
    const token = await invite()
    // From its own address: this suite has used up the sign-in limit for the default one.
    const joined = await call({
      method: 'POST',
      url: '/api/auth/link/redeem',
      body: { token, username: 'leaving', password: PASSWORD },
      remoteAddress: '10.9.9.9',
    })
    const leaving = { cookie: joined.cookie!, csrf: joined.json().csrfToken as string }
    const remove = (confirm: string) =>
      call({ method: 'POST', url: '/api/me/delete', body: { confirm }, ...leaving })

    expect((await remove('leavin')).json().error.code).toBe('confirm_mismatch')
    expect((await remove('leaving')).status).toBe(200)
    expect((await call({ url: '/api/auth/me', cookie: leaving.cookie })).status).toBe(401)
    const { rows } = await ctx.db.execute(
      `select count(*)::int as n from users where username = 'leaving'`,
    )
    expect(rows[0]!.n).toBe(0)
  })

  it('cancels the links of a demoted admin, so they cannot buy their way back', async () => {
    const second = await join(await invite({ role: 'admin' }), 'temporary-admin')
    const asSecond = { cookie: second.cookie, csrf: second.csrf }
    const heldInvite = await call({
      method: 'POST',
      url: '/api/invites',
      body: { role: 'admin' },
      ...asSecond,
    })
    const heldReset = await call({
      method: 'POST',
      url: `/api/users/${member.id}/reset-link`,
      ...asSecond,
    })
    await call({
      method: 'PATCH',
      url: `/api/users/${second.id}`,
      body: { role: 'member' },
      cookie,
      csrf,
    })
    // Directly, not over HTTP: this suite has used up the route's per-minute limit by now.
    const redeem = (token: string, username?: string) =>
      redeemLink(ctx, { token, username, password: PASSWORD })
    await expect(redeem(heldInvite.json().token, 'way-back')).rejects.toThrow('expired')
    await expect(redeem(heldReset.json().token)).rejects.toThrow('expired')
    await call({ method: 'DELETE', url: `/api/users/${second.id}`, cookie, csrf })
  })

  it('applies a role change at once', async () => {
    const promote = (role: string) =>
      call({ method: 'PATCH', url: `/api/users/${member.id}`, body: { role }, cookie, csrf })
    expect((await promote('admin')).json().role).toBe('admin')
    expect((await call({ url: '/api/users', cookie: member.cookie })).status).toBe(200)
    await promote('member')
    expect((await call({ url: '/api/users', cookie: member.cookie })).status).toBe(403)
  })

  it('removes an account with its projects and sessions', async () => {
    const before = (await call({ url: '/api/users', cookie })).json()
    expect(before.find((u: { id: string }) => u.id === member.id).projectCount).toBe(1)
    const removed = await call({ method: 'DELETE', url: `/api/users/${member.id}`, cookie, csrf })
    expect(removed.status).toBe(200)
    expect((await call({ url: '/api/auth/me', cookie: member.cookie })).status).toBe(401)
    const { rows } = await ctx.db.execute(
      `select count(*)::int as n from projects where name='mine'`,
    )
    expect(rows[0]!.n).toBe(0)
    await setSettings(ctx.db, { publicDomains: [] })
    await call({ method: 'DELETE', url: `/api/projects/${adminProject}`, cookie, csrf })
  })

  it('uses a Secure __Host- cookie for HTTPS through tailscale serve (D40)', async () => {
    const headers = {
      host: HOST,
      origin: ORIGIN,
      'x-hangar-entrypoint': 'private',
      'content-type': 'application/json',
    }
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers,
      payload: { username: 'admin', password: ADMIN_PASSWORD },
      remoteAddress: '10.9.9.10',
    })
    expect(login.statusCode).toBe(200)
    const cookieHeader = String([login.headers['set-cookie']].flat()[0])
    expect(cookieHeader).toMatch(/^__Host-hangar_session=/)
    expect(cookieHeader).toContain('Secure')
    expect(login.headers['strict-transport-security']).toBeDefined()
  })

  it('never answers the Control Tower on the public entrypoint (D40)', async () => {
    await setSettings(ctx.db, { publicDomains: ['example.com'] })
    await new Promise((resolve) => setTimeout(resolve, 5_100)) // the access policy cache
    for (const host of ['hangar.example.com', 'tower.127-0-0-1.sslip.io']) {
      const login = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: {
          host,
          origin: `https://${host}`,
          'x-hangar-entrypoint': 'public',
          'content-type': 'application/json',
        },
        payload: { username: 'admin', password: ADMIN_PASSWORD },
      })
      expect(login.statusCode).toBe(404)
    }
    await setSettings(ctx.db, { publicDomains: [] })
  })
  describe('apps, storage, and libraries (D42)', () => {
    // A folder on the Docker host, and a link to it, made by a throwaway container.
    const root = `/srv/hangar-it-${Date.now().toString(36)}`
    const image = execFileSync('docker', ['inspect', 'hangar-core', '--format', '{{.Image}}'])
      .toString()
      .trim()
    const onHost = (script: string) =>
      execFileSync('docker', [
        'run',
        '--rm',
        '--entrypoint',
        'sh',
        '-v',
        '/srv:/srv',
        image,
        '-c',
        script,
      ])
    // Docker Desktop (macOS, Windows) does not let containers bind the computer's own folders,
    // so library folders are checked only where Docker runs natively, as on a Hangar server.
    const desktop = execFileSync('docker', ['info', '--format', '{{.OperatingSystem}}'])
      .toString()
      .includes('Docker Desktop')
    beforeAll(() => {
      if (!desktop) {
        onHost(`mkdir -p ${root}/movies ${root}/drive/inside && ln -s ${root}/movies ${root}/link`)
      }
    })
    afterAll(() => {
      if (!desktop) onHost(`rm -rf ${root}`)
    })

    const admin = (method: Call['method'], url: string, body?: unknown) =>
      call({ method, url, body, cookie, csrf })
    // A member of its own: earlier tests sign the first one out.
    let pupil = { cookie: '', csrf: '', id: '' }
    beforeAll(async () => {
      // From an address of its own: sign-up is rate limited per address.
      const res = await call({
        method: 'POST',
        url: '/api/auth/link/redeem',
        body: {
          token: await invite(),
          username: `pupil-${Date.now().toString(36)}`,
          password: PASSWORD,
        },
        remoteAddress: '10.42.0.7',
      })
      pupil = { cookie: res.cookie ?? '', csrf: res.json().csrfToken, id: res.json().user.id }
    })
    const asMember = (method: Call['method'], url: string, body?: unknown) =>
      call({ method, url, body, cookie: pupil.cookie, csrf: pupil.csrf })
    let libraryId = ''

    it('refuses system folders before looking at the computer', async () => {
      const add = (path: string) => admin('POST', '/api/libraries', { name: 'Movies', path })
      expect((await add('/etc')).json().error.message).toContain('system folder')
      expect((await add('/home/someone')).json().error.message).toContain('too broad')
      expect((await add('/srv/../etc')).status).toBe(400)
      expect((await add('/srv/media$(id)')).status).toBe(400)
    })

    it('installs an app from an image, private by default, and refuses bad images', async () => {
      const install = (body: object) =>
        admin('POST', '/api/apps', {
          name: 'kuma',
          image: 'louislam/uptime-kuma:2',
          deploy: false,
          ...body,
        })
      expect((await install({ image: 'Not An Image' })).status).toBe(400)
      expect((await install({ image: 'nginx; rm -rf /' })).status).toBe(400)
      expect((await install({ volumes: [{ name: 'proc', mountPath: '/proc' }] })).status).toBe(400)
      const kuma = await install({ volumes: [{ name: 'data', mountPath: '/app/data' }] })
      expect(kuma.status).toBe(200)
      expect(kuma.json()).toMatchObject({
        kind: 'image',
        strategy: 'recreate',
        triggerMode: 'manual',
        hostnames: [],
        repoUrl: '',
      })
      expect(
        (await admin('PATCH', `/api/projects/${kuma.json().id}`, { image: 'BAD' })).status,
      ).toBe(400)
      expect((await admin('DELETE', `/api/projects/${kuma.json().id}`)).status).toBe(200)
    })

    it('keeps libraries and published images to admins', async () => {
      expect((await asMember('GET', '/api/libraries')).status).toBe(403)
      expect(
        (await asMember('POST', '/api/libraries', { name: 'x', path: `${root}/movies` })).status,
      ).toBe(403)
      const app = await asMember('POST', '/api/apps', {
        name: 'sneaky',
        image: 'nginx:1.29',
        deploy: false,
      })
      expect(app.status).toBe(403)
      expect((await asMember('GET', '/api/storage')).status).toBe(403)
    })

    it('installs catalog templates from the server copy, standard ones for members (D43)', async () => {
      const install = (id: string, body: object) =>
        asMember('POST', `/api/catalog/${id}/install`, { deploy: false, ...body })
      const kumaTemplate = catalogApp('uptime-kuma')!
      // Whatever else the request says, the template decides what runs.
      const kuma = await install('uptime-kuma', {
        name: 'my-kuma',
        image: 'nginx:1.29',
        port: 80,
        volumes: [{ name: 'root', mountPath: '/etc' }],
        env: { EVIL: '1' },
      })
      expect(kuma.status).toBe(200)
      expect(kuma.json()).toMatchObject({
        kind: 'image',
        image: kumaTemplate.image,
        catalogId: 'uptime-kuma',
        port: 3001,
        volumes: [{ name: 'data', mountPath: '/app/data' }],
        strategy: 'recreate',
        hostnames: [],
      })
      const id = kuma.json().id as string
      expect(await needsAdmin(ctx, (await getProject(ctx.db, id))!)).toBe(false)

      // A member may change its version, but not what it runs.
      const patch = (image: string) => asMember('PATCH', `/api/projects/${id}`, { image })
      expect((await patch('louislam/uptime-kuma:2.5.11')).status).toBe(200)
      expect((await patch('nginx:1.29')).status).toBe(403)
      expect((await patch('louislam/uptime-kuma-fork:2')).status).toBe(403)

      // Elevated templates, unknown ones, and public addresses before setup are refused.
      expect((await install('jellyfin', { name: 'my-jellyfin' })).status).toBe(403)
      expect((await install('nope', { name: 'nope' })).status).toBe(404)
      expect((await install('Jelly_fin', { name: 'x' })).status).toBe(400)
      const early = await install('mealie', {
        name: 'my-mealie',
        hostnames: ['my-mealie.example.com'],
      })
      expect(early.status).toBe(400)
      expect(early.json().error.message).toContain('Finish setting up Mealie')

      // Any other image (set straight in the database here) needs an admin again at deploy time.
      await ctx.db.execute(`update projects set image = 'nginx:1.29' where id = '${id}'`)
      expect(await needsAdmin(ctx, (await getProject(ctx.db, id))!)).toBe(true)
      expect((await asMember('DELETE', `/api/projects/${id}?data=delete`)).status).toBe(200)

      // Admins install elevated templates the same way.
      const jellyfin = await admin('POST', '/api/catalog/jellyfin/install', {
        name: 'cat-jellyfin',
        deploy: false,
      })
      expect(jellyfin.status).toBe(200)
      expect(jellyfin.json().image).toBe(catalogApp('jellyfin')!.image)
      expect(
        (await admin('DELETE', `/api/projects/${jellyfin.json().id}?data=delete`)).status,
      ).toBe(200)
    })

    it('lets the installer pick a version of the same image and add env vars (D60)', async () => {
      const install = (body: object) =>
        asMember('POST', '/api/catalog/uptime-kuma/install', {
          name: 'opt-kuma',
          deploy: false,
          ...body,
        })
      const repo = imageRepository(catalogApp('uptime-kuma')!.image)
      // A version is a tag of the template's own image; anything else is refused before install.
      for (const version of ['evil/image:1', '1.0@sha256:abc', '../x', 'a b']) {
        expect((await install({ version })).status).toBe(400)
      }
      // Secrets and Hangar's own variables are not the installer's to set.
      const secret = await asMember('POST', '/api/catalog/code-server/install', {
        name: 'opt-code',
        env: { PASSWORD: 'hunter2' },
        deploy: false,
      })
      expect(secret.status).toBe(400)
      expect(secret.json().error.message).toContain('PASSWORD is set by Hangar')
      expect((await install({ env: { PORT: '1' } })).status).toBe(400)
      expect((await install({ env: { 'BAD-NAME': '1' } })).status).toBe(400)

      const kuma = await install({ version: '2.5.11', env: { TZ: 'Europe/Paris' } })
      expect(kuma.status).toBe(200)
      expect(kuma.json().image).toBe(`${repo}:2.5.11`)
      const id = kuma.json().id as string
      expect(await needsAdmin(ctx, (await getProject(ctx.db, id))!)).toBe(false)
      expect(await getEnv(ctx, id)).toEqual({ TZ: 'Europe/Paris' })
      expect((await asMember('DELETE', `/api/projects/${id}?data=delete`)).status).toBe(200)

      // The template's own version keeps its pinned digest; its values may be changed, and the
      // installer's text is taken as written, never filled from the secrets.
      const umami = await admin('POST', '/api/catalog/umami/install', {
        name: 'opt-umami',
        version: imageTag(catalogApp('umami')!.image),
        env: { PRIVATE_MODE: '0', NOTE: '${UMAMI_DBPASS}' },
        deploy: false,
      })
      expect(umami.status).toBe(200)
      expect(umami.json().image).toBe(catalogApp('umami')!.image)
      const env = await getEnv(ctx, umami.json().id)
      expect(env).toMatchObject({ PRIVATE_MODE: '0', NOTE: '${UMAMI_DBPASS}' })
      expect(env.DATABASE_URL).toContain(env.UMAMI_DBPASS)
      expect((await admin('DELETE', `/api/projects/${umami.json().id}?data=delete`)).status).toBe(
        200,
      )

      // The versions on offer: the template's own at least, read from its registry.
      const versions = await asMember('GET', '/api/catalog/uptime-kuma/versions')
      expect(versions.status).toBe(200)
      expect(versions.json().versions).toContain(versions.json().current)
      expect((await asMember('GET', '/api/catalog/nope/versions')).status).toBe(404)
    })

    it.skipIf(desktop)('checks a library folder on paper and on the computer', async () => {
      const add = (path: string, name = 'Movies') => admin('POST', '/api/libraries', { name, path })
      const system = await add('/etc')
      expect(system.status).toBe(400)
      expect(system.json().error.message).toContain('system folder')
      expect((await add('/home/someone')).json().error.message).toContain('too broad')
      const missing = await add(`${root}/nope`)
      expect(missing.status).toBe(400)
      expect(missing.json().error.message).toContain('There is no folder')
      // A link could later point the library anywhere, /etc included.
      const link = await add(`${root}/link`)
      expect(link.status).toBe(400)
      expect(link.json().error.message).toContain('is a link')

      const created = await add(`${root}/movies`)
      expect(created.status).toBe(200)
      expect(created.json()).toMatchObject({ name: 'Movies', writable: false, usedBy: [] })
      libraryId = created.json().id
      expect((await add(`${root}/movies`, 'Films')).status).toBe(409)
    })

    it.skipIf(desktop)(
      'sets a drive aside for apps’ data, and keeps an app’s folder on it (D56)',
      async () => {
        const add = (name: string, path: string, storage = false) =>
          admin('POST', '/api/libraries', { name, path, storage })
        const drive = await add('Big drive', `${root}/drive`, true)
        expect(drive.status).toBe(200)
        expect(drive.json()).toMatchObject({ storage: true, usedBy: [] })
        const driveId = drive.json().id as string

        // A folder of files inside the drive, or one holding it, would let an app read the rest.
        const inside = await add('Inside', `${root}/drive/inside`)
        expect(inside.status).toBe(400)
        expect(inside.json().error.message).toContain('overlaps')
        const shared = await admin('POST', '/api/apps', {
          name: 'sneaky',
          image: 'traefik/whoami:v1.11',
          port: 80,
          libraries: [{ libraryId: driveId, mountPath: '/media' }],
          deploy: false,
        })
        expect(shared.status).toBe(400)
        expect(shared.json().error.message).toContain('cannot be shared with an app as files')

        // Where an app keeps its data is an admin's to choose.
        const member = await asMember('POST', '/api/catalog/immich/install', {
          name: 'pupil-photos',
          storageLibraryId: driveId,
          deploy: false,
        })
        expect(member.status).toBe(403)

        const photos = await admin('POST', '/api/apps', {
          name: 'drivephotos',
          image: 'traefik/whoami:v1.11',
          port: 80,
          volumes: [
            { name: 'library', mountPath: '/data', libraryId: driveId },
            { name: 'config', mountPath: '/config' },
          ],
          deploy: false,
        })
        expect(photos.status).toBe(200)
        const id = photos.json().id as string
        expect(photos.json().volumes).toEqual([
          { name: 'config', mountPath: '/config', libraryId: null },
          { name: 'library', mountPath: '/data', libraryId: driveId },
        ])
        const storage = (await admin('GET', `/api/projects/${id}/storage`)).json()
        const library = storage.volumes.find((v: { name: string }) => v.name === 'library')
        expect(library).toMatchObject({
          dockerName: 'hangar-drive-drivephotos-library',
          location: { libraryId: driveId, name: 'Big drive', path: `${root}/drive` },
        })
        expect(storage.volumes.find((v: { name: string }) => v.name === 'config')).toMatchObject({
          dockerName: 'hangar-data-drivephotos-config',
          location: null,
        })

        // A drive in use stays a drive, and cannot be removed.
        expect((await admin('GET', '/api/libraries')).json()).toContainEqual(
          expect.objectContaining({ id: driveId, usedBy: ['drivephotos'] }),
        )
        expect((await admin('DELETE', `/api/libraries/${driveId}`)).status).toBe(409)
        expect((await admin('PATCH', `/api/libraries/${driveId}`, { storage: false })).status).toBe(
          409,
        )

        // A folder on a drive stays there; a member's save keeps it as it is.
        const keep = [
          { name: 'library', mountPath: '/data' },
          { name: 'config', mountPath: '/config' },
        ]
        const back = await admin('PATCH', `/api/projects/${id}`, {
          volumes: keep.map((v) => ({ ...v, libraryId: v.name === 'library' ? null : undefined })),
        })
        expect(back.status).toBe(400)
        expect(back.json().error.message).toContain('cannot move to another place')
        const same = await admin('PATCH', `/api/projects/${id}`, { volumes: keep })
        expect(same.status).toBe(200)
        expect(same.json().volumes).toContainEqual({
          name: 'library',
          mountPath: '/data',
          libraryId: driveId,
        })

        expect((await admin('DELETE', `/api/projects/${id}?data=delete`)).status).toBe(200)
        expect((await admin('DELETE', `/api/libraries/${driveId}`)).status).toBe(200)
      },
    )

    it.skipIf(desktop)(
      'installs an app from an image, private, with storage and a read-only library',
      async () => {
        const install = (body: object) =>
          admin('POST', '/api/apps', {
            name: 'films',
            image: 'jellyfin/jellyfin:12.4',
            port: 8096,
            volumes: [{ name: 'config', mountPath: '/config' }],
            libraries: [{ libraryId, mountPath: '/media' }],
            catalogId: 'jellyfin',
            deploy: false,
            ...body,
          })
        expect((await install({ image: 'Not An Image' })).status).toBe(400)
        expect((await install({ image: 'nginx; rm -rf /' })).status).toBe(400)
        const overlap = await install({ volumes: [{ name: 'media', mountPath: '/media/cache' }] })
        expect(overlap.json().error.message).toContain('overlaps')
        const writable = await install({
          libraries: [{ libraryId, mountPath: '/media', writable: true }],
        })
        expect(writable.json().error.message).toContain('read-only for apps')
        expect((await install({ volumes: [{ name: 'proc', mountPath: '/proc' }] })).status).toBe(
          400,
        )

        const films = await install({})
        expect(films.status).toBe(200)
        expect(films.json()).toMatchObject({
          kind: 'image',
          image: 'jellyfin/jellyfin:12.4',
          strategy: 'recreate',
          triggerMode: 'manual',
          hostnames: [],
          volumes: [{ name: 'config', mountPath: '/config' }],
          libraries: [{ libraryId, name: 'Movies', mountPath: '/media', readOnly: true }],
        })
        const storage = (await admin('GET', `/api/projects/${films.json().id}/storage`)).json()
        expect(storage.volumes[0].dockerName).toBe('hangar-data-films-config')
        expect(storage.libraries[0]).toMatchObject({ path: `${root}/movies`, readOnly: true })

        // An image app follows no branch, and a library in use stays.
        const branch = await admin('PATCH', `/api/projects/${films.json().id}`, {
          triggerMode: 'poll',
        })
        expect(branch.status).toBe(400)
        const inUse = await admin('DELETE', `/api/libraries/${libraryId}`)
        expect(inUse.status).toBe(409)
        expect(inUse.json().error.message).toContain('films')
        expect((await admin('DELETE', `/api/projects/${films.json().id}?data=delete`)).status).toBe(
          200,
        )
        expect((await admin('DELETE', `/api/libraries/${libraryId}`)).status).toBe(200)
      },
    )

    it('lets members give their own apps storage, but not libraries or the graphics chip', async () => {
      const mine = (
        await asMember('POST', '/api/projects', {
          name: `pupil-app`,
          repoUrl,
          deploy: false,
          hostnames: [],
        })
      ).json()
      const gpu = await asMember('PATCH', `/api/projects/${mine.id}`, { gpu: true })
      expect(gpu.status).toBe(403)
      const kept = await asMember('PATCH', `/api/projects/${mine.id}`, {
        volumes: [{ name: 'data', mountPath: '/data' }],
      })
      expect(kept.status).toBe(200)
      // Two copies of an app must never write to the same storage: it now stops the old one first.
      expect(kept.json()).toMatchObject({
        strategy: 'recreate',
        volumes: [{ name: 'data', mountPath: '/data' }],
      })
      expect(
        (await asMember('PATCH', `/api/projects/${mine.id}`, { image: 'nginx:1' })).status,
      ).toBe(400)
    })

    it("never hands one account's kept data to another", async () => {
      const name = `hangar-data-it-${Date.now().toString(36)}-data`
      expect(await ctx.docker.ensureDataVolume(name, 'it', pupil.id)).toBe(true)
      expect(await ctx.docker.ensureDataVolume(name, 'it', pupil.id)).toBe(true)
      expect(await ctx.docker.ensureDataVolume(name, 'it', 'someone-else')).toBe(false)
      const listed = (await admin('GET', '/api/storage')).json()
      expect(listed.find((v: { dockerName: string }) => v.dockerName === name)).toMatchObject({
        orphaned: true,
      })
      expect((await admin('DELETE', `/api/storage/${name}`)).status).toBe(200)
      expect((await ctx.docker.listDataVolumes()).some((v) => v.name === name)).toBe(false)
    })
  })
})

describe('sign in with GitHub', () => {
  const GITHUB_ID = 4242
  let adminId = ''
  // Many sign-ins in a row: each comes from its own address, so the per-address limit stays out
  // of the way.
  let nextAddress = 0
  const address = () => `10.9.${Math.floor(++nextAddress / 250)}.${nextAddress % 250}`

  /** Like `call`, but keeps every cookie, since the flow state travels in one too. */
  async function flowCall(url: string, body: object, cookies: string[] = [], auth?: string) {
    const response = await app.inject({
      method: 'POST',
      url,
      payload: body,
      remoteAddress: address(),
      headers: {
        host: HOST,
        origin: ORIGIN,
        cookie: cookies.filter(Boolean).join('; '),
        ...(auth ? { 'x-csrf-token': auth } : {}),
      },
    })
    const set = [response.headers['set-cookie']].flat().filter((c): c is string => !!c)
    const named = (name: string) => set.find((c) => c.startsWith(`${name}=`))?.split(';')[0] ?? ''
    return {
      status: response.statusCode,
      json: () => response.json(),
      flow: named('hangar_github_flow'),
      session: named('hangar_session'),
    }
  }

  function fakeGithub(user: { id: number; login: string }, installations = 1) {
    vi.spyOn(ctx.github, 'exchangeCode').mockResolvedValue({
      accessToken: `ghu_${user.login}`,
      expiresAt: new Date(Date.now() + 8 * 3600_000),
      refreshToken: `ghr_${user.login}`,
    })
    vi.spyOn(ctx.github, 'currentUser').mockResolvedValue(user)
    vi.spyOn(ctx.github, 'countInstallations').mockResolvedValue(installations)
  }

  async function signInFlow(
    purpose: 'login' | 'link' | 'invite',
    extra: object = {},
    session?: { cookie: string; csrf: string },
  ) {
    const start = await flowCall(
      '/api/auth/github/start',
      { purpose, ...extra },
      [session?.cookie ?? ''],
      session?.csrf,
    )
    expect(start.status).toBe(200)
    const state = new URL(start.json().url).searchParams.get('state')!
    return flowCall(
      '/api/auth/github/finish',
      { code: 'the-code', state },
      [start.flow, session?.cookie ?? ''],
      session?.csrf,
    )
  }

  beforeAll(async () => {
    const { rows } = await ctx.db.execute(`select id from users where username = 'admin'`)
    adminId = String(rows[0]!.id)
  })

  afterAll(() => vi.restoreAllMocks())

  it('is off until an admin creates the app', async () => {
    const res = await flowCall('/api/auth/github/start', { purpose: 'login' })
    expect(res.json().error.code).toBe('github_sign_in_off')
  })

  it('creates the app from a manifest and keeps its secret out of every response', async () => {
    const manifest = await call({
      method: 'POST',
      url: '/api/access/github-app/manifest',
      cookie,
      csrf,
    })
    const { action, manifest: raw } = manifest.json()
    const state = new URL(action).searchParams.get('state')!
    const body = JSON.parse(raw)
    expect(body.callback_urls).toContain(`${ORIGIN}/auth/github`)
    expect(body.default_permissions).toEqual({
      contents: 'read',
      metadata: 'read',
      repository_hooks: 'write',
    })

    const convert = vi.spyOn(ctx.github, 'createAppFromManifest').mockResolvedValue({
      id: 7,
      slug: 'hangar-test',
      clientId: 'Iv1.client',
      clientSecret: 'very-secret-value',
      owner: 'owner',
      htmlUrl: 'https://github.com/apps/hangar-test',
    })
    // A state from somewhere else is refused.
    const forged = await call({
      method: 'POST',
      url: '/api/access/github-app/complete',
      body: { code: 'c', state: 'made-up' },
      cookie,
      csrf,
    })
    expect(forged.status).toBe(400)
    const done = await call({
      method: 'POST',
      url: '/api/access/github-app/complete',
      body: { code: 'c', state },
      cookie,
      csrf,
    })
    expect(done.status).toBe(200)
    expect(convert).toHaveBeenCalledWith('c')
    expect(done.json().githubApp).toEqual({
      slug: 'hangar-test',
      owner: 'owner',
      settingsUrl: 'https://github.com/settings/apps/hangar-test',
      installUrl: 'https://github.com/apps/hangar-test/installations/new',
    })
    expect(done.text).not.toContain('very-secret-value')
    expect(JSON.stringify(await getSettings(ctx.db))).not.toContain('very-secret-value')
    expect((await call({ url: '/api/setup/status' })).json().githubSignIn).toBe(true)
  })

  it('refuses to sign in a GitHub account no Hangar account uses', async () => {
    fakeGithub({ id: GITHUB_ID, login: 'Octo' })
    const res = await signInFlow('login')
    expect(res.status).toBe(403)
    expect(res.json().error.code).toBe('github_not_linked')
    expect(res.session).toBe('')
  })

  it('only finishes in the browser that started, and only once', async () => {
    fakeGithub({ id: GITHUB_ID, login: 'Octo' })
    const start = await flowCall('/api/auth/github/start', { purpose: 'login' })
    const state = new URL(start.json().url).searchParams.get('state')!
    const elsewhere = await flowCall('/api/auth/github/finish', { code: 'c', state })
    expect(elsewhere.json().error.code).toBe('github_flow_expired')
    // That attempt used the state up, so the right browser cannot replay it either.
    const replay = await flowCall('/api/auth/github/finish', { code: 'c', state }, [start.flow])
    expect(replay.json().error.code).toBe('github_flow_expired')
  })

  it('connects GitHub to a signed-in account, which can then sign in with it', async () => {
    fakeGithub({ id: GITHUB_ID, login: 'Octo' }, 0)
    const linked = await signInFlow('link', {}, { cookie, csrf })
    expect(linked.status).toBe(200)
    expect(linked.json()).toMatchObject({
      purpose: 'link',
      session: null,
      needsInstall: true,
      installUrl: 'https://github.com/apps/hangar-test/installations/new',
    })
    expect(await getGithubToken(ctx, adminId)).toBe('ghu_Octo')
    expect((await call({ url: '/api/me/account', cookie })).json()).toMatchObject({
      hasPassword: true,
      github: { connected: true, kind: 'app', login: 'Octo' },
    })

    fakeGithub({ id: GITHUB_ID, login: 'Octo' })
    const signedIn = await signInFlow('login')
    expect(signedIn.status).toBe(200)
    expect(signedIn.json().session.user.username).toBe('admin')
    expect(signedIn.session).not.toBe('')
    const me = await call({ url: '/api/auth/me', cookie: signedIn.session })
    expect(me.json().user.id).toBe(adminId)
  })

  it('keeps a token pasted by hand when signing in with GitHub', async () => {
    await ctx.db.execute(
      `update users set github_token = '${ctx.crypto.seal('github_pat_x', `user:${adminId}:githubToken`)}', github_token_expires_at = null, github_refresh_token = null where id = '${adminId}'`,
    )
    fakeGithub({ id: GITHUB_ID, login: 'Octo' })
    expect((await signInFlow('login')).status).toBe(200)
    expect(await getGithubToken(ctx, adminId)).toBe('github_pat_x')
    // Connecting explicitly switches to the app.
    expect((await signInFlow('link', {}, { cookie, csrf })).status).toBe(200)
    expect(await getGithubToken(ctx, adminId)).toBe('ghu_Octo')
  })

  it('needs a session to connect, and never moves one GitHub account to a second account', async () => {
    const anonymous = await flowCall('/api/auth/github/start', { purpose: 'link' })
    expect(anonymous.status).toBe(401)

    const token = (
      await call({ method: 'POST', url: '/api/invites', body: {}, cookie, csrf })
    ).json().token as string
    const joined = await call({
      method: 'POST',
      url: '/api/auth/link/redeem',
      body: { token, username: 'gh-other', password: 'a long enough password' },
      remoteAddress: address(),
    })
    fakeGithub({ id: GITHUB_ID, login: 'Octo' })
    const res = await signInFlow(
      'link',
      {},
      { cookie: joined.cookie!, csrf: joined.json().csrfToken },
    )
    expect(res.status).toBe(409)
    expect(res.json().error.code).toBe('github_in_use')
  })

  it('accepts an invite with GitHub, using it up only once the account exists', async () => {
    const token = (
      await call({ method: 'POST', url: '/api/invites', body: {}, cookie, csrf })
    ).json().token as string
    // Already used by the admin: refused, and the invite stays usable.
    fakeGithub({ id: GITHUB_ID, login: 'Octo' })
    expect((await signInFlow('invite', { token })).json().error.code).toBe('github_in_use')
    // A GitHub name that does not fit the username rules needs a chosen one.
    fakeGithub({ id: 99, login: 'Ab' })
    expect((await signInFlow('invite', { token })).json().error.code).toBe('choose_username')

    fakeGithub({ id: 100, login: 'New-Person' })
    const joined = await signInFlow('invite', { token })
    expect(joined.status).toBe(200)
    expect(joined.json().session.user).toMatchObject({ username: 'new-person', role: 'member' })
    const account = await call({ url: '/api/me/account', cookie: joined.session })
    expect(account.json()).toMatchObject({
      hasPassword: false,
      github: { connected: true, kind: 'app', login: 'New-Person' },
    })
    // The invite is gone now: refused before anyone is sent to GitHub.
    const used = await flowCall('/api/auth/github/start', { purpose: 'invite', token })
    expect(used.json().error.code).toBe('invalid_link')

    // No password: a password sign-in cannot work, disconnecting is refused, and a first one can
    // be set without knowing a current one.
    const csrfToken = joined.json().session.csrfToken
    const login = await call({
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'new-person', password: 'anything at all' },
      remoteAddress: address(),
    })
    expect(login.status).toBe(401)
    const disconnect = await call({
      method: 'POST',
      url: '/api/settings/github',
      body: { token: null },
      cookie: joined.session,
      csrf: csrfToken,
    })
    expect(disconnect.json().error.code).toBe('needs_password')
    const set = await call({
      method: 'POST',
      url: '/api/me/password/first',
      body: { password: 'a long enough password' },
      remoteAddress: address(),
      cookie: joined.session,
      csrf: csrfToken,
    })
    expect(set.status).toBe(200)
    const again = await call({
      method: 'POST',
      url: '/api/me/password/first',
      body: { password: 'another long password' },
      remoteAddress: address(),
      cookie: set.cookie,
      csrf: set.json().csrfToken,
    })
    expect(again.json().error.code).toBe('has_password')
  })

  it('renews a GitHub App token that is about to run out', async () => {
    await ctx.db.execute(
      `update users set github_token_expires_at = now() + interval '1 minute' where id = '${adminId}'`,
    )
    const refresh = vi.spyOn(ctx.github, 'refreshToken').mockResolvedValue({
      accessToken: 'ghu_renewed',
      expiresAt: new Date(Date.now() + 8 * 3600_000),
      refreshToken: 'ghr_next',
    })
    const [first, second] = await Promise.all([
      getGithubToken(ctx, adminId),
      getGithubToken(ctx, adminId),
    ])
    expect([first, second]).toEqual(['ghu_renewed', 'ghu_renewed'])
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refresh.mock.calls[0]![1]).toBe('ghr_Octo')
    expect(await getGithubToken(ctx, adminId)).toBe('ghu_renewed')

    // A refused renewal forgets the token, so Account offers to connect again.
    await ctx.db.execute(
      `update users set github_token_expires_at = now() - interval '1 minute' where id = '${adminId}'`,
    )
    refresh.mockRejectedValue(new GithubError(401, 'bad_refresh_token'))
    expect(await getGithubToken(ctx, adminId)).toBeNull()
  })

  it('turns off without touching who is linked', async () => {
    const off = await call({ method: 'DELETE', url: '/api/access/github-app', cookie, csrf })
    expect(off.json().githubApp).toBeNull()
    expect((await call({ url: '/api/setup/status' })).json().githubSignIn).toBe(false)
    const res = await flowCall('/api/auth/github/start', { purpose: 'login' })
    expect(res.json().error.code).toBe('github_sign_in_off')
  })
})

describe('serving the dashboard', () => {
  it('serves pages, assets, and security headers on the tower hostname', async () => {
    const page = await call({ url: '/projects/blog' })
    expect(page.status).toBe(200)
    expect(page.text).toContain('<title>Hangar</title>')
    const asset = await app.inject({ url: '/assets/app-abc123.js', headers: { host: HOST } })
    expect(asset.headers['cache-control']).toContain('immutable')
    expect(asset.headers['content-security-policy']).toContain("script-src 'self'")
    expect(asset.headers['x-frame-options']).toBe('DENY')
  })

  it('answers a missing build file with 404, not the page', async () => {
    const missing = await call({ url: '/assets/OldChunk-123.js' })
    expect(missing.status).toBe(404)
    expect(missing.text).not.toContain('<title>Hangar</title>')
  })

  it('never serves the dashboard on an app hostname', async () => {
    const res = await call({ url: '/', host: 'blog.127-0-0-1.sslip.io' })
    expect(res.text).toContain("This app isn't running")
  })
})

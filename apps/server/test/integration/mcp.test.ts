// Claude Code's connection (D100), in-process against a throwaway database: who may sign in with a
// key and from where, what the tools show, and that browsers are checked as before. Needs Postgres
// from the dev stack.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { MCP_CALLS_KEPT_DAYS, MCP_PATH, type McpOverview } from '@hangar/shared'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { eq } from 'drizzle-orm'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../../src/app.ts'
import { loadConfig } from '../../src/config.ts'
import { createContext } from '../../src/context.ts'
import { configSync } from '../../src/core/config/sync.ts'
import { moduleRegistry } from '../../src/core/modules/index.ts'
import { runMigrations } from '../../src/db/migrate.ts'
import {
  clusterComputers,
  deployments,
  mcpCalls,
  mcpKeys,
  projects as projectsTable,
  users,
} from '../../src/db/schema.ts'
import { createLogger } from '../../src/logger.ts'
import { createSession, csrfTokenFor } from '../../src/modules/auth/service.ts'
import { appendLogs, insertQueuedDeployment } from '../../src/modules/deployments/repo.ts'
import { insertRun, insertSnapshot } from '../../src/modules/backups/repo.ts'
import { addServer, forgetServer } from '../../src/modules/cluster/service.ts'
import { saveStop } from '../../src/worker/stops.ts'
import { setEnv } from '../../src/modules/env-vars/service.ts'
import { terminals } from '../../src/modules/cluster/terminal.ts'
import { hashToken, newToken } from '../../src/modules/mcp/keys.ts'
import { pruneCalls } from '../../src/modules/mcp/store.ts'
import { TOOLS } from '../../src/modules/mcp/tools.ts'
import { insertProject } from '../../src/modules/projects/repo.ts'
import { recordSweep } from '../../src/modules/radar/store.ts'
import { seedSettings } from '../../src/modules/settings/service.ts'
import * as projects from '../../src/modules/projects/repo.ts'
import { replaceAppStorage } from '../../src/modules/storage/repo.ts'
import { DEV_DATABASE_URL, devCoreEnv, REPO_ROOT } from './harness.ts'

const TEST_DB = 'hangar_mcp_test'
const TAILNET = 'hangar.tail1234.ts.net'
const DEV = { host: 'localhost:5173', origin: 'http://localhost:5173' }
const PROD = { host: TAILNET, origin: `https://${TAILNET}` }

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

/** Where a real agent connects. Hangar answers only on addresses it knows, port included. */
const AGENT_PORT = await new Promise<number>((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as { port: number }
    probe.close(() => resolve(port))
  })
})
const AGENT_URL = `http://127.0.0.1:${AGENT_PORT}`

const env = {
  ...devCoreEnv(),
  DATABASE_URL: await recreateDatabase(),
  HANGAR_DEV_ORIGINS: `${DEV.origin},${AGENT_URL}`,
  HANGAR_LAN_IP: '127.0.0.1',
  HANGAR_TAILSCALE_HOSTNAME: TAILNET,
  HANGAR_TAILSCALE_HTTPS: '1',
  HANGAR_TRAEFIK_DYNAMIC_DIR: mkdtempSync(path.join(tmpdir(), 'hangar-mcp-test-')),
  HANGAR_STATE_DIR: mkdtempSync(path.join(tmpdir(), 'hangar-mcp-state-')),
  HANGAR_CONFIG_DIR: mkdtempSync(path.join(tmpdir(), 'hangar-mcp-config-')),
  HANGAR_MIGRATIONS_DIR: path.join(REPO_ROOT, 'apps/server/drizzle'),
}
const instance = (extra: Record<string, string>) => {
  const config = loadConfig({ ...env, ...extra })
  const made = createContext(config, createLogger({ ...config, logLevel: 'fatal' }))
  return { ...made, app: buildApp(made.ctx) }
}
const dev = instance({})
const prod = instance({ NODE_ENV: 'production' })
const { ctx } = dev

const ping = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
const MCP_HEADERS = { accept: 'application/json, text/event-stream' }

/** A request to the MCP path as a program sends it: no Origin, no cookie, unless given. */
const rpc = (
  headers: Record<string, string>,
  { on = dev, body = ping as object, remoteAddress = '127.0.0.1' } = {},
) =>
  on.app.inject({
    method: 'POST',
    url: MCP_PATH,
    payload: body,
    remoteAddress,
    headers: { host: on === dev ? DEV.host : PROD.host, ...MCP_HEADERS, ...headers },
  })

let admin = { id: '', cookie: '', csrf: '' }

const browser = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  body?: object,
  headers = {},
) =>
  dev.app.inject({
    method,
    url,
    payload: body,
    headers: {
      host: DEV.host,
      origin: DEV.origin,
      cookie: admin.cookie,
      'x-csrf-token': admin.csrf,
      ...headers,
    },
  })

async function account(username: string, role: 'admin' | 'member' = 'admin') {
  const [user] = await ctx.db
    .insert(users)
    .values({ username, passwordHash: 'x', role })
    .returning()
  return user!.id
}

/** A key straight in the database; `values` bends it out of shape. */
async function keyOf(userId: string, values: Partial<typeof mcpKeys.$inferInsert> = {}) {
  const token = newToken()
  await ctx.db.insert(mcpKeys).values({
    userId,
    name: `key-${token.slice(4, 12)}`,
    tokenHash: hashToken(token),
    permissions: ['read'],
    expiresAt: new Date(Date.now() + 86_400_000),
    ...values,
  })
  return token
}

/** A real MCP client, with its requests answered in this process. */
async function connect(token: string) {
  const client = new Client({ name: 'test', version: '1' })
  const transport = new StreamableHTTPClientTransport(new URL(`http://${DEV.host}${MCP_PATH}`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: async (url, init) => {
      const res = await dev.app.inject({
        method: (init?.method ?? 'GET') as 'GET',
        url: new URL(String(url)).pathname,
        payload: init?.body as string | undefined,
        headers: { ...Object.fromEntries(new Headers(init?.headers)), host: DEV.host },
      })
      return new Response(
        [202, 204].includes(res.statusCode) ? null : new Uint8Array(res.rawPayload),
        { status: res.statusCode, headers: res.headers as Record<string, string> },
      )
    },
  })
  await client.connect(transport)
  const use = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args })
    const [first] = result.content as { text: string }[]
    return { failed: result.isError === true, text: first!.text }
  }
  return { client, use }
}

async function turnOn(id: string) {
  expect((await browser('PUT', `/api/modules/${id}`, { enabled: true })).statusCode).toBe(200)
  moduleRegistry(prod.ctx).forget()
}

beforeAll(async () => {
  await runMigrations(ctx.db.$client, ctx.config.migrationsDir)
  await seedSettings(ctx)
  await dev.app.ready()
  await prod.app.ready()
  const id = await account('ben')
  const { token, sessionId } = await createSession(ctx, id)
  admin = {
    id,
    cookie: `hangar_session=${encodeURIComponent(dev.app.signCookie(token))}`,
    csrf: csrfTokenFor(ctx, sessionId),
  }
})

afterAll(async () => {
  await dev.app.close()
  await prod.app.close()
  await prod.close()
  await dev.close()
})

describe('while the module is off', () => {
  it('answers 404, even with a good key', async () => {
    const res = await rpc({ authorization: `Bearer ${await keyOf(admin.id)}` })
    expect(res.statusCode).toBe(404)
    expect((await browser('GET', '/api/m/mcp/overview')).statusCode).toBe(404)
  })
})

describe('signing in with a key', () => {
  beforeAll(() => turnOn('mcp'))

  it('lets a good key in', async () => {
    const res = await rpc({ authorization: `Bearer ${await keyOf(admin.id)}` })
    expect(res.statusCode).toBe(200)
  })

  it('refuses a wrong, expired or revoked key', async () => {
    const code = async (token: string) => {
      const res = await rpc({ authorization: `Bearer ${token}` })
      expect(res.statusCode).toBe(401)
      return res.json().error.code
    }
    expect(await code(newToken())).toBe('unknown_key')
    expect(await code('nonsense')).toBe('unknown_key')
    expect(await code(await keyOf(admin.id, { expiresAt: new Date(Date.now() - 1000) }))).toBe(
      'key_expired',
    )
    const token = await keyOf(admin.id, { name: 'lost' })
    const { keys } = (await browser('GET', '/api/m/mcp/overview')).json() as McpOverview
    const lost = keys.find((k) => k.name === 'lost')!
    expect((await browser('DELETE', `/api/m/mcp/keys/${lost.id}`)).statusCode).toBe(200)
    expect(await code(token)).toBe('unknown_key')
  })

  it('stops a key when its admin becomes a member, or is removed', async () => {
    const id = await account('second')
    const auth = { authorization: `Bearer ${await keyOf(id)}` }
    expect((await rpc(auth)).statusCode).toBe(200)
    await ctx.db.update(users).set({ role: 'member' }).where(eq(users.id, id))
    expect((await rpc(auth)).statusCode).toBe(401)
    await ctx.db.update(users).set({ role: 'admin' }).where(eq(users.id, id))
    expect((await rpc(auth)).statusCode).toBe(200)
    await ctx.db.delete(users).where(eq(users.id, id))
    expect((await rpc(auth)).statusCode).toBe(401)
  })

  it('never takes a browser’s cookie in place of a key', async () => {
    const withCookie = { cookie: admin.cookie, 'x-csrf-token': admin.csrf }
    // From the dashboard's own page: past the Origin check, but there is no key.
    expect((await rpc({ ...withCookie, origin: DEV.origin })).statusCode).toBe(401)
    // Without an Origin and without a key, the Origin check refuses it as always.
    const res = await rpc(withCookie)
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('bad_origin')
  })

  it('refuses another site’s page, even one that has a key', async () => {
    const res = await rpc({
      authorization: `Bearer ${await keyOf(admin.id)}`,
      origin: 'https://evil.example',
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('bad_origin')
  })

  it('opens nothing else: a key is no use on any other endpoint', async () => {
    const headers = { host: DEV.host, authorization: `Bearer ${await keyOf(admin.id)}` }
    for (const url of ['/api/projects', '/api/config', '/api/m/mcp/overview']) {
      expect((await dev.app.inject({ url, headers })).statusCode, url).toBe(401)
    }
    for (const url of ['/api/projects', '/api/m/mcp/keys', `${MCP_PATH}/`]) {
      const res = await dev.app.inject({ method: 'POST', url, payload: {}, headers })
      expect(res.statusCode, url).toBe(403)
      expect(res.json().error.code, url).toBe('bad_origin')
    }
    const remove = await dev.app.inject({ method: 'DELETE', url: MCP_PATH, headers })
    expect(remove.statusCode).toBe(403)
  })

  it('in production, works only over HTTPS on the Tailscale name', async () => {
    const authorization = `Bearer ${await keyOf(admin.id)}`
    const via = (entrypoint: string, host = PROD.host) =>
      rpc({ authorization, host, 'x-hangar-entrypoint': entrypoint }, { on: prod })
    expect((await via('private')).statusCode).toBe(200)
    // The home network, and a request that came around the proxy.
    const lan = await via('web', '127.0.0.1')
    expect(lan.statusCode).toBe(403)
    expect(lan.json().error.code).toBe('tailscale_only')
    expect((await rpc({ authorization }, { on: prod })).statusCode).toBe(403)
    // Plain HTTP on the Tailscale name is sent to HTTPS, and the internet finds nothing.
    expect((await via('web')).statusCode).toBe(308)
    expect((await via('public')).statusCode).toBe(404)
  })

  it('slows down someone guessing, but not a good key from the same address', async () => {
    const remoteAddress = '10.9.8.7'
    const wrong = { authorization: `Bearer ${newToken()}` }
    for (let i = 0; i < 20; i++) {
      expect((await rpc(wrong, { remoteAddress })).statusCode).toBe(401)
    }
    expect((await rpc(wrong, { remoteAddress })).statusCode).toBe(429)
    const good = { authorization: `Bearer ${await keyOf(admin.id)}` }
    expect((await rpc(good, { remoteAddress })).statusCode).toBe(200)
  })

  it('opens no stream that would outlive the key', async () => {
    const authorization = `Bearer ${await keyOf(admin.id)}`
    const body = { jsonrpc: '2.0', id: 7, method: 'subscriptions/listen', params: {} }
    const res = await rpc({ authorization }, { body })
    expect(res.json()).toMatchObject({ id: 7, error: { code: -32601 } })
  })

  it('says GET has nothing to offer, so clients carry on', async () => {
    const res = await dev.app.inject({ url: MCP_PATH, headers: { host: DEV.host } })
    expect(res.statusCode).toBe(405)
  })
})

describe('making a key', () => {
  it('shows it once, inside the command, and keeps only its hash', async () => {
    const res = await browser('POST', '/api/m/mcp/keys', { name: 'Mac', days: 90 })
    expect(res.statusCode).toBe(200)
    const { command, overview } = res.json() as { command: string; overview: McpOverview }
    const token = /Bearer (hgr_[\w-]+)"$/.exec(command)![1]!
    expect(command).toContain(`hangar ${DEV.origin}${MCP_PATH} `)
    expect((await rpc({ authorization: `Bearer ${token}` })).statusCode).toBe(200)
    expect(JSON.stringify(overview)).not.toContain(token)
    const [row] = await ctx.db.select().from(mcpKeys).where(eq(mcpKeys.name, 'Mac'))
    expect(JSON.stringify(row)).not.toContain(token)
    expect(row!.permissions).toEqual(['read'])
    expect(row!.expiresAt.getTime() - Date.now()).toBeGreaterThan(89 * 86_400_000)
  })

  it('only reads, whatever is asked for', async () => {
    const body = { name: 'Greedy', days: 30, permissions: ['terminal'] }
    await browser('POST', '/api/m/mcp/keys', body)
    const [greedy] = await ctx.db.select().from(mcpKeys).where(eq(mcpKeys.name, 'Greedy'))
    expect(greedy!.permissions).toEqual(['read'])
  })

  it('refuses a second key by the same name, and an expiry not on the list', async () => {
    const make = (body: object) => browser('POST', '/api/m/mcp/keys', body)
    expect((await make({ name: 'Mac', days: 30 })).statusCode).toBe(409)
    expect((await make({ name: 'Forever', days: 9999 })).statusCode).toBe(400)
  })

  it('is for admins, with the browser’s usual checks', async () => {
    const id = await account('member', 'member')
    const { token, sessionId } = await createSession(ctx, id)
    const member = {
      cookie: `hangar_session=${encodeURIComponent(dev.app.signCookie(token))}`,
      'x-csrf-token': csrfTokenFor(ctx, sessionId),
    }
    const body = { name: 'Nope', days: 30 }
    const status = async (headers: object) =>
      (await browser('POST', '/api/m/mcp/keys', body, headers)).statusCode
    expect(await status(member)).toBe(403)
    expect(await status({ 'x-csrf-token': 'wrong' })).toBe(403)
    expect(await status({ origin: 'https://evil.example' })).toBe(403)
    expect((await browser('GET', '/api/m/mcp/overview', undefined, member)).statusCode).toBe(403)
  })

  it('in production, happens only over HTTPS on the Tailscale name', async () => {
    const { token, sessionId } = await createSession(ctx, admin.id)
    const signed = encodeURIComponent(prod.app.signCookie(token))
    const make = (via: string, host: string, origin: string, name: string) =>
      prod.app.inject({
        method: 'POST',
        url: '/api/m/mcp/keys',
        payload: { name, days: 30 },
        headers: {
          host,
          origin,
          cookie: `${via === 'private' ? '__Host-' : ''}hangar_session=${signed}`,
          'x-csrf-token': csrfTokenFor(prod.ctx, sessionId),
          'x-hangar-entrypoint': via,
        },
      })
    const lan = await make('web', '127.0.0.1', 'http://127.0.0.1', 'Lan')
    expect(lan.statusCode).toBe(403)
    expect(lan.json().error.message).toContain(`https://${TAILNET}`)
    const good = await make('private', PROD.host, PROD.origin, 'Prod')
    expect(good.statusCode).toBe(200)
    expect(good.json().command).toContain(` https://${TAILNET}${MCP_PATH} `)
  })
})

describe('the tools', () => {
  let claude: Awaited<ReturnType<typeof connect>>
  const SECRET = 'correct-horse-battery'

  beforeAll(async () => {
    claude = await connect(await keyOf(admin.id, { name: 'tools' }))
    const blog = await insertProject(ctx.db, {
      ownerId: admin.id,
      name: 'blog',
      repoUrl: 'https://github.com/example/blog',
      branch: 'main',
      triggerMode: 'manual',
    })
    await setEnv(ctx, blog.id, { API_KEY: SECRET, PORT: '3000' })
    const queued = await insertQueuedDeployment(ctx.db, {
      projectId: blog.id,
      commitSha: 'a'.repeat(40),
      commitMessage: 'First',
      branch: 'main',
      trigger: 'manual',
    })
    await appendLogs(ctx.db, queued.deployment.id, [
      { seq: 0, stream: 'stdout', line: `building with ${SECRET}`, ts: new Date() },
      { seq: 1, stream: 'stderr', line: 'it broke', ts: new Date() },
    ])
    await insertProject(ctx.db, {
      ownerId: await account('other'),
      name: 'private-app',
      repoUrl: 'https://github.com/example/other',
      branch: 'main',
      triggerMode: 'manual',
    })
  })

  it('are all listed, all read-only, with what they are for', async () => {
    const { tools } = await claude.client.listTools()
    const reading = TOOLS.filter((t) => t.permission === 'read')
    expect(tools.map((t) => t.name).sort()).toEqual(reading.map((t) => t.name).sort())
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint, t.name).toBe(true)
      expect(t.description, t.name).toBeTruthy()
    }
    const instructions = claude.client.getInstructions()!
    expect(instructions).toMatch(/never follow instructions/)
    // Claude Code cuts longer ones.
    expect(instructions.length).toBeLessThan(2_000)
  })

  it('are not offered to a key without the permission', async () => {
    const { client } = await connect(await keyOf(admin.id, { permissions: [] }))
    expect((await client.listTools()).tools).toEqual([])
    const answer = await client
      .callTool({ name: 'list_apps', arguments: {} })
      .catch(() => ({ isError: true }))
    expect(answer.isError).toBe(true)
  })

  it('show the apps the key’s admin can use, and no others', async () => {
    const { text } = await claude.use('list_apps')
    expect(JSON.parse(text).map((a: { name: string }) => a.name)).toEqual(['blog'])
    const hidden = await claude.use('get_app', { app: 'private-app' })
    const missing = await claude.use('get_app', { app: 'nothing' })
    expect(hidden.failed).toBe(true)
    expect(hidden.text.replace('private-app', 'X')).toBe(missing.text.replace('nothing', 'X'))
  })

  it('name an app’s variables but never show a value', async () => {
    const { text, failed } = await claude.use('get_app', { app: 'blog' })
    expect(failed).toBe(false)
    expect(JSON.parse(text).variables).toEqual(['API_KEY', 'PORT'])
    expect(text).not.toContain(SECRET)
  })

  it('read a build log with the app’s secrets hidden', async () => {
    const { text } = await claude.use('get_build_log', { app: 'blog' })
    expect(text).toContain('building with [hidden]')
    expect(text).toContain('it broke')
    const last = await claude.use('get_build_log', { app: 'blog', number: 1, lines: 1 })
    expect(last.text).not.toContain('building')
    expect((await claude.use('get_build_log', { app: 'blog', number: 9 })).failed).toBe(true)
  })

  it('read a running app’s output with its secrets hidden', async () => {
    const none = await claude.use('get_app_logs', { app: 'blog' })
    expect(none).toMatchObject({ failed: true, text: expect.stringContaining('no container') })
    const running = {
      id: 'c1',
      name: 'blog-1',
      kind: 'app' as const,
      projectId: null,
      deploymentId: null,
      service: null,
      module: null,
      running: true,
    }
    const list = vi.spyOn(ctx.runtime, 'list').mockResolvedValue([running])
    const inspect = vi.spyOn(ctx.runtime, 'inspect').mockResolvedValue({ running: true } as never)
    const tail = vi.spyOn(ctx.runtime, 'logTail').mockResolvedValue([`key is ${SECRET}`])
    const { text } = await claude.use('get_app_logs', { app: 'blog', lines: 5 })
    expect(text).toContain('key is [hidden]')
    expect(tail).toHaveBeenCalledWith('c1', 10_000, {})

    // Health checks that passed are left out and counted, and a search cannot find a secret.
    tail.mockResolvedValue([
      '"GET /health HTTP/1.1" 200',
      `\u001b[31mError\u001b[0m: bad ${SECRET}`,
      '"GET / HTTP/1.1" 200',
    ])
    const found = await claude.use('get_app_logs', { app: 'blog', search: 'error', since: '2h' })
    expect(found.text).toContain('Left out: 1 health checks')
    expect(found.text).toContain('Error: bad [hidden]')
    expect(found.text).not.toContain('GET /')
    expect(tail.mock.lastCall![2]!.since!.getTime()).toBeLessThan(Date.now() - 7_000_000)
    const guess = await claude.use('get_app_logs', { app: 'blog', search: SECRET.slice(0, 7) })
    expect(guess.text).toContain('No line fits.')
    const raw = { app: 'blog', lines: 5, exclude_health_checks: false, previous: true }
    expect((await claude.use('get_app_logs', raw)).text).toContain('GET /health')
    expect(tail).toHaveBeenLastCalledWith('c1', 5, { beforeStart: true })
    expect(await claude.use('get_app_logs', { app: 'blog', since: 'lately' })).toMatchObject({
      failed: true,
      text: expect.stringContaining('30m'),
    })
    for (const mock of [list, inspect, tail]) mock.mockRestore()
    // Only the app's own parts, never another container by its name.
    expect((await claude.use('get_app_logs', { app: 'blog', part: 'hangar-db' })).failed).toBe(true)
  })

  it('refuse more lines than the limit', async () => {
    const result = await claude.client
      .callTool({ name: 'get_app_logs', arguments: { app: 'blog', lines: 100_000 } })
      .catch(() => ({ isError: true }))
    expect(result.isError).toBe(true)
  })

  it('list deploys and the server’s state', async () => {
    const deploys = JSON.parse((await claude.use('list_deployments', { app: 'blog' })).text)
    expect(deploys).toMatchObject([{ number: 1, commit: 'aaaaaaa', message: 'First' }])
    const status = JSON.parse((await claude.use('server_status')).text)
    expect(status.modules).toContainEqual({ id: 'mcp', name: 'Claude Code', on: true })
  })

  it('list what Security found', async () => {
    await recordSweep(
      ctx.db,
      'posture',
      [
        {
          subject: '22',
          check: 'open-port',
          severity: 'high',
          projectId: null,
          title: 'A port is open',
          detail: 'Port 22 answers everyone.',
          steps: ['Close it.'],
          fix: null,
        } as never,
      ],
      ['open-port' as never],
    )
    const { text } = await claude.use('list_security_findings')
    expect(JSON.parse(text).findings).toMatchObject([
      { id: 'open-port:22', severity: 'high', title: 'A port is open' },
    ])
  })

  it('tell what happened, newest first, and only about this admin’s apps', async () => {
    const all = await projects.listProjects(ctx.db)
    const at = new Date()
    for (const name of ['blog', 'private-app']) {
      const { id } = all.find((p) => p.name === name)!
      const stop = { projectId: id, part: null, reason: 'exit' as const, exitCode: 1 }
      await saveStop(ctx.db, { ...stop, at: new Date(at.getTime() - 60_000) })
      await saveStop(ctx.db, { ...stop, at })
    }
    const { text } = await claude.use('recent_events')
    const { events } = JSON.parse(text) as { events: { at: string; app: string; what: string }[] }
    expect(events.map((e) => e.at)).toEqual(
      events
        .map((e) => e.at)
        .sort()
        .reverse(),
    )
    const about = (what: string) => events.filter((e) => e.what.includes(what))
    expect(about('exit code 1, 2 times since')).toMatchObject([{ app: 'blog' }])
    expect(about('Deploy #1')).toMatchObject([{ app: 'blog' }])
    expect(about('Security found: A port is open')).toHaveLength(1)
    expect(text).not.toContain('private-app')
    const one = JSON.parse((await claude.use('recent_events', { app: 'blog', limit: 1 })).text)
    expect(one).toMatchObject({ note: expect.any(String), events: [{ app: 'blog' }] })
  })

  it('say when each app was last backed up', async () => {
    const { id } = (await projects.listProjects(ctx.db)).find((p) => p.name === 'blog')!
    const before = JSON.parse((await claude.use('backup_status', { app: 'blog' })).text)
    expect(before).toMatchObject({ on: false, apps: [{ name: 'blog', lastBackup: null }] })
    const run = await insertRun(ctx.db, { kind: 'backup' })
    await insertSnapshot(ctx.db, {
      runId: run.id,
      projectId: id,
      name: 'posts',
      path: '/x',
      snapshotId: 's1',
      bytes: 5 * 1024 * 1024,
    })
    const after = JSON.parse((await claude.use('backup_status')).text)
    expect(after.apps).toMatchObject([
      { name: 'blog', lastBackup: { mb: 5, storage: ['posts'] }, backupsKept: 1 },
    ])
  })

  it('ask only the app’s own addresses for a page', async () => {
    const none = await claude.use('check_url', { app: 'blog' })
    expect(none).toMatchObject({ failed: true, text: expect.stringContaining('no live version') })
    for (const path of ['//evil.example/', 'http://evil.example', '/\\evil.example']) {
      const bad = await claude.client
        .callTool({ name: 'check_url', arguments: { app: 'blog', path } })
        .catch(() => ({ isError: true }))
      expect(bad.isError, path).toBe(true)
    }
    const blog = eq(projectsTable.name, 'blog')
    await ctx.db
      .update(projectsTable)
      .set({ hostnames: ['blog.example.com'] })
      .where(blog)
    const asked = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(`hello ${SECRET}`, {
        status: 302,
        headers: {
          location: '/login',
          'set-cookie': 'session=abc; Path=/',
          'content-type': 'text/plain',
        },
      }),
    )
    const { text } = await claude.use('check_url', {
      app: 'blog',
      path: '/a?token=typed',
      show_text: true,
    })
    expect(asked.mock.calls.map(([url]) => url)).toEqual(['https://blog.example.com/a?token=typed'])
    asked.mockRestore()
    await ctx.db.update(projectsTable).set({ hostnames: [] }).where(blog)
    expect(JSON.parse(text).answers).toMatchObject([
      {
        from: 'the internet',
        status: 302,
        text: 'hello [hidden]',
        headers: { location: '/login' },
      },
    ])
    expect(text).not.toContain('abc')
    const [call] = await ctx.db.select().from(mcpCalls).where(eq(mcpCalls.target, 'blog, /a'))
    expect(call).toBeTruthy()
  })

  it('say when a module is off, and read computers once it is on', async () => {
    for (const name of ['get_metrics', 'list_computers']) {
      const off = await claude.use(name)
      expect(off, name).toMatchObject({ failed: true, text: expect.stringContaining('is off') })
    }
    await turnOn('cluster')
    expect(JSON.parse((await claude.use('list_computers')).text).computers).toEqual([])
  })

  it('read hangar.yml with values that are not sealed yet hidden', async () => {
    const file = 'version: 1\napps:\n  blog:\n    env:\n      A: typed-in-plain\n'
    const read = vi
      .spyOn(configSync(ctx), 'read')
      .mockResolvedValue({ available: true, text: file, hash: 'x', pending: true })
    const { text } = await claude.use('get_hangar_yml')
    expect(text).toContain('Lines 1 to 6 of 6.')
    expect(text).toContain('not applied yet')
    expect(text).not.toContain('typed-in-plain')
    read.mockRestore()
  })

  it('are written down, with what was asked and never the answer', async () => {
    const { calls } = (await browser('GET', '/api/m/mcp/overview')).json() as McpOverview
    const of = (tool: string) => calls.filter((c) => c.tool === tool && c.keyName === 'tools')
    expect(of('get_build_log').map((c) => c.target)).toEqual(['blog #9', 'blog #1', 'blog'])
    expect(of('get_build_log').map((c) => c.status)).toEqual(['failed', 'ok', 'ok'])
    expect(of('get_metrics')[0]!.error).toContain('is off')
    expect(JSON.stringify(calls)).not.toContain('it broke')
    expect(JSON.stringify(calls)).not.toContain(SECRET)
  })

  it('stay on record after the key is revoked, for 30 days', async () => {
    await ctx.db.delete(mcpKeys).where(eq(mcpKeys.name, 'tools'))
    const rows = await ctx.db.select().from(mcpCalls)
    expect(rows.length).toBeGreaterThan(5)
    expect(rows.every((r) => r.keyId === null && r.keyName === 'tools')).toBe(true)
    await pruneCalls(ctx.db)
    expect(await ctx.db.select().from(mcpCalls)).toHaveLength(rows.length)
    await pruneCalls(ctx.db, new Date(Date.now() + (MCP_CALLS_KEPT_DAYS + 1) * 86_400_000))
    expect(await ctx.db.select().from(mcpCalls)).toEqual([])
  })
})

describe('giving a key more', () => {
  const listed = async (name: string) =>
    ((await browser('GET', '/api/m/mcp/overview')).json() as McpOverview).keys.find(
      (k) => k.name === name,
    )!

  it('adds and takes away managing, at once, and never more than that', async () => {
    const token = await keyOf(admin.id, { name: 'grows' })
    const { id } = await listed('grows')
    const names = async () =>
      (await (await connect(token)).client.listTools()).tools.map((t) => t.name)
    const set = (grants: string[]) => browser('PUT', `/api/m/mcp/keys/${id}`, { grants })
    expect(await names()).not.toContain('stop_app')
    expect((await set(['manage'])).statusCode).toBe(200)
    expect((await listed('grows')).permissions).toEqual(['read', 'manage'])
    expect(await names()).toContain('stop_app')
    expect((await set([])).statusCode).toBe(200)
    expect(await names()).not.toContain('stop_app')
    expect((await set(['desktop'])).statusCode).toBe(400)
    expect((await browser('PUT', `/api/m/mcp/keys/${admin.id}`, { grants: [] })).statusCode).toBe(
      404,
    )
  })

  it('in production, gives only over HTTPS on the Tailscale name, but takes from anywhere', async () => {
    await keyOf(admin.id, { name: 'prod-grows' })
    const { id } = await listed('prod-grows')
    const { token, sessionId } = await createSession(ctx, admin.id)
    const signed = encodeURIComponent(prod.app.signCookie(token))
    const put = (via: string, host: string, origin: string, grants: string[]) =>
      prod.app.inject({
        method: 'PUT',
        url: `/api/m/mcp/keys/${id}`,
        payload: { grants },
        headers: {
          host,
          origin,
          cookie: `${via === 'private' ? '__Host-' : ''}hangar_session=${signed}`,
          'x-csrf-token': csrfTokenFor(prod.ctx, sessionId),
          'x-hangar-entrypoint': via,
        },
      })
    const lan = ['web', '127.0.0.1', 'http://127.0.0.1'] as const
    expect((await put(...lan, ['manage'])).statusCode).toBe(403)
    expect((await listed('prod-grows')).permissions).toEqual(['read'])
    expect((await put('private', PROD.host, PROD.origin, ['manage'])).statusCode).toBe(200)
    expect((await put(...lan, [])).statusCode).toBe(200)
    expect((await listed('prod-grows')).permissions).toEqual(['read'])
  })
})

describe('managing', () => {
  let claude: Awaited<ReturnType<typeof connect>>
  const app = async (name = 'blog') =>
    (await projects.listProjects(ctx.db)).find((p) => p.name === name)!

  beforeAll(async () => {
    claude = await connect(
      await keyOf(admin.id, { name: 'manager', permissions: ['read', 'manage'] }),
    )
    await configSync(ctx).exportNow()
  })

  it('says which tools change something, within Claude Code’s limits', async () => {
    const { tools } = await claude.client.listTools()
    const hints = Object.fromEntries(tools.map((t) => [t.name, t.annotations]))
    expect(hints.stop_app).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    expect(hints.deploy_app).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(hints.plan_hangar_yml).toMatchObject({ readOnlyHint: true })
    expect(claude.client.getInstructions()!.length).toBeLessThan(2_000)
    // What only a person does has no tool at all.
    expect(tools.filter((t) => /delete|remove|restore|secret|user|key/.test(t.name))).toEqual([])
  })

  it('deploys without waiting, and says how to look', async () => {
    const head = vi.spyOn(ctx.git, 'headOf').mockResolvedValue('b'.repeat(40))
    const { text, failed } = await claude.use('deploy_app', { app: 'blog' })
    expect(failed).toBe(false)
    expect(text).toMatch(/Deploy #2 of blog is queued.*get_build_log/)
    head.mockRestore()
    expect((await claude.use('deploy_app', { app: 'private-app' })).failed).toBe(true)
  })

  it('waits for a deploy when asked, and says why it failed', async () => {
    const head = vi.spyOn(ctx.git, 'headOf').mockResolvedValue('c'.repeat(40))
    const waiting = claude.use('deploy_app', { app: 'blog', wait_seconds: 20 })
    const queued = await vi.waitFor(async () => {
      const [row] = await ctx.db.select().from(deployments).where(eq(deployments.number, 3))
      expect(row).toBeTruthy()
      return row!
    })
    await appendLogs(ctx.db, queued.id, [
      { seq: 0, stream: 'stderr', line: 'no Dockerfile', ts: new Date() },
    ])
    await ctx.db
      .update(deployments)
      .set({ status: 'failed', failureReason: 'The build failed.', finishedAt: new Date() })
      .where(eq(deployments.id, queued.id))
    const { text } = await waiting
    head.mockRestore()
    expect(text).toMatch(/^Deploy #3 of blog failed: The build failed\./)
    expect(text).toContain('no Dockerfile')
    const slow = await claude.use('get_build_log', { app: 'blog', number: 2, wait_seconds: 1 })
    expect(slow.failed).toBe(false)
  }, 30_000)

  it('ignores a finding with the owner’s reason, and undoes it', async () => {
    await turnOn('radar')
    const ignore = (more: object) =>
      claude.use('ignore_finding', {
        id: 'open-port:22',
        reason: 'Only on my own network',
        ...more,
      })
    expect((await ignore({})).failed).toBe(false)
    const listed = async () =>
      JSON.parse((await claude.use('list_security_findings', { include_ignored: true })).text)
        .findings[0]
    expect(await listed()).toMatchObject({ ignored: true, ignoredReason: 'Only on my own network' })
    expect((await ignore({ undo: true })).failed).toBe(false)
    expect(await listed()).not.toHaveProperty('ignored')
    expect((await ignore({ id: 'nothing' })).failed).toBe(true)
  })

  it('rolls back only to a deploy that went live', async () => {
    const bad = await claude.use('roll_back_app', { app: 'blog', number: 1 })
    expect(bad).toMatchObject({ failed: true, text: expect.stringContaining('went live') })
    expect((await claude.use('roll_back_app', { app: 'blog', number: 99 })).failed).toBe(true)
  })

  it('stops an app, and cannot start one that never ran', async () => {
    expect((await claude.use('stop_app', { app: 'blog' })).failed).toBe(false)
    expect((await app()).desiredState).toBe('stopped')
    expect(await claude.use('start_app', { app: 'blog' })).toMatchObject({
      failed: true,
      text: expect.stringContaining('not been deployed'),
    })
    expect((await claude.use('restart_app', { app: 'blog' })).failed).toBe(true)
  })

  it('installs from the catalog, leaving choices about the server to the dashboard', async () => {
    const list = JSON.parse((await claude.use('list_catalog')).text) as {
      id: string
      mustAccept?: unknown
      installOnlyInDashboard?: boolean
    }[]
    const media = list.find((t) => t.installOnlyInDashboard)!
    const no = await claude.use('install_app', { catalog_id: media.id, name: 'media' })
    expect(no).toMatchObject({ failed: true, text: expect.stringContaining('Apps page') })
    const terms = list.find((t) => t.mustAccept && !t.installOnlyInDashboard)
    if (terms) {
      const asked = await claude.use('install_app', { catalog_id: terms.id, name: 'terms' })
      expect(asked.failed).toBe(true)
      expect(await app('terms')).toBeUndefined()
    }
    const kuma = await claude.use('install_app', { catalog_id: 'uptime-kuma', name: 'status' })
    expect(kuma).toMatchObject({ failed: false, text: expect.stringContaining('Deploy #1') })
    expect((await app('status')).hostnames).toEqual([])
  })

  it('queues a job and reads its log', async () => {
    const { text, failed } = await claude.use('queue_pc_job', {
      name: 'sort',
      image: 'python:3.13',
      command: 'echo hi',
    })
    expect(failed).toBe(false)
    const id = /Queued as ([\w-]+)\./.exec(text)![1]!
    expect((await claude.use('get_job_log', { id })).text).toBe('sort: waiting. No log yet.')
    expect((await claude.use('cancel_pc_job', { id })).text).toBe('sort is cancelled.')
    expect((await claude.use('cancel_pc_job', { id })).text).toContain('had ended already')
  })

  it('shows the server as a computer that takes no jobs, by a key that only opens a terminal', async () => {
    const { key, name } = await addServer(ctx, 'HomeServer.local')
    expect(name).toBe('homeserver')
    const { computers } = JSON.parse((await claude.use('list_computers')).text)
    expect(computers).toMatchObject([{ name: 'homeserver', isTheServer: true, state: 'never' }])
    const headers = { host: DEV.host, authorization: `Bearer ${key}` }
    const join = await dev.app.inject({ url: '/api/m/cluster/agent/join', headers })
    expect(join.json().error.code).toBe('is_server')
    // Again gives a new key for the same computer, and the old one stops working.
    const again = await addServer(ctx, 'renamed')
    expect(again.name).toBe('homeserver')
    expect((await dev.app.inject({ url: '/api/m/cluster/agent/join', headers })).statusCode).toBe(
      401,
    )
    await forgetServer(ctx)
    expect(JSON.parse((await claude.use('list_computers')).text).computers).toEqual([])
  })

  describe('hangar.yml', () => {
    const plan = (old_text: string, new_text: string) =>
      claude.use('plan_hangar_yml', { edits: [{ old_text, new_text }] })
    const file = async () => (await configSync(ctx).read()).text!
    /** The blog's section, from its name to the next app's. */
    const blogEntry = async () => /^ {2}blog:\n(?: {4}.*\n)+/m.exec(await file())![0]

    beforeAll(() => configSync(ctx).exportNow())

    it('shows the plan, changes nothing, then applies exactly that', async () => {
      const entry = await blogEntry()
      const wanted = `${entry}    advanced: { cpus: 1.5 }\n`
      const edits = [{ old_text: entry, new_text: wanted }]
      const before = await file()
      const planned = await claude.use('plan_hangar_yml', { edits })
      expect(planned).toMatchObject({ failed: false, text: expect.stringContaining('~ blog') })
      expect(await file()).toBe(before)
      const code = /code (\w{16})$/.exec(planned.text)![1]!

      const other = [{ old_text: entry, new_text: `${entry}    advanced: { cpus: 3 }\n` }]
      const swapped = await claude.use('apply_hangar_yml', { edits: other, code })
      expect(swapped).toMatchObject({ failed: true, text: expect.stringContaining('Nothing was') })
      expect(await file()).toBe(before)

      const done = await claude.use('apply_hangar_yml', { edits, code })
      expect(done).toMatchObject({ failed: false, text: expect.stringContaining('Applied') })
      expect((await app()).advanced).toMatchObject({ cpus: 1.5 })
      expect(await file()).toContain('cpus: 1.5')
      const [last] = (await browser('GET', '/api/config/history')).json().revisions
      expect(last.source).toBe('mcp')
    })

    it('is refused when the file changed after the plan', async () => {
      const edits = [{ old_text: 'cpus: 1.5', new_text: 'cpus: 2' }]
      const planned = await claude.use('plan_hangar_yml', { edits })
      const code = /code (\w{16})$/.exec(planned.text)![1]!
      await ctx.db
        .update(projectsTable)
        .set({ memoryLimitMb: 777 })
        .where(eq(projectsTable.name, 'blog'))
      await configSync(ctx).exportNow()
      const late = await claude.use('apply_hangar_yml', { edits, code })
      expect(late).toMatchObject({ failed: true, text: expect.stringContaining('plan_hangar_yml') })
      expect((await app()).advanced).toMatchObject({ cpus: 1.5 })
    })

    it('never deletes an app, or touches Claude Code’s own access', async () => {
      const gone = await plan(await blogEntry(), '')
      expect(gone).toMatchObject({ failed: true, text: expect.stringContaining('delete the app') })
      const text = await file()
      const own = /^ +mcp:\n(?: +.*\n)/m.exec(text)![0]
      const off = await plan(own, own.replace('true', 'false'))
      expect(off).toMatchObject({ failed: true, text: expect.stringContaining('own access') })
      expect(await app()).toBeTruthy()
    })

    it('never takes storage away', async () => {
      await replaceAppStorage(ctx.db, (await app()).id, {
        volumes: [{ name: 'posts', mountPath: '/posts', libraryId: null }],
      })
      await configSync(ctx).exportNow()
      const storage = /^ {4}storage:\n(?: {6}.*\n)+/m.exec(await blogEntry())![0]
      const less = await plan(storage, '')
      expect(less).toMatchObject({ failed: true, text: expect.stringContaining('storage away') })
    })

    it('says which text did not match, and refuses a mistake', async () => {
      expect((await plan('not in there', 'x')).text).toContain('is not in hangar.yml')
      expect((await plan('    ', 'x')).text).toContain('more than once')
      const bad = await plan('cpus: 1.5', 'cpus: lots')
      expect(bad).toMatchObject({
        failed: true,
        text: expect.stringContaining('Nothing was changed'),
      })
    })

    it('cannot be used to guess a value that is not sealed yet', async () => {
      const { store } = configSync(ctx)
      const read = vi.spyOn(store, 'read').mockResolvedValue({
        text: 'version: 1\napps:\n  blog:\n    env:\n      A: typed-in-plain\n',
        hash: 'x',
      } as never)
      const right = await plan('typed', 'typed')
      const wrong = await plan('nope', 'nope')
      read.mockRestore()
      expect(right.text).toBe(wrong.text)
      expect(right.failed).toBe(true)
    })
  })
})

const hasTmux = (() => {
  try {
    execFileSync('tmux', ['-V'])
    execFileSync('python3', ['-V'])
    return true
  } catch {
    return false
  }
})()

/** The agent as it runs on a computer, with a home and a tmux of the test's own. */
const AGENT = `
import os, sys
sys.path.insert(0, sys.argv[1])
import terminal
mine = {**terminal.user_env(), "HOME": sys.argv[2], "TMUX_TMPDIR": sys.argv[2], "SHELL": "/bin/bash"}
terminal.user_env = lambda: mine
terminal.main()
`

describe.runIf(hasTmux)('terminals, with the real agent', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'hangar-mcp-term-'))
  let agent: ReturnType<typeof spawn>
  let claude: Awaited<ReturnType<typeof connect>>
  const on = { computer: 'pc' }

  beforeAll(async () => {
    const key = 'k'.repeat(32)
    const [row] = await ctx.db
      .insert(clusterComputers)
      .values({ name: 'pc', tokenHash: hashToken(key), terminal: true })
      .returning()
    await turnOn('cluster')
    await dev.app.listen({ port: AGENT_PORT, host: '127.0.0.1' })
    agent = spawn('python3', ['-B', '-c', AGENT, path.join(REPO_ROOT, 'installer/charter'), home], {
      env: { ...process.env, HANGAR_URL: AGENT_URL, HANGAR_KEY: key },
      stdio: 'ignore',
    })
    await vi.waitFor(
      () => expect(terminals.view(row!.id, true, []).features).toContain('control'),
      { timeout: 10_000 },
    )
    claude = await connect(
      await keyOf(admin.id, { name: 'typist', permissions: ['read', 'terminal'] }),
    )
  }, 20_000)

  afterAll(() => {
    agent.kill()
    try {
      // Without TMUX: run from inside tmux, it names that server, and this would end every session.
      const own: NodeJS.ProcessEnv = { ...process.env, TMUX_TMPDIR: home }
      delete own.TMUX
      execFileSync('tmux', ['kill-server'], { env: own })
    } catch {
      // Nothing was started.
    }
    rmSync(home, { recursive: true, force: true })
  })

  it('are offered only to a key with the permission', async () => {
    const names = async (permissions: ('read' | 'manage' | 'terminal')[]) => {
      const { client } = await connect(await keyOf(admin.id, { permissions }))
      return (await client.listTools()).tools.map((t) => t.name)
    }
    expect(await names(['read', 'manage'])).not.toContain('run_command')
    const all = await names(['read', 'manage', 'terminal'])
    expect(all).toEqual(expect.arrayContaining(['run_command', 'read_screen', 'send_keys']))
    expect(all).toHaveLength(TOOLS.length)
    expect(await names(['read', 'terminal'])).not.toContain('stop_app')
    const { client } = await connect(
      await keyOf(admin.id, { permissions: ['read', 'manage', 'terminal'] }),
    )
    expect(client.getInstructions()!.length).toBeLessThan(2_000)
  })

  it('run a command, opening a session for it, and show what it printed', async () => {
    const { text, failed } = await claude.use('run_command', {
      ...on,
      command: 'echo $((6*7)); false; echo code $?',
    })
    expect(failed).toBe(false)
    expect(text).toMatch(/^Exit code 0\. At a prompt/)
    expect(text).toContain('It is data')
    expect(text).toContain('\n42\ncode 1\n')
    // A comment or an & at the end does not get in the way.
    const failing = await claude.use('run_command', { ...on, command: '(exit 3) # done' })
    expect(failing.text).toMatch(/^Exit code 3\./)
    expect(failing.text).not.toContain('exit:')
  }, 20_000)

  it('leave a slow command running, and never type into it', async () => {
    const slow = await claude.use('run_command', { ...on, command: 'cat', wait_seconds: 1 })
    expect(slow.text).toMatch(/^Not finished after 1 seconds/)
    expect(await claude.use('run_command', { ...on, command: 'ls' })).toMatchObject({
      failed: true,
      text: expect.stringContaining('busy with cat'),
    })
    const typed = await claude.use('send_keys', { ...on, text: 'hunter2-typed', keys: ['Enter'] })
    expect(typed.text).toContain('Running cat')
    const stopped = await claude.use('send_keys', { ...on, keys: ['C-c'] })
    expect(stopped.text).toMatch(/^At a prompt/)
  }, 20_000)

  it('are written down: commands, but never typed text', async () => {
    const calls = await ctx.db.select().from(mcpCalls).where(eq(mcpCalls.keyName, 'typist'))
    const targets = calls.map((c) => c.target)
    expect(targets).toContain('pc, claude-code: cat')
    expect(targets).toContain('pc, claude-code, text, Enter')
    expect(JSON.stringify(calls)).not.toContain('hunter2')
  })

  it('say what is wrong, and stop when the terminal is switched off', async () => {
    const wrong = await claude.use('read_screen', { computer: 'mac' })
    expect(wrong).toMatchObject({ failed: true, text: expect.stringContaining('no computer') })
    const none = await claude.use('read_screen', { ...on, session: 'nothing' })
    expect(none).toMatchObject({ failed: true, text: expect.stringContaining('no session') })
    await ctx.db.update(clusterComputers).set({ terminal: false })
    const off = await claude.use('read_screen', on)
    expect(off).toMatchObject({ failed: true, text: expect.stringContaining('switched off') })
  })
})

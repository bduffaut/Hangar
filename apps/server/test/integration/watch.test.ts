// The watch (D101) from a line in the proxy's log to the page and the proxy's own rules, against a
// throwaway database. Needs only Postgres from the dev stack.
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { parse } from 'yaml'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../../src/app.ts'
import { loadConfig } from '../../src/config.ts'
import { createContext } from '../../src/context.ts'
import { pruneSecurityEvents } from '../../src/core/security/events.ts'
import { runMigrations } from '../../src/db/migrate.ts'
import { createLogger } from '../../src/logger.ts'
import { issueSetupCode } from '../../src/modules/auth/service.ts'
import { lookAtConnections, watchConnections } from '../../src/modules/radar/watch/connections.ts'
import { watchOnce } from '../../src/modules/radar/watch/service.ts'
import { endExpired, pruneTraffic } from '../../src/modules/radar/watch/store.ts'
import { seedSettings } from '../../src/modules/settings/service.ts'
import { DEV_DATABASE_URL, devCoreEnv, REPO_ROOT } from './harness.ts'

const TEST_DB = 'hangar_watch_test'
const ORIGIN = 'http://localhost:5173'
const temp = (name: string) => mkdtempSync(path.join(tmpdir(), `hangar-watch-${name}-`))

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

const log = path.join(temp('log'), 'access.log')
const dynamic = temp('dynamic')
writeFileSync(log, '')
const config = loadConfig({
  ...devCoreEnv(),
  DATABASE_URL: await recreateDatabase(),
  HANGAR_DEV_ORIGINS: ORIGIN,
  HANGAR_LAN_IP: '127.0.0.1',
  HANGAR_TRAEFIK_DYNAMIC_DIR: dynamic,
  HANGAR_STATE_DIR: temp('state'),
  HANGAR_CONFIG_DIR: temp('config'),
  HANGAR_PROXY_ACCESS_LOG: log,
  HANGAR_MIGRATIONS_DIR: path.join(REPO_ROOT, 'apps/server/drizzle'),
  LOG_LEVEL: 'warn',
})
const { ctx, close } = createContext(config, createLogger({ ...config, logLevel: 'warn' }))
const app = buildApp(ctx)
let cookie = ''
let csrf = ''

async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: object) {
  const res = await app.inject({
    method,
    url,
    ...(body ? { payload: body } : {}),
    headers: { host: 'localhost:5173', origin: ORIGIN, cookie, 'x-csrf-token': csrf },
  })
  return { status: res.statusCode, json: () => res.json(), headers: res.headers }
}
const watch = (rest = '') => `/api/m/radar/watch${rest}`
/** Every rule the proxy has, as it reads them. */
const routes = () => {
  const { http } = parse(readFileSync(path.join(dynamic, 'hangar.yml'), 'utf8')) as {
    http: { routers: Record<string, { rule: string }> }
  }
  return Object.entries(http.routers)
    .map(([name, r]) => `${name}: ${r.rule}`)
    .join('\n')
}

const visit = (ip: string, target: string, status: number, over: object = {}) =>
  JSON.stringify({
    StartUTC: new Date().toISOString(),
    entryPointName: 'public',
    RouterName: 'public-blog@file',
    ClientHost: '172.18.0.5',
    RequestHost: 'blog.example.com',
    RequestMethod: 'GET',
    RequestPath: target,
    DownstreamStatus: status,
    DownstreamContentSize: 100,
    Duration: 10_000_000,
    'request_Cf-Connecting-Ip': ip,
    'request_Cf-Ipcountry': 'NL',
    'request_User-Agent': 'test',
    ...over,
  }) + '\n'
let offset = 0
async function arrive(...lines: string[]) {
  appendFileSync(log, lines.join(''))
  offset = await watchOnce(ctx, offset)
}

beforeAll(async () => {
  await runMigrations(ctx.db.$client, config.migrationsDir)
  await seedSettings(ctx)
  const res = await app.inject({
    method: 'POST',
    url: '/api/setup/complete',
    payload: {
      setupCode: (await issueSetupCode(ctx))!,
      username: 'ben',
      password: 'correct horse battery',
    },
    headers: { host: 'localhost:5173', origin: ORIGIN },
  })
  expect(res.statusCode, res.body).toBe(200)
  csrf = res.json().csrfToken
  cookie = [res.headers['set-cookie']].flat()[0]!.split(';')[0]!
})
afterAll(async () => {
  await app.close()
  await close()
})

describe('the watch (D101)', () => {
  it('counts visitors twice over without mixing them up, and empties the log', async () => {
    await arrive(visit('203.0.113.1', '/?token=secret', 200), visit('203.0.113.1', '/a', 200))
    await arrive(visit('203.0.113.1', '/b', 401), visit('2a02:1:2:3::9', '/', 200))
    expect(readFileSync(log, 'utf8')).toBe('')
    const o = (await call('GET', watch('?range=24h'))).json()
    expect(o.totals).toMatchObject({
      requests: 4,
      refused: 1,
      attacks: 0,
      bytes: 400,
      averageMs: 10,
    })
    expect(o.series.reduce((n: number, p: { ok: number }) => n + p.ok, 0)).toBe(3)
    expect(o.apps).toEqual([expect.objectContaining({ name: 'blog', requests: 4 })])
    expect(o).toMatchObject({ alertness: 'calm', problem: null, blockedNow: 0 })
    const all = (await call('GET', watch('/addresses?show=all'))).json().addresses
    expect(all.map((a: { address: string }) => a.address).sort()).toEqual([
      '203.0.113.1',
      '2a02:1:2:3::/64',
    ])
    const { rows } = await ctx.db.$client.query(
      `select coalesce(string_agg(t::text, ' '), '') as all from traffic_requests t`,
    )
    expect(rows[0].all).not.toContain('secret')
  })

  it('shows attackers, and does not block them until asked to', async () => {
    const ip = '198.51.100.9'
    await arrive(...['/.env', '/.git/config', '/wp-login.php'].map((p) => visit(ip, p, 404)))
    const o = (await call('GET', watch())).json()
    expect(o.mostWanted[0]).toMatchObject({ address: ip, attacks: 3, score: 85, blocked: false })
    expect(o).toMatchObject({ alertness: 'watchful', lastHour: { attacks: 3, attackers: 1 } })
    expect(o.countries).toEqual([{ country: 'NL', addresses: 1, attacks: 3 }])
    const detail = (await call('GET', watch(`/addresses/${ip}`))).json()
    expect(detail.requests).toHaveLength(3)
    const live = (await call('GET', watch('/live'))).json()
    expect(live.requests[0]).toMatchObject({ address: ip, app: 'blog', kind: 'wordpress' })
    const newest = live.requests[0].id
    expect((await call('GET', watch(`/live?after=${newest}`))).json().requests).toEqual([])
    expect((await call('GET', watch(`/live?after=99999`))).json().requests.length).toBeGreaterThan(
      0,
    )
  })

  it('blocks by hand, tells the proxy, counts who it turned away, and unblocks', async () => {
    const res = await call('POST', watch('/blocks'), { address: '198.51.100.9', hours: 24 })
    expect(res.status).toBe(200)
    const [block] = res.json().blocks
    expect(block).toMatchObject({ address: '198.51.100.9', by: 'ben', hits: 0 })
    expect(routes()).toContain('198\\.51\\.100\\.9')
    expect(routes()).toContain('ClientIP(`198.51.100.9`)')
    await arrive(
      visit('198.51.100.9', '/.env', 418, { RouterName: 'hangar-blocked@file' }),
      visit('198.51.100.9', '/', 418, { RouterName: 'hangar-blocked@file' }),
    )
    const after = (await call('GET', watch('/blocks'))).json()
    expect(after.blocks[0].hits).toBe(2)
    expect((await call('GET', watch())).json().totals).toMatchObject({ blocked: 2, attacks: 3 })
    expect((await call('DELETE', watch(`/blocks/${block.id}`))).json().blocks).toEqual([])
    expect(routes()).not.toContain('hangar-blocked')
  })

  it('refuses to block your own network, Cloudflare, or half the internet', async () => {
    for (const address of ['192.168.1.1', '100.100.0.1', '172.64.0.1', '0.0.0.0/0', 'x`']) {
      const res = await call('POST', watch('/blocks'), { address, hours: null })
      expect(res.status, address).toBe(400)
    }
    expect(routes()).not.toContain('hangar-blocked')
  })

  it('blocks attackers by itself once asked, but not what someone just unblocked', async () => {
    expect((await call('PUT', watch('/auto-block'), { on: true })).json().autoBlock).toBe(true)
    const attack = (ip: string) => ['/.env', '/.git/HEAD', '/.aws/x'].map((p) => visit(ip, p, 404))
    // Unblocked by hand above.
    await arrive(...attack('198.51.100.9'))
    expect((await call('GET', watch('/blocks'))).json().blocks).toEqual([])
    await arrive(...attack('198.51.100.77'), visit('203.0.113.1', '/', 200))
    const { blocks } = (await call('GET', watch('/blocks'))).json()
    expect(blocks).toEqual([expect.objectContaining({ address: '198.51.100.77', by: null })])
    expect(routes()).toContain('198\\.51\\.100\\.77')
    expect(Date.parse(blocks[0].expiresAt) - Date.now()).toBeGreaterThan(23 * 3_600_000)

    // A day later the block has run out; coming back earns a week.
    const later = new Date(Date.now() + 25 * 3_600_000)
    expect(await endExpired(ctx.db, later)).toBe(1)
    await ctx.db.$client.query(
      `update blocked_addresses set ended_at = now() - interval '2 days', expires_at = now() - interval '2 days'`,
    )
    await arrive(...attack('198.51.100.77'))
    const again = (await call('GET', watch('/blocks'))).json().blocks
    expect(Date.parse(again[0].expiresAt) - Date.now()).toBeGreaterThan(6 * 86_400_000)
  })

  it('records who did what, without what was sent', async () => {
    const activity = (await call('GET', watch('/activity'))).json()
    expect(activity.sessions).toEqual([expect.objectContaining({ username: 'ben', current: true })])
    expect(activity.events.map((e: { what: string }) => e.what)).toContain('Block address')
    const own = await call('DELETE', watch(`/sessions/${activity.sessions[0].id}`))
    expect(own.status).toBe(409)
  })

  it('says when it could not see what apps connect to, and stops saying so once it can', async () => {
    const list = vi.spyOn(ctx.runtime, 'list').mockRejectedValue(new Error('Docker is away'))
    await lookAtConnections(ctx)
    expect((await watchConnections(ctx)).problem).toContain('could not look')
    list.mockResolvedValue([])
    await lookAtConnections(ctx)
    expect(await watchConnections(ctx)).toMatchObject({
      problem: null,
      checkedAt: expect.any(String),
    })
    list.mockRestore()
  })

  it('needs an admin, and prunes without a hitch', async () => {
    const res = await app.inject({ url: watch(), headers: { host: 'localhost:5173' } })
    expect(res.statusCode).toBe(401)
    await pruneSecurityEvents(ctx.db)
    await pruneTraffic(ctx.db)
    await pruneTraffic(ctx.db, new Date(Date.now() + 40 * 86_400_000))
    expect((await call('GET', watch())).json().since).toBeNull()
  })
})

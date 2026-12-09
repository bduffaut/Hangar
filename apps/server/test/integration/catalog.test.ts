// Real catalog templates, installed and deployed for real through the dev stack. Opt in, since
// they download real apps (Immich is several gigabytes):
//
//   HANGAR_TEST_CATALOG=immich,navidrome pnpm vitest run --project integration catalog
//
// HANGAR_TEST_HOST_NETWORK=1 also turns on the home network option of templates that offer it.
//
// Each app must install, pull, start (with its stack services, D44), pass Hangar's health check,
// and answer through Traefik. Run it after adding a template or changing its version.
import { CATALOG, catalogApp } from '@hangar/shared'
import { createSocket } from 'node:dgram'
import { connect } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { queueBranchHead } from '../../src/modules/deployments/service.ts'
import { getProject } from '../../src/modules/projects/repo.ts'
import { installCatalogApp } from '../../src/modules/projects/service.ts'
import { getEnv } from '../../src/modules/env-vars/service.ts'
import { getSettings } from '../../src/modules/settings/repo.ts'
import { appHostname } from '@hangar/shared'
import { request } from 'node:http'
import { randomUUID } from 'node:crypto'
import { createUmami } from '../../src/platform/umami.ts'
import { createHarness, docker } from './harness.ts'

const ids = (process.env.HANGAR_TEST_CATALOG ?? '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean)
const h = createHarness()

beforeAll(async () => {
  if (ids.length) await h.start()
})
afterAll(async () => {
  if (ids.length) await h.close()
})

describe.skipIf(ids.length === 0)('catalog templates, for real', () => {
  it.each(ids)('%s installs, starts, and answers', { timeout: 40 * 60_000 }, async (id) => {
    expect(CATALOG.map((t) => t.id)).toContain(id)
    const owner = { id: await h.ownerId(), role: 'admin' as const }
    const template = catalogApp(id)!
    // Its questions (D52) answered yes, as the person installing it would.
    const accepted = (template.questions ?? []).map((q) => q.env)
    // HANGAR_TEST_HOST_NETWORK=1 turns on the home network option where a template offers it (D54).
    const hostNetwork = Boolean(process.env.HANGAR_TEST_HOST_NETWORK && template.hostNetwork)
    const project = await installCatalogApp(h.ctx, owner, id, {
      name: h.appName(id),
      accepted,
      ...(hostNetwork ? { hostNetwork } : {}),
    })
    h.adopt(project)
    const done = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'), 35 * 60_000)
    expect(done.failureReason).toBeNull()
    expect(done.status).toBe('ready')
    // Its TCP ports (D51) answer on the computer's address (127.0.0.1 here).
    for (const p of (template.ports ?? []).filter((p) => p.protocol === 'tcp')) {
      expect(await accepts('127.0.0.1', p.port)).toBe(true)
    }
    // A Bedrock server answers the game's own "unconnected ping" on its UDP port (RakNet).
    if (id === 'minecraft-bedrock') {
      const pong = await eventuallyValue(() => raknetPing('127.0.0.1', 19132))
      expect(pong).toBe(true)
    }
    if (template.web === false) return
    // Through Traefik, like a visitor: a 400 would be an app refusing Hangar's proxy (D53). A
    // new Umami gets its route only once Hangar replaced its starting password (D59).
    const answers = await eventuallyValue(
      async () => (await h.fetchApp(project.name)).status < 400,
      template.visitorTracker ? 30 : 1,
    )
    expect(answers).toBe(true)
    // Umami (D59) becomes the computer's tracker, and hangar-core's minute job signs in to it,
    // replacing its well-known starting password with the app's UMAMI_PASSWORD.
    if (template.visitorTracker) {
      expect((await getSettings(h.ctx.db)).visitorsApp).toBe(project.id)
      const password = (await getEnv(h.ctx, project.id)).UMAMI_PASSWORD!
      const { lanDomain } = await getSettings(h.ctx.db)
      const login = (pass: string) =>
        postJson(appHostname(project.name, lanDomain!), '/api/auth/login', {
          username: 'admin',
          password: pass,
        })
      const replaced = await eventuallyValue(async () => (await login(password)) === 200, 40)
      expect(replaced).toBe(true)
      expect(await login('umami')).toBe(401)
      // Hangar's client against the real API: a website with an id Hangar picks, a visit sent the
      // way the script sends it, and the numbers read back in the shapes the Visitors tab uses.
      const umami = createUmami(`http://${appHostname(project.name, lanDomain!)}`)
      const token = (await umami.login('admin', password))!
      const site = randomUUID()
      await umami.createWebsite(token, { id: site, name: 'it-site', domain: 'site.example.com' })
      expect(await umami.website(token, site)).toEqual({
        name: 'it-site',
        domain: 'site.example.com',
      })
      expect(await umami.website(token, randomUUID())).toBeNull()
      const sent = await postJson(appHostname(project.name, lanDomain!), '/api/send', {
        type: 'event',
        payload: {
          website: site,
          hostname: 'site.example.com',
          url: '/hello',
          referrer: 'https://news.ycombinator.com/',
          language: 'en',
          screen: '1920x1080',
        },
      })
      expect(sent).toBe(200)
      const range = { startAt: Date.now() - 3_600_000, endAt: Date.now() + 60_000 }
      const stats = await umami.stats(token, site, range)
      expect(stats.pageviews).toBe(1)
      expect(stats.visitors).toBe(1)
      expect(await umami.active(token, site)).toBe(1)
      const series = await umami.series(token, site, range, 'hour')
      expect(series.pageviews.reduce((n, p) => n + p.y, 0)).toBe(1)
      expect((await umami.top(token, site, range, 'path', 8))[0]).toMatchObject({ x: '/hello' })
      expect((await umami.top(token, site, range, 'referrer', 8))[0]).toMatchObject({
        x: 'news.ycombinator.com',
      })
    }
    // An app that needs https:// (D57) got a port on the Tailscale name, and answers there too.
    if (template.privateHttps) {
      const fresh = (await getProject(h.ctx.db, project.id))!
      expect(fresh.httpsPort).not.toBeNull()
      const viaHttps = await h.fetchPort(fresh.httpsPort!, 'hangar.test.ts.net')
      expect(viaHttps.status).toBeLessThan(400)
      // And it was told its own address, for apps that need to know it (Vaultwarden's DOMAIN).
      if (template.privateHttps.env) {
        const env = docker(
          'inspect',
          `hangar-app-${project.name}-${done.number}`,
          '--format',
          '{{json .Config.Env}}',
        )
        expect(env).toContain(
          `${template.privateHttps.env}=https://hangar.test.ts.net:${fresh.httpsPort}`,
        )
      }
    }
  })
})

function accepts(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 5_000 })
    const done = (ok: boolean) => {
      socket.destroy()
      resolve(ok)
    }
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
}

/** RakNet's unconnected ping: id 0x01, a time, the protocol's magic bytes, a client id. */
function raknetPing(host: string, port: number): Promise<boolean> {
  const magic = Buffer.from('00ffff00fefefefefdfdfdfd12345678', 'hex')
  const packet = Buffer.concat([Buffer.from([0x01]), Buffer.alloc(8), magic, Buffer.alloc(8)])
  return new Promise((resolve) => {
    const socket = createSocket('udp4')
    const done = (ok: boolean) => {
      clearTimeout(timer)
      socket.close()
      resolve(ok)
    }
    // 0x1c is the unconnected pong.
    socket.on('message', (reply) => done(reply[0] === 0x1c))
    socket.on('error', () => done(false))
    const timer = setTimeout(() => done(false), 2000)
    socket.send(packet, port, host)
  })
}

/** POSTs JSON through Traefik to an app's private address; resolves to the status code. */
function postJson(host: string, path: string, body: unknown): Promise<number> {
  const data = JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: 80,
        path,
        method: 'POST',
        headers: {
          host,
          'content-type': 'application/json',
          'content-length': data.length,
          // Umami ignores visits from clients that look like bots.
          'user-agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
        },
      },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      },
    )
    req.on('error', reject)
    req.end(data)
  })
}

/** Tries a check every few seconds for a minute: a server needs a moment after it is healthy. */
async function eventuallyValue(check: () => Promise<boolean>, tries = 20): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (await check()) return true
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
  return false
}

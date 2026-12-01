import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createProxy, renderRouting, type RoutingInput } from './proxy.ts'

const lanOnly: RoutingInput = {
  lanIp: '192.168.1.50',
  lanDomain: '192-168-1-50.sslip.io',
  defaultDomain: null,
  privateHostname: null,
  coreUrl: 'http://hangar-core:3000',
  proxyApiKey: 'test-key',
  apps: [
    { name: 'blog', target: { host: 'hangar-app-blog-3', port: 3000 } },
    { name: 'stopped', target: null },
  ],
}

describe('renderRouting', () => {
  it('routes the tower by hostname and bare IP, LAN only', () => {
    const { routers } = renderRouting(lanOnly).http
    expect(routers.tower).toMatchObject({
      entryPoints: ['web'],
      rule: 'Host(`tower.192-168-1-50.sslip.io`) || Host(`192.168.1.50`)',
      service: 'core',
    })
    expect(routers['tower-public']).toBeUndefined()
    expect(routers.hooks).toBeUndefined()
  })

  it('routes running apps to their current container', () => {
    const { routers, services } = renderRouting(lanOnly).http
    expect(routers['app-blog']).toEqual({
      entryPoints: ['web'],
      rule: 'Host(`blog.192-168-1-50.sslip.io`)',
      service: 'app-blog',
    })
    expect(services['app-blog']).toEqual({
      loadBalancer: { servers: [{ url: 'http://hangar-app-blog-3:3000' }] },
    })
  })

  it('leaves stopped apps to the LAN fallback', () => {
    const { routers, services } = renderRouting(lanOnly).http
    expect(routers['app-stopped']).toBeUndefined()
    expect(services['app-stopped']).toBeUndefined()
    expect(routers.fallback).toMatchObject({ entryPoints: ['web'], priority: 1, service: 'core' })
  })

  it('serves each app on its own public addresses, on the public entrypoint only', () => {
    const apps = [
      {
        name: 'site',
        hostnames: ['example.com', 'site.example.com', 'site.other.dev'],
        target: lanOnly.apps[0]!.target,
      },
      { name: 'private', hostnames: [], target: lanOnly.apps[0]!.target },
      { name: 'off', hostnames: ['off.example.com'], target: null },
    ]
    const { routers } = renderRouting({ ...lanOnly, defaultDomain: 'example.com', apps }).http
    expect(routers['public-site']).toEqual({
      entryPoints: ['public'],
      rule: 'Host(`example.com`) || Host(`site.example.com`) || Host(`site.other.dev`)',
      service: 'app-site',
    })
    expect(routers['app-private-public']).toBeUndefined()
    expect(routers['app-off-public']).toBeUndefined()
  })

  it('adds a webhook-only hooks route on the default domain', () => {
    const { routers } = renderRouting({ ...lanOnly, defaultDomain: 'example.com' }).http
    expect(routers.hooks).toMatchObject({
      entryPoints: ['public'],
      rule: 'Host(`hooks.example.com`) && PathPrefix(`/api/webhooks/`)',
    })
    expect(routers['tower-public']).toBeUndefined()
  })

  it('adds the Tailscale name to the tower, on the private entrypoint only (D40)', () => {
    const { routers } = renderRouting({
      ...lanOnly,
      defaultDomain: 'example.com',
      privateHostname: 'hangar.tail1234.ts.net',
    }).http
    expect(routers.tower).toMatchObject({
      entryPoints: ['web'],
      rule: 'Host(`tower.192-168-1-50.sslip.io`) || Host(`192.168.1.50`) || Host(`hangar.tail1234.ts.net`)',
    })
    const publicRules = Object.values(routers)
      .filter((r) => r.entryPoints.includes('public'))
      .map((r) => r.rule)
    expect(publicRules.join(' ')).not.toContain('ts.net')
    // HTTPS from `tailscale serve` arrives on the loopback-only entrypoint, marked as such.
    expect(routers['tower-private']).toMatchObject({
      entryPoints: ['private'],
      rule: 'Host(`hangar.tail1234.ts.net`)',
      service: 'core',
      middlewares: ['from-private'],
    })
  })

  it('serves an app over private HTTPS on an entrypoint of its own, loopback only (D57)', () => {
    const { routers, middlewares } = renderRouting({
      ...lanOnly,
      privateHostname: 'hangar.tail1234.ts.net',
      apps: [
        { name: 'vault', target: { host: 'hangar-app-vault-1', port: 80 }, httpsPort: 8401 },
        { name: 'blog', target: { host: 'hangar-app-blog-3', port: 3000 } },
        // Stopped: no route, so nothing answers on its port until it runs again.
        { name: 'asleep', target: null, httpsPort: 8402 },
      ],
    }).http
    expect(routers['https-vault']).toEqual({
      entryPoints: ['https8401'],
      rule: 'PathPrefix(`/`)',
      service: 'app-vault',
      middlewares: ['https-proto'],
    })
    // Tailscale ends TLS, so the app is told the page was https.
    expect(middlewares['https-proto']).toEqual({
      headers: { customRequestHeaders: { 'X-Forwarded-Proto': 'https' } },
    })
    expect(routers['https-blog']).toBeUndefined()
    expect(routers['https-asleep']).toBeUndefined()
    // The app keeps its ordinary private address too.
    expect(routers['app-vault']).toMatchObject({ entryPoints: ['web'] })
  })

  it('has no private entrypoint route without a Tailscale name', () => {
    expect(renderRouting(lanOnly).http.routers['tower-private']).toBeUndefined()
  })

  it('never sends public traffic to core except through hooks and address checks', () => {
    const { routers } = renderRouting({ ...lanOnly, defaultDomain: 'example.com' }).http
    const publicToCore = Object.entries(routers)
      .filter(([, r]) => r.entryPoints.includes('public') && r.service === 'core')
      .map(([name]) => name)
    expect(publicToCore).toEqual(['address-check', 'hooks'])
    expect(routers['address-check']).toMatchObject({
      rule: 'PathPrefix(`/.well-known/hangar-check/`)',
    })
  })

  it('tags every route to core with the entrypoint it came from', () => {
    const { routers } = renderRouting({ ...lanOnly, defaultDomain: 'example.com' }).http
    for (const router of Object.values(routers).filter((r) => r.service === 'core')) {
      expect(router.middlewares).toEqual([
        router.entryPoints.includes('public') ? 'from-public' : 'from-web',
      ])
    }
  })
})

describe('createProxy().apply', () => {
  it('writes the file once and skips identical rewrites', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'hangar-proxy-'))
    const proxy = createProxy({ dynamicDir: dir, apiKey: 'test-key', apiUrl: 'http://unused' })
    const config = renderRouting(lanOnly)

    expect(await proxy.apply(config)).toBe(true)
    expect(await proxy.apply(config)).toBe(false)
    expect(await readdir(dir)).toEqual(['hangar.yml'])
    expect(await readFile(path.join(dir, 'hangar.yml'), 'utf8')).toContain('app-blog')
  })
})

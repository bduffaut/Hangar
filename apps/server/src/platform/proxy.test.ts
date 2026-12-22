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

  it('answers blocked addresses itself, above every router, but never on the dashboard’s own way in (D101)', () => {
    expect(Object.keys(renderRouting(lanOnly).http.routers).join()).not.toContain('blocked')
    const { routers } = renderRouting({ ...lanOnly, blocked: ['203.0.113.7'] }).http
    const names = Object.keys(routers).filter((n) => n.startsWith('hangar-blocked'))
    expect(names).toHaveLength(3)
    for (const name of names) {
      expect(routers[name]).toMatchObject({ service: 'noop@internal', priority: 100_000 })
      expect(routers[name]!.entryPoints).not.toContain('private')
    }
    expect(routers['hangar-blocked']!.rule).toContain('Cf-Connecting-Ip')
    expect(routers['hangar-blocked-direct']!.rule).toBe('ClientIP(`203.0.113.7`)')
    // Port 443 only looks at routers with TLS.
    expect(routers['hangar-blocked-secure']!.tls).toEqual({})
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

  it('spreads visits across an app’s copies, health-checked only with a path (D84)', () => {
    const target = { host: 'hangar-app-blog-3', port: 3000 }
    const copies = ['hangar-app-blog-3-r2', 'hangar-app-blog-3-r3']
    const checked = renderRouting({
      ...lanOnly,
      apps: [{ name: 'blog', target, copies, healthPath: '/healthz' }],
    }).http.services['app-blog']
    expect(checked).toEqual({
      loadBalancer: {
        servers: [
          { url: 'http://hangar-app-blog-3:3000' },
          { url: 'http://hangar-app-blog-3-r2:3000' },
          { url: 'http://hangar-app-blog-3-r3:3000' },
        ],
        healthCheck: { path: '/healthz', interval: '10s', timeout: '3s' },
      },
    })
    const unchecked = renderRouting({
      ...lanOnly,
      apps: [{ name: 'blog', target, copies, healthPath: null }],
    }).http.services['app-blog']
    expect(unchecked?.loadBalancer.servers).toHaveLength(3)
    expect(unchecked?.loadBalancer.healthCheck).toBeUndefined()
    // One copy with a path is not checked: a single app keeps today's behaviour.
    const single = renderRouting({
      ...lanOnly,
      apps: [{ name: 'blog', target, copies: [], healthPath: '/healthz' }],
    }).http.services['app-blog']
    expect(single).toEqual({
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
      middlewares: ['own-cookies-guard', 'https-proto'],
    })
    // Cookies ignore ports, so the app must not be handed the Control Tower's session.
    expect(middlewares['own-cookies-guard']).toMatchObject({
      plugin: {
        hangarvisits: {
          stripCookies: expect.arrayContaining(['hangar_session', '__Host-hangar_session']),
        },
      },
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

  describe('visitor tracking (D59)', () => {
    const site = '0b6f3c1e-8a2d-4c5b-9e7f-1a2b3c4d5e6f'
    const umami = { host: 'hangar-app-umami-1', port: 3000 }
    const apps = [
      {
        name: 'blog',
        hostnames: ['blog.example.com', 'example.com'],
        target: lanOnly.apps[0]!.target,
        visitorsSiteId: site,
      },
      { name: 'quiet', hostnames: ['quiet.example.com'], target: lanOnly.apps[0]!.target },
      { name: 'home', hostnames: [], target: lanOnly.apps[0]!.target, visitorsSiteId: site },
    ]
    const tracked = { ...lanOnly, apps, visitors: { target: umami, pluginReady: true } }

    it('adds the script to a tracked site and sends only its two paths to Umami', () => {
      const { routers, middlewares, services } = renderRouting(tracked).http
      expect(routers['public-blog']!.middlewares).toEqual(['visits-page-blog'])
      expect(middlewares['visits-page-blog']).toEqual({
        plugin: {
          hangarvisits: { websiteId: site, scriptPath: '/_hangar/visits/script.js' },
        },
      })
      expect(routers['visits-blog']).toEqual({
        entryPoints: ['public'],
        rule: '(Host(`blog.example.com`) || Host(`example.com`)) && (Path(`/_hangar/visits/script.js`) || Path(`/_hangar/visits/api/send`))',
        priority: 10_000,
        service: 'visits-collector',
        middlewares: ['visits-strip'],
      })
      expect(middlewares['visits-strip']).toEqual({
        stripPrefix: { prefixes: ['/_hangar/visits'] },
      })
      expect(services['visits-collector']).toEqual({
        loadBalancer: { servers: [{ url: 'http://hangar-app-umami-1:3000' }] },
      })
      // Not tracked, or not public: nothing changes.
      expect(routers['public-quiet']!.middlewares).toBeUndefined()
      expect(routers['visits-quiet']).toBeUndefined()
      expect(routers['visits-home']).toBeUndefined()
      // Umami's console is never on a public entrypoint.
      expect(
        Object.values(routers).filter(
          (r) => r.service === 'visits-collector' && !r.rule.includes('/_hangar/visits/'),
        ),
      ).toEqual([])
    })

    it('tracks nothing until the plugin loaded, or while Umami is not running', () => {
      for (const visitors of [
        { target: umami, pluginReady: false },
        { target: null, pluginReady: true },
      ]) {
        const { routers, services } = renderRouting({ ...tracked, visitors }).http
        expect(routers['public-blog']!.middlewares).toBeUndefined()
        expect(routers['visits-blog']).toBeUndefined()
        expect(services['visits-collector']).toBeUndefined()
      }
    })

    it('keeps a project named strip from replacing the shared middleware', () => {
      const strip = { ...apps[0]!, name: 'strip', hostnames: ['strip.example.com'] }
      const { middlewares } = renderRouting({ ...tracked, apps: [...apps, strip] }).http
      expect(middlewares['visits-strip']).toEqual({
        stripPrefix: { prefixes: ['/_hangar/visits'] },
      })
    })

    it('gives a hidden app (a new Umami) no route, only its service', () => {
      const hidden = { name: 'umami', hostnames: [], target: umami, httpsPort: 8401, hidden: true }
      const { routers, services } = renderRouting({ ...lanOnly, apps: [hidden] }).http
      expect(services['app-umami']).toBeDefined()
      expect(Object.values(routers).filter((r) => r.service === 'app-umami')).toEqual([])
    })

    it('always has the check router that tells core whether the plugin loaded', () => {
      const { routers, middlewares } = renderRouting(lanOnly).http
      expect(routers['hangar-visits-check']).toMatchObject({
        entryPoints: ['traefik'],
        service: 'noop@internal',
        middlewares: ['hangar-visits-check'],
      })
      expect(middlewares['hangar-visits-check']).toHaveProperty('plugin.hangarvisits')
    })
  })

  describe('acme (D80)', () => {
    const apps = [
      {
        name: 'blog',
        hostnames: ['blog.example.com'],
        target: lanOnly.apps[0]!.target,
        visitorsSiteId: '0b6f3c1e-8a2d-4c5b-9e7f-1a2b3c4d5e6f',
      },
      { name: 'home', hostnames: [], target: lanOnly.apps[0]!.target },
    ]
    const acme: RoutingInput = {
      ...lanOnly,
      defaultDomain: 'example.com',
      apps,
      visitors: { target: { host: 'hangar-app-umami-1', port: 3000 }, pluginReady: true },
      https: { mode: 'acme', staging: false },
    }

    it("serves each public address on port 443 with a Let's Encrypt certificate", () => {
      const { routers } = renderRouting(acme).http
      expect(routers.secure_public_blog).toEqual({
        entryPoints: ['websecure'],
        rule: 'Host(`blog.example.com`)',
        service: 'app-blog',
        middlewares: ['visits-page-blog'],
        tls: { certResolver: 'letsencrypt' },
      })
      expect(routers.secure_visits_blog).toMatchObject({
        entryPoints: ['websecure'],
        service: 'visits-collector',
      })
      expect(routers.secure_hooks).toMatchObject({ service: 'core', middlewares: ['from-secure'] })
      expect(routers['secure_address-check']).toMatchObject({ service: 'core' })
      // The tunnel's routes stay, and an app with no public address gets nothing new.
      expect(routers['public-blog']!.entryPoints).toEqual(['public'])
      expect(Object.keys(routers).filter((n) => n.includes('home'))).toEqual(['app-home'])
    })

    it('sends plain HTTP for a public address to https, and nothing else', () => {
      const { routers, middlewares } = renderRouting(acme).http
      expect(routers.tohttps_blog).toEqual({
        entryPoints: ['web'],
        rule: 'Host(`blog.example.com`)',
        service: 'noop@internal',
        middlewares: ['to-https'],
      })
      expect(middlewares['to-https']).toEqual({
        redirectScheme: { scheme: 'https', permanent: true },
      })
      expect(routers.tower!.middlewares).toEqual(['from-web'])
    })

    it('uses the test service when asked to', () => {
      const { routers } = renderRouting({ ...acme, https: { mode: 'acme', staging: true } }).http
      expect(routers.secure_public_blog!.tls).toEqual({ certResolver: 'letsencrypt-staging' })
    })

    it('opens nothing on port 443 in any other mode', () => {
      for (const mode of ['tailscale', 'cloudflare', 'off'] as const) {
        const { routers, middlewares } = renderRouting({
          ...acme,
          https: { mode, staging: false },
        }).http
        expect(Object.values(routers).filter((r) => r.entryPoints.includes('websecure'))).toEqual(
          [],
        )
        expect(middlewares['to-https']).toBeUndefined()
      }
    })

    it('never sends traffic on port 443 to core except hooks and address checks', () => {
      const { routers } = renderRouting(acme).http
      const toCore = Object.entries(routers)
        .filter(([, r]) => r.entryPoints.includes('websecure') && r.service === 'core')
        .map(([name]) => name)
      expect(toCore.sort()).toEqual(['secure_address-check', 'secure_hooks'])
    })
  })

  it('tags every route to core with the entrypoint it came from', () => {
    const { routers } = renderRouting({ ...lanOnly, defaultDomain: 'example.com' }).http
    for (const router of Object.values(routers).filter((r) => r.service === 'core')) {
      expect(router.middlewares).toEqual([
        router.entryPoints.includes('public') || router.entryPoints.includes('websecure')
          ? 'from-public'
          : 'from-web',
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

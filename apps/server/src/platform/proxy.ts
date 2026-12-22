import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { appHostname, hooksHostname, httpsEntrypoint, towerHostname } from '@hangar/shared'
import type { HttpsMode } from '@hangar/shared/config'

/** Public path that answers a reachability check; core decides whether the token is real. */
export const ADDRESS_CHECK_PATH = '/.well-known/hangar-check/'
import { stringify } from 'yaml'
import { blockedRules } from './net.ts'

export interface AppRoute {
  name: string
  /** Public addresses, served on the public entrypoint only (they arrive through the tunnel). */
  hostnames?: string[]
  /** null when the app has no running container; the fallback router then sends LAN visitors to core. */
  target: { host: string; port: number } | null
  /** Its other running copies (D84), on the same port: Traefik spreads visits across them all. */
  copies?: string[]
  /** With copies, the path Traefik checks every few seconds to leave out a copy that stopped answering. */
  healthPath?: string | null
  /** Its private HTTPS port on the Tailscale name (D57): `tailscale serve` passes to it on loopback. */
  httpsPort?: number | null
  /** Its website in Umami, when its public addresses are counted (D59). */
  visitorsSiteId?: string | null
  /**
   * Reachable by core only: its service exists (deploys can wait for it) but no router leads to
   * it. A new Umami stays hidden until Hangar has replaced its well-known password (D59).
   */
  hidden?: boolean
}

export interface RoutingInput {
  lanIp: string
  lanDomain: string
  /** Home of hooks.<domain>, the only part of Hangar itself on the internet. */
  defaultDomain: string | null
  /**
   * The machine's Tailscale name (D40). `tailscale serve` brings HTTPS for it to the `web`
   * entrypoint; the dashboard is never routed on the public entrypoint.
   */
  privateHostname: string | null
  coreUrl: string
  /** Traefik's API answers only requests carrying this key, so apps cannot read the routing table. */
  proxyApiKey: string
  apps: AppRoute[]
  /**
   * Visitor tracking (D59): where Umami answers, and whether Traefik loaded Hangar's middleware.
   * Sites are only tracked when both are there, so a broken plugin never takes a site down.
   */
  visitors?: { target: { host: string; port: number } | null; pluginReady: boolean }
  /**
   * hangar.yml's proxy.https. With acme, every public address is also served on port 443 with a
   * Let's Encrypt certificate, and plain HTTP for it is sent there (D80).
   */
  https?: { mode: HttpsMode; staging: boolean }
  /** Addresses to turn away before any app sees them (D101), as `parseBlock` writes them. */
  blocked?: string[]
}

interface Router {
  entryPoints: string[]
  rule: string
  service: string
  priority?: number
  middlewares?: string[]
  tls?: { certResolver?: string }
}

interface Service {
  loadBalancer: {
    servers: { url: string }[]
    healthCheck?: { path: string; interval: string; timeout: string }
  }
}

interface HeaderMiddleware {
  headers: { customRequestHeaders: Record<string, string> }
}

type Middleware =
  | HeaderMiddleware
  | { redirectScheme: { scheme: 'https'; permanent: boolean } }
  | { stripPrefix: { prefixes: string[] } }
  | {
      plugin: {
        [VISITS_PLUGIN]: { websiteId: string; scriptPath: string } | { stripCookies: string[] }
      }
    }

export interface DynamicConfig {
  http: {
    routers: Record<string, Router>
    services: Record<string, Service>
    middlewares: Record<string, Middleware>
  }
}

/**
 * Visitor tracking (D59). A tracked site serves Umami's script and takes its visits on its own
 * address, under this path, so pages need no other origin and the rest of Umami stays private.
 */
export const VISITS_PREFIX = '/_hangar/visits'
export const VISITS_SCRIPT = `${VISITS_PREFIX}/script.js`
export const VISITS_COLLECT = `${VISITS_PREFIX}/api/send`
/** The local plugin's name in Traefik's static config (`installer/traefik.yml`). */
export const VISITS_PLUGIN = 'hangarvisits'
/**
 * A router that never matches, using the plugin: Traefik reports it enabled only when the plugin
 * loaded, which is how core knows it may track sites.
 */
export const VISITS_CHECK_ROUTER = 'hangar-visits-check'
const VISITS_CHECK_SITE = '00000000-0000-4000-8000-000000000000'
const VISITS_SERVICE = 'visits-collector'
const VISITS_STRIP = 'visits-strip'

/** Answers blocked addresses (D101). The watch knows their requests in the log by this name. */
export const BLOCKED_ROUTER = 'hangar-blocked'

/** Set by Traefik on every request to core, overwriting anything the client sent. */
export const ENTRYPOINT_HEADER = 'X-Hangar-Entrypoint'

/** Carries the key that opens Traefik's API. */
export const PROXY_API_KEY_HEADER = 'X-Hangar-Proxy-Key'

/** The browser's sign-in to Hangar, and a sign-in with GitHub under way. */
export const SESSION_COOKIE = 'hangar_session'
export const FLOW_COOKIE = 'hangar_github_flow'
/** Both names of each: plain, and with the prefix used over HTTPS. */
const OWN_COOKIES = [SESSION_COOKIE, FLOW_COOKIE].flatMap((name) => [name, `__Host-${name}`])

const CORE = 'core'
const FROM_WEB = 'from-web'
const FROM_PUBLIC = 'from-public'
const FROM_PRIVATE = 'from-private'
const FROM_SECURE = 'from-secure'
const OWN_COOKIES_GUARD = 'own-cookies-guard'
const HTTPS_PROTO = 'https-proto'
const TO_HTTPS = 'to-https'

/** Traefik's entrypoint on port 443 for acme (D80), in `installer/traefik.yml`. */
export const SECURE_ENTRYPOINT = 'websecure'
/** The certificate resolvers declared in `installer/traefik.yml`: Let's Encrypt and its test service. */
export const ACME_RESOLVER = 'letsencrypt'
export const ACME_STAGING_RESOLVER = 'letsencrypt-staging'

const host = (hostname: string) => `Host(\`${hostname}\`)`
const loadBalancer = (url: string): Service => ({ loadBalancer: { servers: [{ url }] } })
const entrypointHeader = (value: string): HeaderMiddleware => ({
  headers: { customRequestHeaders: { [ENTRYPOINT_HEADER]: value } },
})

export const appServiceName = (projectName: string) => `app-${projectName}`

/** The URL Traefik forwards an app's traffic to. `waitForService` matches it exactly. */
export const appUpstreamUrl = (target: { host: string; port: number }) =>
  `http://${target.host}:${target.port}`

/**
 * An app's service: its first copy, then its other copies (D84). Traefik sends each visit to the
 * next server in turn. With copies and a health check path, it also asks each copy every 10 s and
 * leaves out one that stops answering until it answers again; the first copy alone is never
 * checked, so a single app keeps today's behaviour.
 */
function appService(
  target: { host: string; port: number },
  copies: string[],
  healthPath: string | null,
): Service {
  const servers = [target.host, ...copies].map((host) => ({
    url: appUpstreamUrl({ host, port: target.port }),
  }))
  return {
    loadBalancer: {
      servers,
      ...(copies.length && healthPath
        ? { healthCheck: { path: healthPath, interval: '10s', timeout: '3s' } }
        : {}),
    },
  }
}

export function renderRouting(input: RoutingInput): DynamicConfig {
  const { lanIp, lanDomain, defaultDomain } = input
  const routers: Record<string, Router> = {}
  const services: Record<string, Service> = { [CORE]: loadBalancer(input.coreUrl) }
  const middlewares: Record<string, Middleware> = {
    [FROM_WEB]: entrypointHeader('web'),
    [FROM_PUBLIC]: entrypointHeader('public'),
    [FROM_PRIVATE]: entrypointHeader('private'),
    // Port 443 without Cloudflare in front: public, but its client address header means nothing.
    [FROM_SECURE]: entrypointHeader('websecure'),
    // Tailscale ends TLS before the request reaches the proxy, so the app is told it was https.
    [HTTPS_PROTO]: {
      headers: { customRequestHeaders: { 'X-Forwarded-Proto': 'https' } },
    },
  }

  routers['proxy-api'] = {
    entryPoints: ['traefik'],
    rule: `Header(\`${PROXY_API_KEY_HEADER}\`, \`${input.proxyApiKey}\`) && PathPrefix(\`/api\`)`,
    service: 'api@internal',
  }

  routers.tower = {
    entryPoints: ['web'],
    rule: [towerHostname(lanDomain), lanIp, input.privateHostname]
      .filter((h): h is string => !!h)
      .map(host)
      .join(' || '),
    service: CORE,
    middlewares: [FROM_WEB],
  }
  // HTTPS on the Tailscale name: `tailscale serve` ends TLS and passes requests to the `private`
  // entrypoint, which listens on the machine's loopback only (D40). Core trusts the entrypoint
  // header to know the browser used HTTPS.
  if (input.privateHostname) {
    routers['tower-private'] = {
      entryPoints: ['private'],
      rule: host(input.privateHostname),
      service: CORE,
      middlewares: [FROM_PRIVATE],
    }
  }
  // Unknown or stopped apps on the LAN get a friendly page from core. Public traffic gets Traefik's plain 404.
  routers.fallback = {
    entryPoints: ['web'],
    rule: 'PathPrefix(`/`)',
    priority: 1,
    service: CORE,
    middlewares: [FROM_WEB],
  }

  // Any public address can answer Hangar's reachability check; core only confirms tokens it issued.
  routers['address-check'] = {
    entryPoints: ['public'],
    rule: `PathPrefix(\`${ADDRESS_CHECK_PATH}\`)`,
    priority: 10_000,
    service: CORE,
    middlewares: [FROM_PUBLIC],
  }

  if (defaultDomain) {
    routers.hooks = {
      entryPoints: ['public'],
      rule: `${host(hooksHostname(defaultDomain))} && PathPrefix(\`/api/webhooks/\`)`,
      service: CORE,
      middlewares: [FROM_PUBLIC],
    }
  }

  // acme (D80): the internet reaches port 443 directly, so every public router gets a twin there
  // with a certificate. Names use `_`, which no project name has, so they never collide.
  const tls =
    input.https?.mode === 'acme'
      ? { certResolver: input.https.staging ? ACME_STAGING_RESOLVER : ACME_RESOLVER }
      : null
  const secureTwin = (name: string, router: Router) => {
    if (!tls) return
    const middlewares = router.middlewares?.map((m) => (m === FROM_PUBLIC ? FROM_SECURE : m))
    routers[`secure_${name}`] = {
      ...router,
      ...(middlewares ? { middlewares } : {}),
      entryPoints: [SECURE_ENTRYPOINT],
      tls,
    }
  }
  secureTwin('address-check', routers['address-check'])
  if (routers.hooks) secureTwin('hooks', routers.hooks)
  if (tls) middlewares[TO_HTTPS] = { redirectScheme: { scheme: 'https', permanent: true } }

  // Blocked addresses (D101) meet a router above all others. Traefik answers them itself with an
  // empty 418, so they cost no app anything. Only where visitors from outside arrive: the
  // dashboard's own `private` entrypoint is never touched, so nobody can lock themselves out.
  const blocked = blockedRules(input.blocked ?? [])
  if (blocked) {
    routers[BLOCKED_ROUTER] = {
      entryPoints: ['public'],
      rule: blocked.tunnel,
      priority: 100_000,
      service: 'noop@internal',
    }
    routers[`${BLOCKED_ROUTER}-direct`] = {
      entryPoints: ['web'],
      rule: blocked.direct,
      priority: 100_000,
      service: 'noop@internal',
    }
    // Port 443 only matches routers with TLS. No resolver: it never asks for a certificate.
    routers[`${BLOCKED_ROUTER}-secure`] = {
      entryPoints: [SECURE_ENTRYPOINT],
      rule: blocked.direct,
      priority: 100_000,
      service: 'noop@internal',
      tls: {},
    }
  }

  middlewares[VISITS_CHECK_ROUTER] = {
    plugin: { [VISITS_PLUGIN]: { websiteId: VISITS_CHECK_SITE, scriptPath: VISITS_SCRIPT } },
  }
  routers[VISITS_CHECK_ROUTER] = {
    entryPoints: ['traefik'],
    rule: host('visits-check.invalid'),
    service: 'noop@internal',
    middlewares: [VISITS_CHECK_ROUTER],
  }
  const collector = input.visitors?.pluginReady ? input.visitors.target : null

  const apps = [...input.apps].sort((a, b) => a.name.localeCompare(b.name))
  for (const app of apps) {
    if (!app.target) continue
    const service = appServiceName(app.name)
    services[service] = appService(app.target, app.copies ?? [], app.healthPath ?? null)
    if (app.hidden) continue
    routers[`app-${app.name}`] = {
      entryPoints: ['web'],
      rule: host(appHostname(app.name, lanDomain)),
      service,
    }
    // Private HTTPS (D57): an entrypoint of its own per app, on the computer's loopback, so no Host
    // matching is needed and Tailscale only has to pass the port through.
    if (app.httpsPort) {
      // Cookies ignore ports, and this app shares the dashboard's name: it must not be handed
      // its visitors' Hangar sessions. If the plugin did not load, Traefik drops this route.
      middlewares[OWN_COOKIES_GUARD] = {
        plugin: { [VISITS_PLUGIN]: { stripCookies: OWN_COOKIES } },
      }
      routers[`https-${app.name}`] = {
        entryPoints: [httpsEntrypoint(app.httpsPort)],
        rule: 'PathPrefix(`/`)',
        service,
        middlewares: [OWN_COOKIES_GUARD, HTTPS_PROTO],
      }
    }
    if (app.hostnames?.length) {
      // A prefix of its own: `app-<name>-public` would collide with a project named `<name>-public`.
      const publicRouter: Router = {
        entryPoints: ['public'],
        rule: app.hostnames.map(host).join(' || '),
        service,
      }
      routers[`public-${app.name}`] = publicRouter
      if (tls) {
        // Plain HTTP for a public address goes to https; Let's Encrypt itself uses port 443.
        routers[`tohttps_${app.name}`] = {
          entryPoints: ['web'],
          rule: app.hostnames.map(host).join(' || '),
          service: 'noop@internal',
          middlewares: [TO_HTTPS],
        }
      }
      if (collector && app.visitorsSiteId) {
        // The page gets Umami's script; the script and its visits go to Umami, nothing else does.
        services[VISITS_SERVICE] = loadBalancer(appUpstreamUrl(collector))
        middlewares[VISITS_STRIP] = { stripPrefix: { prefixes: [VISITS_PREFIX] } }
        // `visits-page-`: no project name can turn it into `visits-strip`.
        middlewares[`visits-page-${app.name}`] = {
          plugin: {
            [VISITS_PLUGIN]: { websiteId: app.visitorsSiteId, scriptPath: VISITS_SCRIPT },
          },
        }
        publicRouter.middlewares = [`visits-page-${app.name}`]
        const visitsRouter: Router = {
          entryPoints: ['public'],
          rule: `(${app.hostnames.map(host).join(' || ')}) && (Path(\`${VISITS_SCRIPT}\`) || Path(\`${VISITS_COLLECT}\`))`,
          priority: 10_000,
          service: VISITS_SERVICE,
          middlewares: [VISITS_STRIP],
        }
        routers[`visits-${app.name}`] = visitsRouter
        secureTwin(`visits_${app.name}`, visitsRouter)
      }
      // After the visitor middleware is set, so the twin counts visits too.
      secureTwin(`public_${app.name}`, publicRouter)
    }
  }

  return { http: { routers, services, middlewares } }
}

const FILE_HEADER = '# Generated by Hangar from its database. Manual edits are overwritten.\n'

export function createProxy(options: { dynamicDir: string; apiUrl: string; apiKey: string }) {
  const file = path.join(options.dynamicDir, 'hangar.yml')

  return {
    /** Writes the routing file atomically. Returns false when nothing changed. */
    async apply(config: DynamicConfig): Promise<boolean> {
      const content = FILE_HEADER + stringify(config)
      const current = await readFile(file, 'utf8').catch(() => null)
      if (current === content) return false
      await mkdir(options.dynamicDir, { recursive: true })
      // Traefik only loads .yml/.yaml/.toml files, so the temp file is ignored until renamed.
      const temp = path.join(options.dynamicDir, `.hangar.${randomBytes(4).toString('hex')}.tmp`)
      await writeFile(temp, content)
      await rename(temp, file)
      return true
    },

    /** Whether Traefik loaded Hangar's visitor tracking middleware (D59). */
    async visitsPluginReady(): Promise<boolean> {
      const endpoint = `${options.apiUrl}/api/http/routers/${VISITS_CHECK_ROUTER}@file`
      const response = await fetch(endpoint, {
        headers: { [PROXY_API_KEY_HEADER]: options.apiKey },
        signal: AbortSignal.timeout(3000),
      }).catch(() => null)
      if (!response?.ok) return false
      const body = (await response.json().catch(() => null)) as { status?: string } | null
      return body?.status === 'enabled'
    },

    /** Resolves once Traefik reports that `service` forwards to `url`. */
    async waitForService(service: string, url: string, timeoutMs = 10_000): Promise<void> {
      const deadline = Date.now() + timeoutMs
      const endpoint = `${options.apiUrl}/api/http/services/${service}@file`
      while (Date.now() < deadline) {
        const response = await fetch(endpoint, {
          headers: { [PROXY_API_KEY_HEADER]: options.apiKey },
        }).catch(() => null)
        if (response?.ok) {
          const body = (await response.json()) as Partial<Service>
          if (body.loadBalancer?.servers?.some((server) => server.url === url)) return
        }
        await sleep(200)
      }
      throw new Error(
        `Traefik did not pick up the route for ${service} within ${timeoutMs / 1000}s`,
      )
    },

    /** Waits until Traefik no longer sends any of `service`'s visits to `urls` (D84). */
    async waitForServiceWithout(
      service: string,
      urls: string[],
      timeoutMs = 10_000,
    ): Promise<void> {
      const deadline = Date.now() + timeoutMs
      const endpoint = `${options.apiUrl}/api/http/services/${service}@file`
      while (Date.now() < deadline) {
        const response = await fetch(endpoint, {
          headers: { [PROXY_API_KEY_HEADER]: options.apiKey },
        }).catch(() => null)
        if (response?.status === 404) return
        if (response?.ok) {
          const body = (await response.json()) as Partial<Service>
          if (!body.loadBalancer?.servers?.some((server) => urls.includes(server.url ?? ''))) return
        }
        await sleep(200)
      }
      throw new Error(`Traefik still routed to a copy of ${service} after ${timeoutMs / 1000}s`)
    },
  }
}

export type Proxy = ReturnType<typeof createProxy>

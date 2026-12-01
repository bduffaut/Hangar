import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { appHostname, hooksHostname, httpsEntrypoint, towerHostname } from '@hangar/shared'

/** Public path that answers a reachability check; core decides whether the token is real. */
export const ADDRESS_CHECK_PATH = '/.well-known/hangar-check/'
import { stringify } from 'yaml'

export interface AppRoute {
  name: string
  /** Public addresses, served on the public entrypoint only (they arrive through the tunnel). */
  hostnames?: string[]
  /** null when the app has no running container; the fallback router then sends LAN visitors to core. */
  target: { host: string; port: number } | null
  /** Its private HTTPS port on the Tailscale name (D57): `tailscale serve` passes to it on loopback. */
  httpsPort?: number | null
}

export interface RoutingInput {
  lanIp: string
  lanDomain: string
  /** Home of hooks.<domain>, the only part of Hangar itself on the internet. */
  defaultDomain: string | null
  /**
   * The machine's Tailscale name (D40). `tailscale serve` brings HTTPS for it to the `web`
   * entrypoint; the Control Tower is never routed on the public entrypoint.
   */
  privateHostname: string | null
  coreUrl: string
  /** Traefik's API answers only requests carrying this key, so apps cannot read the routing table. */
  proxyApiKey: string
  apps: AppRoute[]
}

interface Router {
  entryPoints: string[]
  rule: string
  service: string
  priority?: number
  middlewares?: string[]
}

interface Service {
  loadBalancer: { servers: { url: string }[] }
}

interface HeaderMiddleware {
  headers: { customRequestHeaders: Record<string, string> }
}

export interface DynamicConfig {
  http: {
    routers: Record<string, Router>
    services: Record<string, Service>
    middlewares: Record<string, HeaderMiddleware>
  }
}

/** Set by Traefik on every request to core, overwriting anything the client sent. */
export const ENTRYPOINT_HEADER = 'X-Hangar-Entrypoint'

/** Carries the key that opens Traefik's API. */
export const PROXY_API_KEY_HEADER = 'X-Hangar-Proxy-Key'

const CORE = 'core'
const FROM_WEB = 'from-web'
const FROM_PUBLIC = 'from-public'
const FROM_PRIVATE = 'from-private'
const HTTPS_PROTO = 'https-proto'

const host = (hostname: string) => `Host(\`${hostname}\`)`
const loadBalancer = (url: string): Service => ({ loadBalancer: { servers: [{ url }] } })
const entrypointHeader = (value: string): HeaderMiddleware => ({
  headers: { customRequestHeaders: { [ENTRYPOINT_HEADER]: value } },
})

export const appServiceName = (projectName: string) => `app-${projectName}`

/** The URL Traefik forwards an app's traffic to. `waitForService` matches it exactly. */
export const appUpstreamUrl = (target: { host: string; port: number }) =>
  `http://${target.host}:${target.port}`

export function renderRouting(input: RoutingInput): DynamicConfig {
  const { lanIp, lanDomain, defaultDomain } = input
  const routers: Record<string, Router> = {}
  const services: Record<string, Service> = { [CORE]: loadBalancer(input.coreUrl) }
  const middlewares = {
    [FROM_WEB]: entrypointHeader('web'),
    [FROM_PUBLIC]: entrypointHeader('public'),
    [FROM_PRIVATE]: entrypointHeader('private'),
    // Tailscale ends TLS before the request reaches the proxy, so the app is told it was https.
    [HTTPS_PROTO]: {
      headers: { customRequestHeaders: { 'X-Forwarded-Proto': 'https' } },
    } as HeaderMiddleware,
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

  const apps = [...input.apps].sort((a, b) => a.name.localeCompare(b.name))
  for (const app of apps) {
    if (!app.target) continue
    const service = appServiceName(app.name)
    services[service] = loadBalancer(appUpstreamUrl(app.target))
    routers[`app-${app.name}`] = {
      entryPoints: ['web'],
      rule: host(appHostname(app.name, lanDomain)),
      service,
    }
    // Private HTTPS (D57): an entrypoint of its own per app, on the computer's loopback, so no Host
    // matching is needed and Tailscale only has to pass the port through.
    if (app.httpsPort) {
      routers[`https-${app.name}`] = {
        entryPoints: [httpsEntrypoint(app.httpsPort)],
        rule: 'PathPrefix(`/`)',
        service,
        middlewares: [HTTPS_PROTO],
      }
    }
    if (app.hostnames?.length) {
      // A prefix of its own: `app-<name>-public` would collide with a project named `<name>-public`.
      routers[`public-${app.name}`] = {
        entryPoints: ['public'],
        rule: app.hostnames.map(host).join(' || '),
        service,
      }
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
  }
}

export type Proxy = ReturnType<typeof createProxy>

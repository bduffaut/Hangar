import { lookup } from 'node:dns/promises'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import { type Endpoint, MAX_STREAMS_PER_USER } from '@hangar/shared'
import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify'
import { z } from 'zod'
import type { Ctx } from '../context.ts'
import { UserError } from '../errors.ts'
import {
  type AuthenticatedSession,
  csrfTokenFor,
  isSessionCurrent,
  isValidCsrfToken,
  resolveSession,
} from '../modules/auth/service.ts'
import { isPendingCheck } from '../modules/settings/reachability.ts'
import {
  ADDRESS_CHECK_PATH,
  ENTRYPOINT_HEADER,
  FLOW_COOKIE,
  SESSION_COOKIE,
} from '../platform/proxy.ts'
import {
  type AccessPolicyCache,
  classifyRequest,
  createAccessPolicy,
  normalizeHost,
} from './access.ts'
import { describeFault } from './faults.ts'
import { type EventStream, openEventStream } from './sse.ts'

export { SESSION_COOKIE }
// Over HTTPS the browser only accepts a __Host- cookie from this exact host, so an app on a sibling
// name (blog.example.com) cannot plant a session cookie for hangar.example.com.
const SECURE_SESSION_COOKIE = `__Host-${SESSION_COOKIE}`
/** How often a long-lived stream checks that its session is still valid. */
const STREAM_RECHECK_MS = 60_000
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthenticatedSession | null
  }
}

/** What route modules receive. */
export interface Http {
  app: FastifyInstance
  ctx: Ctx
  access: AccessPolicyCache
  /** Unknown page paths get the dashboard's index.html (its router takes over) while `available`. */
  enableDashboardFallback(available: () => boolean): void
  /**
   * Lets the container named `host` call `path` straight on core, past the proxy-only and
   * hostname checks: a module's own service, such as Prometheus scraping core (D81). The route
   * still checks its own token; this only lets the request reach it.
   */
  allowInternal(path: string, host: string): void
  /**
   * Lets a program that is not a browser POST to `path` with a Bearer key (D100). It sends no
   * Origin, which every other change needs. A request that has an Origin came from a browser and is
   * checked as always. The route must sign the key in itself and never read the session cookie.
   */
  allowKeySignIn(path: string): void
}

const APP_NOT_RUNNING_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>App not running</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#222}</style>
</head><body><h1>This app isn't running</h1>
<p>Nothing is deployed at this address right now, or the app has been stopped.
Open the dashboard to check its status.</p></body></html>`

/**
 * Addresses of Traefik, the only proxy in front of core. Other peers on the hangar network (app
 * containers) can reach core directly, and must not be able to choose their own client address.
 */
/** The addresses `host` resolves to, looked up again every minute. */
function trackAddresses(host: string) {
  const addresses = new Set<string>()
  let lastRefresh = 0
  const refresh = () => {
    lastRefresh = Date.now()
    return lookup(host, { all: true })
      .then((found) => {
        addresses.clear()
        for (const { address } of found) addresses.add(address)
      })
      .catch(() => addresses.clear())
  }
  void refresh()
  setInterval(refresh, 60_000).unref()
  const isProxy = (address: string) => addresses.has(address.replace(/^::ffff:/, ''))
  return Object.assign(isProxy, {
    /** Like isProxy, but looks the address up again first when it is unknown (proxy restarted). */
    async confirm(address: string): Promise<boolean> {
      if (isProxy(address)) return true
      if (Date.now() - lastRefresh > 5_000) await refresh()
      return isProxy(address)
    },
  })
}

const isLoopback = (address: string) =>
  address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'

const entrypoint = (request: FastifyRequest) => request.headers[ENTRYPOINT_HEADER.toLowerCase()]

/** Tailscale gives each device an address in 100.64.0.0/10 and fd7a:115c:a1e0::/48. */
export function isTailscaleAddress(address: string): boolean {
  const plain = address.replace(/^::ffff:/, '').toLowerCase()
  const v4 = plain.match(/^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/)
  if (v4) return Number(v4[1]) >= 64 && Number(v4[1]) <= 127
  return plain.startsWith('fd7a:115c:a1e0:')
}

/**
 * The request came over the owner's Tailscale network: HTTPS on the Tailscale name (the
 * `private` entrypoint, which only `tailscale serve` reaches). Only where that HTTPS is not set up
 * does plain HTTP from a Tailscale address count: some local networks use the same addresses, so
 * the address alone proves less. Never through the public tunnel. Development has no Tailscale,
 * so anything goes there.
 */
export function isTailscaleRequest(
  request: FastifyRequest,
  { isProduction, tailscaleHttps }: { isProduction: boolean; tailscaleHttps: boolean },
): boolean {
  if (!isProduction) return true
  const via = entrypoint(request)
  if (via === 'private') return true
  return !tailscaleHttps && via === 'web' && isTailscaleAddress(request.ip)
}

/**
 * HTTPS on the Tailscale name, and nothing less: access keys (D100) are only made and used there.
 * Unlike `isTailscaleRequest`, plain HTTP never counts. Development has no Tailscale.
 */
export const isPrivateHttps = (request: FastifyRequest, isProduction: boolean) =>
  !isProduction || entrypoint(request) === 'private'

/** A program signing in with a key: a Bearer header, and none of a browser's Origin. */
const isKeyRequest = (request: FastifyRequest) =>
  request.method === 'POST' &&
  request.headers.origin === undefined &&
  /^Bearer \S/.test(request.headers.authorization ?? '')

/**
 * True for traffic from the public entrypoint, which is always HTTPS at Cloudflare. Traefik sets
 * this header on every request to core and sees plain HTTP from the tunnel, so the usual
 * X-Forwarded-Proto says http here.
 */
const isPublicRequest = (request: FastifyRequest) =>
  entrypoint(request) === 'public' || entrypoint(request) === 'websecure'

/**
 * The browser used HTTPS: Cloudflare for public traffic, or `tailscale serve` for the private
 * address, which reaches Traefik only on the loopback-only `private` entrypoint (D40). Such
 * requests get Secure, __Host- cookies.
 */
export const isSecureRequest = (request: FastifyRequest) =>
  isPublicRequest(request) || entrypoint(request) === 'private'

/**
 * The visitor's address. Behind the tunnel every request comes from cloudflared, so rate limits
 * use the address Cloudflare reports; the public entrypoint can only be reached through it.
 */
export function clientAddress(request: FastifyRequest): string {
  const forwarded = request.headers['cf-connecting-ip']
  // Only the tunnel's entrypoint: straight to port 443, anyone can send this header.
  return entrypoint(request) === 'public' && typeof forwarded === 'string' ? forwarded : request.ip
}

export function createHttpServer(ctx: Ctx): Http {
  const isProxy = trackAddresses(ctx.config.proxyHost)
  const internal: { path: string; isPeer: ReturnType<typeof trackAddresses> }[] = []
  const keyPaths = new Set<string>()
  const app = Fastify({
    loggerInstance: ctx.log as FastifyBaseLogger,
    // Trust the one X-Forwarded-For hop Traefik adds, and only when the request came from Traefik.
    trustProxy: (address: string, hop: number) => hop === 0 && isProxy(address),
    bodyLimit: 1024 * 1024,
    // Live streams (SSE) never end on their own; close them on shutdown instead of waiting.
    forceCloseConnections: true,
    // Refused before any route or error handler is found, such as a malformed address.
    frameworkErrors: (_error, _request, reply) => {
      const answer = { error: { code: 'bad_request', message: 'That address is not valid.' } }
      void (reply as FastifyReply).code(400).send(answer)
    },
  })
  const access = createAccessPolicy(ctx)

  app.register(cookie, { secret: ctx.config.sessionSecret })
  app.register(rateLimit, { global: false, keyGenerator: clientAddress })
  app.decorateRequest('auth', null)

  app.addHook('onRequest', async (request, reply) => {
    const peer = request.socket.remoteAddress ?? ''
    const requestPath = request.url.split('?')[0]!
    for (const allowed of internal) {
      if (requestPath === allowed.path && (await allowed.isPeer.confirm(peer))) return
    }
    // In production every request arrives through Traefik, except the container's own health
    // check. Anything else is an app on the shared app network calling core directly to skip the
    // proxy's checks, so it gets nothing.
    if (ctx.config.isProduction && !isLoopback(peer) && !(await isProxy.confirm(peer))) {
      return reply.code(404).type('text/plain').send('Not found')
    }
    // With HTTPS on the Tailscale name, plain HTTP to it (straight to port 80) moves to HTTPS, so
    // the session cookie only ever travels encrypted by TLS (D40).
    const { tailscaleHostname, tailscaleHttps } = ctx.config
    if (
      tailscaleHttps &&
      tailscaleHostname &&
      entrypoint(request) === 'web' &&
      normalizeHost(request.headers.host) === tailscaleHostname
    ) {
      return reply.redirect(`https://${tailscaleHostname}${request.url}`, 308)
    }
    const area = classifyRequest(await access.get(), {
      host: request.headers.host,
      path: request.url,
      headers: request.headers,
    })
    if (area === 'address-check') {
      const token = request.url.split('?')[0]!.slice(ADDRESS_CHECK_PATH.length)
      const known = request.method === 'GET' && isPendingCheck(token)
      return reply
        .code(known ? 200 : 404)
        .type('text/plain')
        .send(known ? 'ok' : 'Not found')
    }
    if (area === 'not-found') {
      return reply.code(404).type('text/plain').send('Not found')
    }
    if (area === 'app-not-running') {
      return reply.code(404).type('text/html').send(APP_NOT_RUNNING_PAGE)
    }
    const withKey = keyPaths.has(requestPath) && isKeyRequest(request)
    if (area === 'api' && !SAFE_METHODS.has(request.method) && !withKey) {
      // Browsers always send Origin on these methods. Requiring a known origin stops other sites
      // (including apps on sibling sslip.io names, which are "same-site") from sending requests.
      const origin = request.headers.origin
      if (!origin || !(await access.get()).origins.has(origin)) {
        throw new UserError(403, 'bad_origin', 'This request did not come from the dashboard.')
      }
    }
  })

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof UserError) {
      return reply
        .code(error.status)
        .send({ error: { code: error.code, message: error.message, hint: error.hint } })
    }
    // Only Fastify's own errors (bad JSON, body too large, rate limit) are client errors here;
    // other libraries (dockerode) put upstream HTTP statuses on their errors.
    const { statusCode: status = 500, code } = error as { statusCode?: number; code?: string }
    if (status === 429) {
      return reply.code(429).send({
        error: {
          code: 'rate_limited',
          message: 'That was tried too many times in a short while.',
          hint: 'Wait a minute, then try again.',
        },
      })
    }
    if (status === 413) {
      return reply.code(413).send({
        error: { code: 'too_large', message: 'That is more than Hangar accepts in one go.' },
      })
    }
    if (status < 500 && code?.startsWith('FST_')) {
      const message = (error as Error).message
      return reply.code(status).send({ error: { code: 'bad_request', message } })
    }
    // The dashboard's file server refusing an odd path, such as one with a NUL in it.
    if ((status === 403 || status === 404) && !request.url.startsWith('/api/')) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'No such page' } })
    }
    // Two requests made the same thing at the same moment; the database kept one.
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      return reply.code(409).send({
        error: {
          code: 'already_exists',
          message: 'That already exists, or was just made by another request.',
          hint: 'Reload the page to see it.',
        },
      })
    }
    const fault = describeFault(error)
    if (fault) {
      request.log.warn({ err: error, code: fault.code }, 'Request failed: a service did not answer')
      return reply
        .code(fault.status)
        .send({ error: { code: fault.code, message: fault.message, hint: fault.hint } })
    }
    request.log.error({ err: error }, 'Request failed')
    return reply.code(500).send({
      error: {
        code: 'internal',
        message: 'Hangar ran into an error it did not expect.',
        hint: 'Try again in a moment. The details are in Hangar’s log.',
      },
    })
  })

  let dashboardFallback: () => boolean = () => false
  app.setNotFoundHandler((request, reply) => {
    // Pages of the dashboard's own router get index.html. Missing build files (/assets/…) and API
    // paths get a real 404, so an outdated tab notices instead of running HTML as a script.
    const path = request.url.split('?')[0]!
    const isPage = !path.startsWith('/api/') && !path.startsWith('/assets/')
    if (request.method === 'GET' && isPage && dashboardFallback()) {
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html')
    }
    return reply.code(404).send({ error: { code: 'not_found', message: 'No such endpoint' } })
  })

  return {
    app,
    ctx,
    access,
    enableDashboardFallback: (available) => {
      dashboardFallback = available
    },
    allowInternal: (path, host) => {
      internal.push({ path, isPeer: trackAddresses(host) })
    },
    allowKeySignIn: (path) => {
      keyPaths.add(path)
    },
  }
}

const sessionCookieName = (request: FastifyRequest) =>
  isSecureRequest(request) ? SECURE_SESSION_COOKIE : SESSION_COOKIE

export function setSessionCookie(
  request: FastifyRequest,
  reply: FastifyReply,
  token: string,
  expiresAt: Date,
) {
  reply.setCookie(sessionCookieName(request), token, {
    signed: true,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isSecureRequest(request),
    expires: expiresAt,
  })
}

export function clearSessionCookie(request: FastifyRequest, reply: FastifyReply) {
  reply.clearCookie(sessionCookieName(request), { path: '/', secure: isSecureRequest(request) })
}

// Ties a sign-in with GitHub to the browser that started it (the OAuth state).
const flowCookieName = (request: FastifyRequest) =>
  isSecureRequest(request) ? `__Host-${FLOW_COOKIE}` : FLOW_COOKIE

export function setFlowCookie(request: FastifyRequest, reply: FastifyReply, state: string) {
  reply.setCookie(flowCookieName(request), state, {
    signed: true,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isSecureRequest(request),
    maxAge: 10 * 60,
  })
}

/** The state this browser started with, if any, and clears it: a flow finishes once. */
export function takeFlowCookie(request: FastifyRequest, reply: FastifyReply): string | undefined {
  const raw = request.cookies[flowCookieName(request)]
  if (raw === undefined) return undefined
  reply.clearCookie(flowCookieName(request), { path: '/', secure: isSecureRequest(request) })
  const unsigned = request.unsignCookie(raw)
  return unsigned.valid && unsigned.value ? unsigned.value : undefined
}

/**
 * The Control Tower origin a request came from. Only for state-changing requests, whose Origin
 * the request gate has already checked against the tower's own addresses.
 */
export function requestOrigin(request: FastifyRequest): string {
  const origin = request.headers.origin
  if (!origin)
    throw new UserError(403, 'bad_origin', 'This request did not come from the dashboard.')
  return origin
}

/** The signed-in user, when there is one; for public endpoints that behave differently. */
export async function optionalSession(
  ctx: Ctx,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<AuthenticatedSession | null> {
  return authenticate(ctx, request, reply).catch((error: unknown) => {
    if (error instanceof UserError && error.status === 401) return null
    throw error
  })
}

/** Loads the session from the cookie; for non-GET requests also checks the CSRF token. */
export async function authenticate(
  ctx: Ctx,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<AuthenticatedSession> {
  const raw = request.cookies[sessionCookieName(request)]
  const unsigned = raw ? request.unsignCookie(raw) : null
  const session =
    unsigned?.valid && unsigned.value ? await resolveSession(ctx, unsigned.value) : null
  if (!session) {
    throw new UserError(401, 'unauthenticated', 'Sign in to continue.')
  }
  if (session.refreshed) setSessionCookie(request, reply, unsigned!.value!, session.expiresAt)
  if (!SAFE_METHODS.has(request.method)) {
    const token = request.headers['x-csrf-token']
    if (!isValidCsrfToken(ctx, session.sessionId, typeof token === 'string' ? token : undefined)) {
      throw new UserError(
        403,
        'bad_csrf_token',
        'Your session token is missing or out of date. Reload the page.',
      )
    }
  }
  request.auth = session
  return session
}

export function sessionView(ctx: Ctx, session: Pick<AuthenticatedSession, 'sessionId' | 'user'>) {
  return { user: session.user, csrfToken: csrfTokenFor(ctx, session.sessionId) }
}

type Parsed<T> = T extends z.ZodType ? z.output<T> : undefined

/**
 * Validates what a client sent. Each field a person types into has its own plain message in the
 * schema; anything else (a malformed id, a field the dashboard never sends) gets a general one.
 */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value, {
    error: () => 'Some of the details sent were not valid. Reload the page and try again.',
  })
  if (!result.success) {
    throw new UserError(400, 'invalid_input', result.error.issues[0]!.message)
  }
  if (hasUnstorableText(result.data)) {
    throw new UserError(400, 'invalid_input', 'The text has a character Hangar cannot store.')
  }
  return result.data
}

/** A NUL or half of a surrogate pair, anywhere inside: Postgres refuses both. */
function hasUnstorableText(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\0') || /\p{Surrogate}/u.test(value)
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(([k, v]) => hasUnstorableText(k) || hasUnstorableText(v))
}

export interface HandlerInput<E extends Endpoint> {
  params: Parsed<E['params']>
  query: Parsed<E['query']>
  body: Parsed<E['body']>
  auth: E['access'] extends 'public' ? null : AuthenticatedSession
  request: FastifyRequest
  reply: FastifyReply
}

export interface RouteOptions {
  /** Requests per minute per client address. */
  rateLimit?: number
}

/**
 * Registers one contract endpoint: validates params, query, and body, enforces its access level,
 * and parses the result through the response schema, which drops any field it does not declare.
 */
export function route<E extends Endpoint>(
  { app, ctx }: Http,
  endpoint: E,
  handler: (input: HandlerInput<E>) => Promise<z.input<E['response']>>,
  options: RouteOptions = {},
) {
  app.route({
    method: endpoint.method,
    url: endpoint.path,
    config: options.rateLimit
      ? { rateLimit: { max: options.rateLimit, timeWindow: '1 minute' } }
      : {},
    handler: async (request, reply) => {
      const auth = endpoint.access === 'public' ? null : await authenticate(ctx, request, reply)
      if (endpoint.access === 'admin' && auth?.user.role !== 'admin') {
        throw new UserError(403, 'admin_only', 'Only an admin can do this.')
      }
      const input = {
        params: endpoint.params && parseInput(endpoint.params, request.params),
        query: endpoint.query && parseInput(endpoint.query, request.query),
        body: endpoint.body && parseInput(endpoint.body, request.body ?? {}),
        auth,
        request,
        reply,
      } as HandlerInput<E>
      return endpoint.response.parse(await handler(input))
    },
  })
}

// Open streams per account. Each holds a connection and often a Docker log stream.
const openStreams = new Map<string, number>()

/**
 * Registers a server-sent event stream that needs a session. Params are validated and `prepare`
 * runs before the stream opens, so not-found and similar errors still get a normal JSON response.
 */
export function eventStream<P extends z.ZodType, T>(
  { app, ctx }: Http,
  path: string,
  params: P,
  prepare: (params: z.output<P>, request: FastifyRequest) => Promise<T>,
  run: (stream: EventStream, prepared: T, request: FastifyRequest) => Promise<void>,
  /** Whether the person may still see this, asked with each session check; a throw means no. */
  stillAllowed?: (prepared: T, userId: string) => Promise<unknown>,
) {
  app.get(path, async (request, reply) => {
    const session = await authenticate(ctx, request, reply)
    const prepared = await prepare(parseInput(params, request.params), request)
    const userId = session.user.id
    const open = openStreams.get(userId) ?? 0
    if (open >= MAX_STREAMS_PER_USER) {
      throw new UserError(429, 'too_many_streams', 'Too many open pages. Close some and try again.')
    }
    openStreams.set(userId, open + 1)
    const stream = openEventStream(request, reply)
    // A stream outlives the request that opened it, so signing out, a password change, a removed
    // account, or a changed role must also end it.
    const recheck = setInterval(() => {
      isSessionCurrent(ctx, session)
        .then(async (current) => {
          if (!current) return stream.close()
          await stillAllowed?.(prepared, userId)
        })
        .catch((error: unknown) => {
          // "Not found" is the answer when an app is no longer shared; a hiccup is not.
          if (error instanceof UserError) stream.close()
        })
    }, STREAM_RECHECK_MS)
    stream.onClose(() => {
      clearInterval(recheck)
      const left = (openStreams.get(userId) ?? 1) - 1
      if (left > 0) openStreams.set(userId, left)
      else openStreams.delete(userId)
    })
    try {
      await run(stream, prepared, request)
    } catch (error) {
      request.log.error({ err: error }, 'Event stream failed')
      stream.close()
    }
  })
}

/** Body of endpoints that only confirm success. */
export const OK = { ok: true } as const

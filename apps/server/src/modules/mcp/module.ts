// The mcp module (D100): Claude Code on the owner's own computers, connected to Hangar with an
// access key over Tailscale.
import {
  contract,
  MCP_KEYS_MAX,
  MCP_MODULE_ID,
  MCP_PATH,
  type McpOverview,
  type McpPermission,
} from '@hangar/shared'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { defineModule } from '../../core/modules/types.ts'
import { UserError } from '../../errors.ts'
import { isPrivateHttps, requestOrigin, route } from '../../http/server.ts'
import { authenticateKey, hashToken, type KeyHolder, newToken } from './keys.ts'
import * as store from './store.ts'
import { createToolServer } from './tools.ts'

const DAY_MS = 86_400_000
/** Requests a minute from one address. Claude Code sends a few for each tool it uses. */
const REQUESTS_PER_MINUTE = 300
const WRONG_KEYS_PER_MINUTE = 20

async function overview(ctx: Ctx, problem: string | null): Promise<McpOverview> {
  const [keys, calls] = await Promise.all([store.listKeys(ctx.db), store.recentCalls(ctx.db)])
  const now = new Date()
  return {
    problem,
    keys: keys.map(({ key, username }) => ({
      id: key.id,
      name: key.name,
      username,
      permissions: key.permissions,
      createdAt: key.createdAt.toISOString(),
      expiresAt: key.expiresAt.toISOString(),
      expired: key.expiresAt <= now,
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    })),
    calls: calls.map((c) => ({
      id: c.id,
      at: c.at.toISOString(),
      keyName: c.keyName,
      tool: c.tool,
      target: c.target,
      status: c.status,
      error: c.error,
      ms: c.ms,
    })),
  }
}

export const mcpModule = defineModule({
  id: MCP_MODULE_ID,
  name: 'Claude Code',
  description:
    'Lets Claude Code on your own computers look at your apps, logs and settings, and manage them if you allow it, over Tailscale, with a key you make under Settings → Claude Code.',
  settings: z.object({}),
  defaultEnabled: false,
  tasks: [{ name: 'prune', everyMinutes: 60, run: (ctx) => store.pruneCalls(ctx.db) }],
  routes(http) {
    const { ctx } = http
    const { isProduction, tailscaleHttps, tailscaleHostname } = ctx.config

    /** Why a key cannot be made on this page, or null. */
    const problemFor = (request: Parameters<typeof isPrivateHttps>[0]): string | null => {
      if (isPrivateHttps(request, isProduction)) return null
      return tailscaleHttps && tailscaleHostname
        ? `Keys are made only over Tailscale. Open https://${tailscaleHostname} and come back to this page.`
        : 'This needs HTTPS on Hangar’s Tailscale address, which is not set up. Run sudo hangar-tailscale on the server.'
    }

    route(http, contract.mcpOverview, ({ request }) => overview(ctx, problemFor(request)))

    route(http, contract.createMcpKey, async ({ auth, body, request }) => {
      const problem = problemFor(request)
      if (problem) throw new UserError(403, 'tailscale_only', problem)
      const keys = await store.listKeys(ctx.db)
      if (keys.some(({ key }) => key.name === body.name)) {
        throw new UserError(409, 'name_taken', `There is already a key called ${body.name}.`)
      }
      if (keys.length >= MCP_KEYS_MAX) {
        throw new UserError(
          409,
          'too_many_keys',
          `Hangar keeps at most ${MCP_KEYS_MAX} keys. Revoke one you no longer use first.`,
        )
      }
      const token = newToken()
      await store.insertKey(ctx.db, {
        userId: auth.user.id,
        name: body.name,
        tokenHash: hashToken(token),
        permissions: ['read'],
        expiresAt: new Date(Date.now() + body.days * DAY_MS),
      })
      ctx.log.info({ key: body.name, user: auth.user.id }, 'An access key was made')
      const url = `${requestOrigin(request)}${MCP_PATH}`
      return {
        command: `claude mcp add --transport http --scope user hangar ${url} --header "Authorization: Bearer ${token}"`,
        overview: await overview(ctx, null),
      }
    })

    // Giving a key more is as serious as making one. Taking it away works from anywhere.
    route(http, contract.updateMcpKey, async ({ auth, params, body, request }) => {
      const key = (await store.listKeys(ctx.db)).find((k) => k.key.id === params.id)?.key
      const gone = new UserError(404, 'not_found', 'That key is gone already. Reload the page.')
      if (!key) throw gone
      const permissions: McpPermission[] = ['read', ...new Set(body.grants)]
      const problem = problemFor(request)
      if (problem && permissions.some((p) => !key.permissions.includes(p))) {
        throw new UserError(403, 'tailscale_only', problem)
      }
      if (!(await store.setPermissions(ctx.db, key.id, permissions))) throw gone
      ctx.log.info(
        { key: key.name, permissions, user: auth.user.id },
        'What an access key may do was changed',
      )
      return overview(ctx, problem)
    })

    // Works from anywhere the dashboard does: stopping a lost key must never wait for Tailscale.
    route(http, contract.revokeMcpKey, async ({ params, request }) => {
      if (!(await store.deleteKey(ctx.db, params.id))) {
        throw new UserError(404, 'not_found', 'That key is gone already. Reload the page.')
      }
      return overview(ctx, problemFor(request))
    })

    const mcp = createMcpHandler(
      (request) => createToolServer(ctx, request.authInfo!.extra!.holder as KeyHolder),
      {
        onerror: (error) => ctx.log.warn({ err: error }, 'An MCP request was refused'),
      },
    )
    http.app.addHook('onClose', () => mcp.close())
    const wrongKeys = http.app.createRateLimit({
      max: WRONG_KEYS_PER_MINUTE,
      timeWindow: '1 minute',
    })

    http.allowKeySignIn(MCP_PATH)
    http.app.post(
      MCP_PATH,
      { config: { rateLimit: { max: REQUESTS_PER_MINUTE, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const holder = await authenticateKey(ctx, request).catch(async (error: unknown) => {
          if (error instanceof UserError && error.status === 401) {
            const limit = await wrongKeys(request)
            if (!limit.isAllowed && limit.isExceeded) {
              throw new UserError(
                429,
                'rate_limited',
                'Too many wrong keys. Wait a minute, then try again.',
              )
            }
            void reply.header('www-authenticate', 'Bearer')
          }
          throw error
        })
        // The one MCP request answered by a stream that stays open. Nothing here ever changes in a
        // way worth subscribing to, and an open stream would outlive its key.
        const asked = request.body as { id?: unknown; method?: unknown } | null
        if (asked?.method === 'subscriptions/listen') {
          const error = { code: -32601, message: 'Hangar has nothing to subscribe to.' }
          return reply.send({ jsonrpc: '2.0', id: asked.id ?? null, error })
        }
        const headers = new Headers()
        for (const [name, value] of Object.entries(request.headers)) {
          // The key has done its work; nothing past this point sees it.
          if (name === 'authorization' || name === 'cookie' || name === 'content-length') continue
          if (value !== undefined) headers.set(name, [value].flat().join(', '))
        }
        const body = JSON.stringify(request.body ?? null)
        const answer = await mcp.fetch(
          new Request(`http://hangar${MCP_PATH}`, { method: 'POST', headers, body }),
          {
            parsedBody: request.body,
            authInfo: {
              token: '',
              clientId: holder.keyId,
              scopes: holder.permissions,
              extra: { holder },
            },
          },
        )
        reply.code(answer.status).header('cache-control', 'no-store')
        answer.headers.forEach((value, name) => void reply.header(name, value))
        return reply.send(answer.body ? Buffer.from(await answer.arrayBuffer()) : undefined)
      },
    )
    // No stream to open: MCP clients expect this answer and carry on.
    http.app.get(MCP_PATH, async (_request, reply) =>
      reply
        .code(405)
        .header('allow', 'POST')
        .send({ error: { code: 'method_not_allowed', message: 'Send requests with POST.' } }),
    )
  },
})

// Access keys (D100): how Claude Code signs in. Separate from `authenticate`, which only browsers
// use: a key is read from the Authorization header alone, and a cookie is never looked at here.
import { createHash, randomBytes } from 'node:crypto'
import type { McpPermission } from '@hangar/shared'
import type { FastifyRequest } from 'fastify'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import { isPrivateHttps } from '../../http/server.ts'
import type { SessionUser } from '../auth/service.ts'
import * as store from './store.ts'

const KEY_PATTERN = /^Bearer (hgr_[\w-]{43})$/
/** How often a key in steady use has its "last used" time written. */
const TOUCH_MS = 60_000

/** Who is asking: the key, and the admin it acts as. */
export interface KeyHolder {
  keyId: string
  keyName: string
  permissions: McpPermission[]
  user: SessionUser
}

export const newToken = () => `hgr_${randomBytes(32).toString('base64url')}`
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

/**
 * The holder of the key a request carries. The account is read again every time, so a key stops
 * working the moment it is revoked or expires, or its admin is removed or made a member.
 */
export async function authenticateKey(ctx: Ctx, request: FastifyRequest): Promise<KeyHolder> {
  if (!isPrivateHttps(request, ctx.config.isProduction)) {
    throw new UserError(
      403,
      'tailscale_only',
      'Access keys work only over HTTPS on Hangar’s Tailscale address.',
      'Use the https:// address in the command Hangar gave you.',
    )
  }
  const token = request.headers.authorization?.match(KEY_PATTERN)?.[1]
  const row = token ? await store.keyByTokenHash(ctx.db, hashToken(token)) : null
  if (!row || row.user.role !== 'admin') {
    throw new UserError(
      401,
      'unknown_key',
      'Hangar does not know this access key.',
      'It may have been revoked. Make a new one under Settings → Claude Code.',
    )
  }
  const now = new Date()
  if (row.key.expiresAt <= now) {
    throw new UserError(
      401,
      'key_expired',
      'This access key has expired.',
      'Make a new one under Settings → Claude Code.',
    )
  }
  if (now.getTime() - (row.key.lastUsedAt?.getTime() ?? 0) > TOUCH_MS) {
    await store.touchKey(ctx.db, row.key.id, now)
  }
  return {
    keyId: row.key.id,
    keyName: row.key.name,
    permissions: row.key.permissions,
    user: row.user,
  }
}

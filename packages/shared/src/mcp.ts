// Claude Code connected to Hangar over MCP (D100, D102, D103): access keys an admin makes for it, and the
// record of what each key was used for.
import { z } from 'zod'

export const MCP_MODULE_ID = 'mcp'
/** Where Claude Code sends its requests. The only path that accepts an access key. */
export const MCP_PATH = '/api/m/mcp/rpc'

/**
 * What a key may do. `terminal` is everything the account on the computer can do. Every key has
 * `read`; a new key has nothing else.
 */
export const MCP_PERMISSIONS = ['read', 'manage', 'terminal', 'desktop'] as const
export type McpPermission = (typeof MCP_PERMISSIONS)[number]

/** What an admin can add to a key today. `read` is always there. */
export const MCP_GRANTS = ['manage', 'terminal'] as const satisfies readonly McpPermission[]
export type McpGrant = (typeof MCP_GRANTS)[number]

export const MCP_KEY_DAYS = [30, 90, 365] as const
export const MCP_KEY_DAYS_DEFAULT = 90
export const MCP_KEYS_MAX = 20
export const MCP_CALLS_LISTED = 100
export const MCP_CALLS_KEPT_DAYS = 30

export const mcpKeyCreate = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Give the key a name, like Mac or PC.')
    .max(40, 'Use at most 40 characters for the name.'),
  days: z.union(
    MCP_KEY_DAYS.map((d) => z.literal(d)),
    { error: 'Pick how long the key lasts from the list.' },
  ),
})

export const mcpKeyParams = z.object({ id: z.uuid() })

/** Everything the key may do beside reading: what is left out is taken away. */
export const mcpKeyUpdate = z.object({ grants: z.array(z.enum(MCP_GRANTS)).max(MCP_GRANTS.length) })

export const mcpKeyView = z.object({
  id: z.string(),
  name: z.string(),
  /** Whose apps it sees: the admin who made it. */
  username: z.string(),
  permissions: z.array(z.enum(MCP_PERMISSIONS)),
  createdAt: z.string(),
  expiresAt: z.string(),
  expired: z.boolean(),
  lastUsedAt: z.string().nullable(),
})
export type McpKeyView = z.infer<typeof mcpKeyView>

/** `running` also stands for a call Hangar was stopped in the middle of. */
export const MCP_CALL_STATUSES = ['running', 'ok', 'failed'] as const

export const mcpCallView = z.object({
  id: z.string(),
  at: z.string(),
  keyName: z.string(),
  tool: z.string(),
  /** What it was about, such as an app's name. Never an answer or a line of a log. */
  target: z.string().nullable(),
  status: z.enum(MCP_CALL_STATUSES),
  /** Why it failed, in the words Claude was given. */
  error: z.string().nullable(),
  ms: z.number().int().nullable(),
})
export type McpCallView = z.infer<typeof mcpCallView>

export const mcpOverview = z.object({
  /** Null when keys can be used and made here; otherwise what is missing, in words. */
  problem: z.string().nullable(),
  keys: z.array(mcpKeyView),
  /** Newest first. */
  calls: z.array(mcpCallView),
})
export type McpOverview = z.infer<typeof mcpOverview>

export const mcpKeyCreated = z.object({
  /** The command to run in a terminal, with the key in it. Shown once. */
  command: z.string(),
  overview: mcpOverview,
})
export type McpKeyCreated = z.infer<typeof mcpKeyCreated>

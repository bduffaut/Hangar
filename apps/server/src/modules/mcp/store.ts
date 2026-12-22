import { MCP_CALLS_KEPT_DAYS, MCP_CALLS_LISTED, type McpPermission } from '@hangar/shared'
import { desc, eq, lt } from 'drizzle-orm'
import type { Db } from '../../db/client.ts'
import { mcpCalls, mcpKeys, users } from '../../db/schema.ts'

export type McpKey = typeof mcpKeys.$inferSelect

/** The key with this hash and the account that made it, as that account is now. */
export async function keyByTokenHash(db: Db, tokenHash: string) {
  const [row] = await db
    .select({
      key: mcpKeys,
      user: { id: users.id, username: users.username, role: users.role },
    })
    .from(mcpKeys)
    .innerJoin(users, eq(users.id, mcpKeys.userId))
    .where(eq(mcpKeys.tokenHash, tokenHash))
  return row ?? null
}

export async function listKeys(db: Db) {
  return db
    .select({ key: mcpKeys, username: users.username })
    .from(mcpKeys)
    .innerJoin(users, eq(users.id, mcpKeys.userId))
    .orderBy(desc(mcpKeys.createdAt))
}

export async function insertKey(
  db: Db,
  key: {
    userId: string
    name: string
    tokenHash: string
    permissions: McpPermission[]
    expiresAt: Date
  },
): Promise<void> {
  await db.insert(mcpKeys).values(key)
}

export async function setPermissions(
  db: Db,
  id: string,
  permissions: McpPermission[],
): Promise<boolean> {
  const rows = await db
    .update(mcpKeys)
    .set({ permissions })
    .where(eq(mcpKeys.id, id))
    .returning({ id: mcpKeys.id })
  return rows.length > 0
}

export async function deleteKey(db: Db, id: string): Promise<boolean> {
  return (await db.delete(mcpKeys).where(eq(mcpKeys.id, id)).returning()).length > 0
}

export async function touchKey(db: Db, id: string, at: Date): Promise<void> {
  await db.update(mcpKeys).set({ lastUsedAt: at }).where(eq(mcpKeys.id, id))
}

/** Written before the call runs, so one that never finishes is still on record. */
export async function startCall(
  db: Db,
  call: { keyId: string; keyName: string; tool: string; target: string | null },
): Promise<string> {
  const [row] = await db.insert(mcpCalls).values(call).returning({ id: mcpCalls.id })
  return row!.id
}

export async function finishCall(
  db: Db,
  id: string,
  end: { status: 'ok' | 'failed'; error: string | null; ms: number },
): Promise<void> {
  await db.update(mcpCalls).set(end).where(eq(mcpCalls.id, id))
}

export async function recentCalls(db: Db) {
  return db.select().from(mcpCalls).orderBy(desc(mcpCalls.at)).limit(MCP_CALLS_LISTED)
}

export async function pruneCalls(db: Db, now = new Date()): Promise<void> {
  const before = new Date(now.getTime() - MCP_CALLS_KEPT_DAYS * 86_400_000)
  await db.delete(mcpCalls).where(lt(mcpCalls.at, before))
}

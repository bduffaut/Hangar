import { and, eq } from 'drizzle-orm'
import type { Ctx } from '../../context.ts'
import { keptSecrets } from '../../db/schema.ts'

// A deleted app's generated secrets, kept beside its kept data (D61). A stack's database was made
// with them, so a reinstall under the same name must reuse them or it cannot open its own data.

const aad = (ownerId: string, appName: string, key: string) => `kept:${ownerId}:${appName}:${key}`

/** Keeps `values` for a reinstall of `appName` by the same account, replacing older ones. */
export async function keepSecrets(
  ctx: Ctx,
  ownerId: string,
  appName: string,
  values: Record<string, string>,
): Promise<void> {
  await forgetSecrets(ctx, ownerId, appName)
  const rows = Object.entries(values).map(([key, value]) => ({
    ownerId,
    appName,
    key,
    valueEncrypted: ctx.crypto.seal(value, aad(ownerId, appName, key)),
  }))
  if (rows.length) await ctx.db.insert(keptSecrets).values(rows)
}

/** The secrets kept for `appName`, and forgets them: they now belong to the new install. */
export async function takeKeptSecrets(
  ctx: Ctx,
  ownerId: string,
  appName: string,
): Promise<Record<string, string>> {
  const rows = await ctx.db
    .select()
    .from(keptSecrets)
    .where(and(eq(keptSecrets.ownerId, ownerId), eq(keptSecrets.appName, appName)))
  await forgetSecrets(ctx, ownerId, appName)
  return Object.fromEntries(
    rows.map((r) => [r.key, ctx.crypto.open(r.valueEncrypted, aad(ownerId, appName, r.key))]),
  )
}

export async function forgetSecrets(ctx: Ctx, ownerId: string, appName: string): Promise<void> {
  await ctx.db
    .delete(keptSecrets)
    .where(and(eq(keptSecrets.ownerId, ownerId), eq(keptSecrets.appName, appName)))
}

// Security events (D82): what the core notices as it happens and Radar counts later. Written even
// while Radar is off, so turning it on finds the last week's attempts; kept 7 days.
import { and, eq, gte, lt } from 'drizzle-orm'
import type { Db } from '../../db/client.ts'
import { securityEvents } from '../../db/schema.ts'

export const SECURITY_EVENTS_KEPT_DAYS = 7

/** A failed sign-in. Never throws: a sign-in must not fail because this could not be written. */
export async function recordSignInFailure(db: Db, ip: string, username: string): Promise<void> {
  await db
    .insert(securityEvents)
    .values({ kind: 'sign_in_failed', ip: ip.slice(0, 64), subject: username.slice(0, 64) })
    .catch(() => {})
}

export async function signInFailuresSince(db: Db, since: Date) {
  return db
    .select({ ip: securityEvents.ip, subject: securityEvents.subject, at: securityEvents.at })
    .from(securityEvents)
    .where(and(eq(securityEvents.kind, 'sign_in_failed'), gte(securityEvents.at, since)))
}

export async function pruneSecurityEvents(db: Db, now = new Date()): Promise<void> {
  const before = new Date(now.getTime() - SECURITY_EVENTS_KEPT_DAYS * 86_400_000)
  await db.delete(securityEvents).where(lt(securityEvents.at, before))
}

// Security events (D82): what the core notices as it happens and Radar counts later. Written even
// while Radar is off, so turning it on finds the last week's attempts; kept
// 7 days. Sign-ins and changes (D101) are kept 90 days, for the Activity tab.
import { ACTIVITY_KEPT_DAYS } from '@hangar/shared'
import { and, eq, gte, inArray, lt } from 'drizzle-orm'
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

/** Someone signed in. Never throws, for the same reason. */
export async function recordSignIn(db: Db, ip: string, username: string): Promise<void> {
  await db
    .insert(securityEvents)
    .values({ kind: 'sign_in', ip: ip.slice(0, 64), subject: username.slice(0, 64) })
    .catch(() => {})
}

/** A change someone made in the dashboard, or one they were refused. Holds no values sent. */
export async function recordChange(
  db: Db,
  change: { refused: boolean; ip: string; username: string; what: string; target: string | null },
): Promise<void> {
  await db
    .insert(securityEvents)
    .values({
      kind: change.refused ? 'refused' : 'change',
      ip: change.ip.slice(0, 64),
      subject: change.username.slice(0, 64),
      what: change.what,
      target: change.target?.slice(0, 200) ?? null,
    })
    .catch(() => {})
}

export async function signInFailuresSince(db: Db, since: Date) {
  return db
    .select({ ip: securityEvents.ip, subject: securityEvents.subject, at: securityEvents.at })
    .from(securityEvents)
    .where(and(eq(securityEvents.kind, 'sign_in_failed'), gte(securityEvents.at, since)))
}

export async function pruneSecurityEvents(db: Db, now = new Date()): Promise<void> {
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000)
  await db
    .delete(securityEvents)
    .where(
      and(
        inArray(securityEvents.kind, ['sign_in_failed', 'refused']),
        lt(securityEvents.at, before(SECURITY_EVENTS_KEPT_DAYS)),
      ),
    )
  await db.delete(securityEvents).where(lt(securityEvents.at, before(ACTIVITY_KEPT_DAYS)))
}

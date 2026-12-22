// Who did what in the dashboard (D101): sign-ins, refused sign-ins, and every change, with who is
// signed in now. Changes are named after their endpoint, so a new one is covered by itself.
import { ACTIVITY_KEPT_DAYS, contract, type WatchActivity } from '@hangar/shared'
import { createHash } from 'node:crypto'
import { desc, eq, gte, sql } from 'drizzle-orm'
import type { Ctx } from '../../../context.ts'
import type { Db } from '../../../db/client.ts'
import { securityEvents, sessions, users } from '../../../db/schema.ts'
import { UserError } from '../../../errors.ts'
import { visitorKey } from '../../../platform/net.ts'
import { deleteSession } from '../../auth/repo.ts'
import type { Draft } from '../finding.ts'

const LISTED = 200

/** "deleteProject" as words: "Delete project". */
export function changeWords(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bradar\b/g, 'security')
    .replace(/\bproject\b/g, 'app')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Session ids open nothing by themselves (they are hashes), but the page gets another hash. */
const publicId = (id: string) =>
  createHash('sha256').update(`shown:${id}`).digest('hex').slice(0, 32)

export async function watchActivity(ctx: Ctx, currentSession: string): Promise<WatchActivity> {
  const [events, open] = await Promise.all([
    ctx.db.select().from(securityEvents).orderBy(desc(securityEvents.at)).limit(LISTED),
    ctx.db
      .select({ session: sessions, username: users.username })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(gte(sessions.expiresAt, sql`now()`))
      .orderBy(desc(sessions.lastSeenAt)),
  ])
  return {
    events: events.map((e) => ({
      id: e.id,
      at: e.at.toISOString(),
      kind: e.kind,
      username: e.subject,
      address: e.ip,
      what: e.what && e.what in contract ? changeWords(e.what) : e.what,
      target: e.target,
    })),
    sessions: open.map(({ session, username }) => ({
      id: publicId(session.id),
      username,
      signedInAt: session.createdAt.toISOString(),
      lastSeenAt: session.lastSeenAt.toISOString(),
      current: session.id === currentSession,
    })),
  }
}

export async function endSession(ctx: Ctx, id: string, currentSession: string) {
  const rows = await ctx.db.select({ id: sessions.id }).from(sessions)
  const session = rows.find((s) => publicId(s.id) === id)
  if (session?.id === currentSession)
    throw new UserError(
      409,
      'own_session',
      'That is the browser you are using now.',
      'Sign out from the menu instead.',
    )
  if (session) await deleteSession(ctx.db, session.id)
  return watchActivity(ctx, currentSession)
}

export interface SignIn {
  at: Date
  ip: string
  subject: string
}

const NEW_FOR_MS = 24 * 3_600_000

/**
 * Sign-ins in the last day from an address the account never used before. The first sign-in Hangar
 * remembers for an account says nothing: there is nothing to compare it with.
 */
export function newSignIns(signIns: SignIn[], now: Date): SignIn[] {
  const used = new Map<string, Set<string>>()
  const found: SignIn[] = []
  for (const s of [...signIns].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const from = visitorKey(s.ip) ?? s.ip
    const known = used.get(s.subject)
    if (!known) used.set(s.subject, new Set([from]))
    else if (!known.has(from)) {
      known.add(from)
      if (now.getTime() - s.at.getTime() < NEW_FOR_MS) found.push(s)
    }
  }
  return found
}

export async function signInFindings(db: Db, now: Date): Promise<Draft[]> {
  const rows = await db
    .select({ at: securityEvents.at, ip: securityEvents.ip, subject: securityEvents.subject })
    .from(securityEvents)
    .where(eq(securityEvents.kind, 'sign_in'))
  return newSignIns(rows, now).map((s) => ({
    check: 'new-sign-in',
    subject: `${s.subject}:${s.ip}`,
    severity: 'medium',
    title: `${s.subject} signed in from a new address`,
    detail: `${s.subject} signed in to the dashboard from ${s.ip}, which that account had not used in the last ${ACTIVITY_KEPT_DAYS} days. A new phone or laptop looks like this too.`,
    steps: [
      `If it was you or someone you know, press Ignore. It also goes away by itself after a day.`,
      `If not, open Activity on this page, end that session, and change the password of ${s.subject}.`,
      'Then look at your devices in Tailscale: whoever it was is on your network.',
    ],
    projectId: null,
    fix: null,
  }))
}

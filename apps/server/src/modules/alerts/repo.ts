import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import type { AlertSettings } from '@hangar/shared'
import type { Db } from '../../db/client.ts'
import { alerts, projects, users } from '../../db/schema.ts'

export type Alert = typeof alerts.$inferSelect
export type NewAlert = typeof alerts.$inferInsert

export const ALERTS_LISTED = 50
export const ALERTS_KEPT_DAYS = 30

export async function insertAlert(db: Db, alert: NewAlert): Promise<Alert> {
  const [row] = await db.insert(alerts).values(alert).returning()
  return row!
}

export async function getAlert(db: Db, id: string): Promise<Alert | null> {
  const [row] = await db.select().from(alerts).where(eq(alerts.id, id))
  return row ?? null
}

/** The newest alert with this key for this person since `since`, if any. */
export async function recentAlert(
  db: Db,
  userId: string,
  dedupeKey: string,
  since: Date,
): Promise<Alert | null> {
  const [row] = await db
    .select()
    .from(alerts)
    .where(
      and(eq(alerts.userId, userId), eq(alerts.dedupeKey, dedupeKey), gt(alerts.createdAt, since)),
    )
    .orderBy(desc(alerts.createdAt))
    .limit(1)
  return row ?? null
}

/** The newest alerts of one person, with the name of their app. */
export async function listAlerts(db: Db, userId: string) {
  return db
    .select({
      id: alerts.id,
      kind: alerts.kind,
      title: alerts.title,
      body: alerts.body,
      projectName: projects.name,
      createdAt: alerts.createdAt,
      readAt: alerts.readAt,
    })
    .from(alerts)
    .leftJoin(projects, eq(projects.id, alerts.projectId))
    .where(eq(alerts.userId, userId))
    .orderBy(desc(alerts.createdAt))
    .limit(ALERTS_LISTED)
}

export async function unreadCount(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(alerts)
    .where(and(eq(alerts.userId, userId), isNull(alerts.readAt)))
  return row?.n ?? 0
}

export async function markRead(db: Db, userId: string, ids?: string[]): Promise<void> {
  const mine = and(eq(alerts.userId, userId), isNull(alerts.readAt))
  await db
    .update(alerts)
    .set({ readAt: new Date() })
    .where(ids ? and(mine, inArray(alerts.id, ids)) : mine)
}

export async function markSent(db: Db, ids: string[], held = false): Promise<void> {
  if (ids.length === 0) return
  const now = new Date()
  await db
    .update(alerts)
    .set(held ? { heldAt: now } : { sentAt: now })
    .where(inArray(alerts.id, ids))
}

/** Alerts held through quiet hours and not sent since, grouped by person. */
export async function heldAlerts(db: Db): Promise<Alert[]> {
  return db
    .select()
    .from(alerts)
    .where(and(isNotNull(alerts.heldAt), isNull(alerts.sentAt)))
    .orderBy(alerts.createdAt)
}

/** Alerts since `since` that are neither sent nor held. */
export async function unsentAlerts(db: Db, since: Date): Promise<Alert[]> {
  return db
    .select()
    .from(alerts)
    .where(and(gt(alerts.createdAt, since), isNull(alerts.sentAt), isNull(alerts.heldAt)))
}

export async function pruneAlerts(db: Db): Promise<void> {
  const before = new Date(Date.now() - ALERTS_KEPT_DAYS * 86_400_000)
  await db.delete(alerts).where(lt(alerts.createdAt, before))
}

export async function getAlertSettings(db: Db, userId: string): Promise<AlertSettings | null> {
  const [row] = await db
    .select({ settings: users.alertSettings })
    .from(users)
    .where(eq(users.id, userId))
  return row?.settings ?? null
}

export async function setAlertSettings(
  db: Db,
  userId: string,
  settings: AlertSettings,
): Promise<void> {
  await db.update(users).set({ alertSettings: settings }).where(eq(users.id, userId))
}

export async function adminIds(db: Db): Promise<string[]> {
  const rows = await db.select({ id: users.id }).from(users).where(eq(users.role, 'admin'))
  return rows.map((r) => r.id)
}

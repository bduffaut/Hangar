import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { QUEUE_JOBS_LISTED } from '@hangar/shared'
import type { Db } from '../../db/client.ts'
import { clusterComputers, clusterJobs } from '../../db/schema.ts'

export type Computer = typeof clusterComputers.$inferSelect
export type Job = typeof clusterJobs.$inferSelect

export const listComputers = (db: Db) =>
  db.select().from(clusterComputers).orderBy(asc(clusterComputers.createdAt))

export async function computerByTokenHash(db: Db, tokenHash: string): Promise<Computer | null> {
  const [row] = await db
    .select()
    .from(clusterComputers)
    .where(eq(clusterComputers.tokenHash, tokenHash))
  return row ?? null
}

/** The row for the computer Hangar runs on (D105), when its terminal was set up. */
export async function serverComputer(db: Db): Promise<Computer | null> {
  const [row] = await db.select().from(clusterComputers).where(eq(clusterComputers.isServer, true))
  return row ?? null
}

export async function getComputer(db: Db, id: string): Promise<Computer | null> {
  const [row] = await db.select().from(clusterComputers).where(eq(clusterComputers.id, id))
  return row ?? null
}

export async function insertComputer(
  db: Db,
  name: string,
  tokenHash: string,
  isServer = false,
): Promise<Computer> {
  const [row] = await db.insert(clusterComputers).values({ name, tokenHash, isServer }).returning()
  return row!
}

export async function updateComputer(db: Db, id: string, change: Partial<Computer>) {
  if (Object.values(change).every((v) => v === undefined)) return
  await db.update(clusterComputers).set(change).where(eq(clusterComputers.id, id))
}

export async function deleteComputer(db: Db, id: string) {
  await db.delete(clusterComputers).where(eq(clusterComputers.id, id))
}

/** Jobs that still have something to happen to them, oldest first. */
export const activeJobs = (db: Db) =>
  db
    .select()
    .from(clusterJobs)
    .where(inArray(clusterJobs.status, ['waiting', 'running']))
    .orderBy(asc(clusterJobs.createdAt))

export const recentJobs = (db: Db) =>
  db.select().from(clusterJobs).orderBy(desc(clusterJobs.createdAt)).limit(QUEUE_JOBS_LISTED)

export async function jobIds(db: Db): Promise<string[]> {
  return (await db.select({ id: clusterJobs.id }).from(clusterJobs)).map((j) => j.id)
}

export async function getJob(db: Db, id: string): Promise<Job | null> {
  const [row] = await db.select().from(clusterJobs).where(eq(clusterJobs.id, id))
  return row ?? null
}

export async function insertJob(db: Db, job: typeof clusterJobs.$inferInsert): Promise<string> {
  const [row] = await db.insert(clusterJobs).values(job).returning({ id: clusterJobs.id })
  return row!.id
}

/** Changes a job only while it is still in `from`, so a cancel is never undone. */
export async function moveJob(db: Db, id: string, from: Job['status'], change: Partial<Job>) {
  const rows = await db
    .update(clusterJobs)
    .set(change)
    .where(and(eq(clusterJobs.id, id), eq(clusterJobs.status, from)))
    .returning({ id: clusterJobs.id })
  return rows.length > 0
}

export async function deleteJob(db: Db, id: string) {
  await db.delete(clusterJobs).where(eq(clusterJobs.id, id))
}

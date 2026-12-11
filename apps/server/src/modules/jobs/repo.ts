import { and, desc, eq, inArray, lt, notInArray, sql } from 'drizzle-orm'
import type { Db } from '../../db/client.ts'
import { jobRuns, jobs } from '../../db/schema.ts'

export type Job = typeof jobs.$inferSelect
export type JobRun = typeof jobRuns.$inferSelect

export const listJobs = (db: Db, projectId: string): Promise<Job[]> =>
  db.select().from(jobs).where(eq(jobs.projectId, projectId)).orderBy(jobs.name)

export const listEnabledJobs = (db: Db): Promise<Job[]> =>
  db.select().from(jobs).where(eq(jobs.enabled, true))

export async function getJobById(db: Db, jobId: string): Promise<Job | null> {
  const [row] = await db.select().from(jobs).where(eq(jobs.id, jobId))
  return row ?? null
}

export async function getJob(db: Db, projectId: string, jobId: string): Promise<Job | null> {
  const [row] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.projectId, projectId)))
  return row ?? null
}

export async function insertJob(db: Db, values: typeof jobs.$inferInsert): Promise<Job> {
  const [row] = await db.insert(jobs).values(values).returning()
  return row!
}

export async function updateJob(
  db: Db,
  jobId: string,
  patch: Partial<typeof jobs.$inferInsert>,
): Promise<Job> {
  const [row] = await db
    .update(jobs)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(jobs.id, jobId))
    .returning()
  return row!
}

export async function deleteJob(db: Db, jobId: string): Promise<void> {
  await db.delete(jobs).where(eq(jobs.id, jobId))
}

/**
 * Claims a job's scheduled minute: true only for the first caller, so two workers (or a slow
 * tick) never start the same minute twice.
 */
export async function claimMinute(db: Db, jobId: string, minute: Date): Promise<boolean> {
  const rows = await db
    .update(jobs)
    .set({ lastScheduledAt: minute })
    .where(
      and(
        eq(jobs.id, jobId),
        sql`(${jobs.lastScheduledAt} is null or ${jobs.lastScheduledAt} < ${minute.toISOString()})`,
      ),
    )
    .returning({ id: jobs.id })
  return rows.length > 0
}

export async function insertRun(db: Db, values: typeof jobRuns.$inferInsert): Promise<JobRun> {
  const [row] = await db.insert(jobRuns).values(values).returning()
  return row!
}

export async function getRun(db: Db, runId: string): Promise<JobRun | null> {
  const [row] = await db.select().from(jobRuns).where(eq(jobRuns.id, runId))
  return row ?? null
}

export async function updateRun(
  db: Db,
  runId: string,
  patch: Partial<typeof jobRuns.$inferInsert>,
): Promise<void> {
  await db.update(jobRuns).set(patch).where(eq(jobRuns.id, runId))
}

/** A project's newest runs, without their output. */
export function listRuns(db: Db, projectId: string, limit = 50) {
  return db
    .select({
      id: jobRuns.id,
      jobId: jobRuns.jobId,
      command: jobRuns.command,
      trigger: jobRuns.trigger,
      status: jobRuns.status,
      exitCode: jobRuns.exitCode,
      error: jobRuns.error,
      startedAt: jobRuns.startedAt,
      finishedAt: jobRuns.finishedAt,
    })
    .from(jobRuns)
    .where(eq(jobRuns.projectId, projectId))
    .orderBy(desc(jobRuns.startedAt))
    .limit(limit)
}

/** Each job's newest run. */
export async function lastRuns(db: Db, jobIds: string[]) {
  if (!jobIds.length) return new Map<string, JobRun>()
  const rows = await db
    .selectDistinctOn([jobRuns.jobId])
    .from(jobRuns)
    .where(inArray(jobRuns.jobId, jobIds))
    .orderBy(jobRuns.jobId, desc(jobRuns.startedAt))
  return new Map(rows.map((r) => [r.jobId!, r]))
}

export const listRunningRuns = (db: Db): Promise<JobRun[]> =>
  db.select().from(jobRuns).where(eq(jobRuns.status, 'running'))

/** Keeps the newest `keep` runs of each project; older ones and their output go. */
export async function pruneRuns(db: Db, keep: number): Promise<void> {
  const ranked = db
    .select({
      id: jobRuns.id,
      rank: sql<number>`row_number() over (partition by ${jobRuns.projectId} order by ${jobRuns.startedAt} desc)`.as(
        'rank',
      ),
    })
    .from(jobRuns)
    .as('ranked')
  const old = db
    .select({ id: ranked.id })
    .from(ranked)
    .where(sql`${ranked.rank} > ${keep}`)
  await db
    .delete(jobRuns)
    .where(and(inArray(jobRuns.id, old), notInArray(jobRuns.status, ['running'])))
}

/** Runs still marked running from before a restart, older than `before`. */
export const staleRuns = (db: Db, before: Date): Promise<JobRun[]> =>
  db
    .select()
    .from(jobRuns)
    .where(and(eq(jobRuns.status, 'running'), lt(jobRuns.startedAt, before)))

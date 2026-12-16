import { and, desc, eq, inArray, ne, notInArray } from 'drizzle-orm'
import type { BackupRunKind } from '@hangar/shared'
import type { Db } from '../../db/client.ts'
import { backupRuns, backupSnapshots, projects } from '../../db/schema.ts'

export type BackupRun = typeof backupRuns.$inferSelect
export type BackupSnapshot = typeof backupSnapshots.$inferSelect

export const RUNS_LISTED = 20

export async function insertRun(
  db: Db,
  run: { kind: BackupRunKind; projectId?: string; fromRunId?: string },
): Promise<BackupRun> {
  const [row] = await db.insert(backupRuns).values(run).returning()
  return row!
}

export async function getRun(db: Db, id: string): Promise<BackupRun | null> {
  const [row] = await db.select().from(backupRuns).where(eq(backupRuns.id, id))
  return row ?? null
}

export async function finishRun(
  db: Db,
  id: string,
  patch: Pick<BackupRun, 'status'> &
    Partial<Pick<BackupRun, 'error' | 'bytesAdded' | 'bytesTotal'>>,
): Promise<void> {
  await db
    .update(backupRuns)
    .set({ ...patch, finishedAt: new Date() })
    .where(eq(backupRuns.id, id))
}

/** Runs that were going when Hangar stopped: only one runs at a time, so any other is over. */
export async function failStaleRuns(db: Db, except?: string): Promise<BackupRun[]> {
  return db
    .update(backupRuns)
    .set({ status: 'failed', error: 'Stopped when Hangar restarted.', finishedAt: new Date() })
    .where(and(eq(backupRuns.status, 'running'), except ? ne(backupRuns.id, except) : undefined))
    .returning()
}

/** Whether an app's files are being put back right now. */
export async function isRestoring(db: Db, projectId: string): Promise<boolean> {
  const rows = await db
    .select({ id: backupRuns.id })
    .from(backupRuns)
    .where(
      and(
        eq(backupRuns.projectId, projectId),
        eq(backupRuns.kind, 'restore'),
        eq(backupRuns.status, 'running'),
      ),
    )
    .limit(1)
  return rows.length > 0
}

export async function listRuns(db: Db) {
  return db
    .select({ run: backupRuns, projectName: projects.name })
    .from(backupRuns)
    .leftJoin(projects, eq(projects.id, backupRuns.projectId))
    .orderBy(desc(backupRuns.startedAt))
    .limit(RUNS_LISTED)
}

/** The newest run of a kind (any status, or the given ones). */
export async function lastRun(
  db: Db,
  kind: BackupRunKind,
  statuses?: BackupRun['status'][],
): Promise<BackupRun | null> {
  const [row] = await db
    .select()
    .from(backupRuns)
    .where(
      and(eq(backupRuns.kind, kind), statuses ? inArray(backupRuns.status, statuses) : undefined),
    )
    .orderBy(desc(backupRuns.startedAt))
    .limit(1)
  return row ?? null
}

export async function insertSnapshot(db: Db, snapshot: typeof backupSnapshots.$inferInsert) {
  await db.insert(backupSnapshots).values(snapshot)
}

/** An app's snapshots with the run each belongs to, newest first. */
export async function appSnapshots(db: Db, projectId: string) {
  return db
    .select({ snapshot: backupSnapshots, startedAt: backupRuns.startedAt })
    .from(backupSnapshots)
    .innerJoin(backupRuns, eq(backupRuns.id, backupSnapshots.runId))
    .where(eq(backupSnapshots.projectId, projectId))
    .orderBy(desc(backupRuns.startedAt))
}

export async function runSnapshots(db: Db, runId: string, projectId: string) {
  return db
    .select()
    .from(backupSnapshots)
    .where(and(eq(backupSnapshots.runId, runId), eq(backupSnapshots.projectId, projectId)))
}

/** Forgets the rows of snapshots restic no longer keeps. */
export async function keepOnlySnapshots(db: Db, ids: Set<string>): Promise<void> {
  await db
    .delete(backupSnapshots)
    .where(ids.size ? notInArray(backupSnapshots.snapshotId, [...ids]) : undefined)
}

// Radar's findings in the database (D82). A sweep hands over everything it found this time; what
// it found before and not now is resolved, but only for the checks the sweep could actually make
// (a failed probe resolves nothing).
import type { RadarCheck, RadarSweep } from '@hangar/shared'
import { and, eq, inArray, isNull, lt, notInArray } from 'drizzle-orm'
import type { Db } from '../../db/client.ts'
import { moduleState, radarFindings } from '../../db/schema.ts'
import { type Draft, findingKey } from './finding.ts'

export type FindingRow = typeof radarFindings.$inferSelect

export const RESOLVED_KEPT_DAYS = 30

export interface SweepResult {
  /** Found for the first time, or again after being resolved, and not ignored. */
  fresh: (Draft & { key: string })[]
  resolved: number
}

/** Which found keys are new, from the rows already there. Pure, for tests. */
export function freshKeys(
  drafts: Draft[],
  existing: Pick<FindingRow, 'key' | 'resolvedAt' | 'ignoredAt'>[],
): Set<string> {
  const before = new Map(existing.map((r) => [r.key, r]))
  const fresh = new Set<string>()
  for (const d of drafts) {
    const key = findingKey(d)
    const row = before.get(key)
    if (!row || (row.resolvedAt !== null && row.ignoredAt === null)) fresh.add(key)
  }
  return fresh
}

export async function recordSweep(
  db: Db,
  sweep: RadarSweep,
  drafts: Draft[],
  covered: RadarCheck[],
  now = new Date(),
): Promise<SweepResult> {
  // One finding per key: the last draft wins if a sweep reports the same thing twice.
  const byKey = new Map(drafts.map((d) => [findingKey(d), d]))
  const keys = [...byKey.keys()]
  const existing = keys.length
    ? await db
        .select({
          key: radarFindings.key,
          resolvedAt: radarFindings.resolvedAt,
          ignoredAt: radarFindings.ignoredAt,
        })
        .from(radarFindings)
        .where(inArray(radarFindings.key, keys))
    : []
  const fresh = freshKeys([...byKey.values()], existing)
  const reopened = new Set(existing.filter((r) => r.resolvedAt !== null).map((r) => r.key))

  return db.transaction(async (tx) => {
    for (const [key, d] of byKey) {
      const values = {
        check: d.check,
        sweep,
        severity: d.severity,
        projectId: d.projectId,
        title: d.title,
        detail: d.detail,
        steps: d.steps,
        fix: d.fix,
        lastSeenAt: now,
        resolvedAt: null,
      }
      await tx
        .insert(radarFindings)
        .values({ key, ...values, firstSeenAt: now })
        .onConflictDoUpdate({
          target: radarFindings.key,
          // Back after being resolved: a new sighting, so a new first-seen date.
          set: reopened.has(key) ? { ...values, firstSeenAt: now } : values,
        })
    }
    const gone = covered.length
      ? await tx
          .update(radarFindings)
          .set({ resolvedAt: now })
          .where(
            and(
              eq(radarFindings.sweep, sweep),
              isNull(radarFindings.resolvedAt),
              inArray(radarFindings.check, covered),
              ...(keys.length ? [notInArray(radarFindings.key, keys)] : []),
            ),
          )
          .returning({ key: radarFindings.key })
      : []
    await setState(tx as unknown as Db, `sweep:${sweep}`, now.toISOString())
    return {
      fresh: [...byKey].filter(([key]) => fresh.has(key)).map(([key, d]) => ({ ...d, key })),
      resolved: gone.length,
    }
  })
}

/** Open findings, most serious first. */
export async function openFindings(db: Db): Promise<FindingRow[]> {
  return db.select().from(radarFindings).where(isNull(radarFindings.resolvedAt))
}

export async function getFinding(db: Db, key: string): Promise<FindingRow | null> {
  const [row] = await db.select().from(radarFindings).where(eq(radarFindings.key, key))
  return row ?? null
}

export async function setIgnored(
  db: Db,
  key: string,
  ignored: boolean,
  reason: string | null = null,
  now = new Date(),
): Promise<void> {
  await db
    .update(radarFindings)
    .set({ ignoredAt: ignored ? now : null, ignoredReason: ignored ? reason : null })
    .where(eq(radarFindings.key, key))
}

export async function pruneResolved(db: Db, now = new Date()): Promise<void> {
  const before = new Date(now.getTime() - RESOLVED_KEPT_DAYS * 86_400_000)
  await db.delete(radarFindings).where(lt(radarFindings.resolvedAt, before))
}

const MODULE = 'radar'

export async function getState<T>(db: Db, key: string): Promise<T | null> {
  const [row] = await db
    .select({ value: moduleState.value })
    .from(moduleState)
    .where(and(eq(moduleState.module, MODULE), eq(moduleState.key, key)))
  return (row?.value as T | undefined) ?? null
}

/** Never null, which the column refuses: `deleteState` clears a key. */
export async function setState(db: Db, key: string, value: NonNullable<unknown>): Promise<void> {
  await db
    .insert(moduleState)
    .values({ module: MODULE, key, value })
    .onConflictDoUpdate({
      target: [moduleState.module, moduleState.key],
      set: { value, updatedAt: new Date() },
    })
}

export async function deleteState(db: Db, key: string): Promise<void> {
  await db.delete(moduleState).where(and(eq(moduleState.module, MODULE), eq(moduleState.key, key)))
}

// Remembers when an app, or a part of its stack, stopped by itself (D104). Docker restarts it at
// once and then forgets why, so "what happened before this broke?" had no answer. Docker's own
// events say it as it happens: a stop someone asked for is announced by a signal first, and
// running out of memory by an event of its own.
import { and, desc, eq, gte, isNull, lt } from 'drizzle-orm'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Ctx } from '../context.ts'
import type { Db } from '../db/client.ts'
import { appStops } from '../db/schema.ts'
import type { ContainerEvent } from '../platform/docker.ts'

export const STOPS_KEPT_DAYS = 30
/** A stop this soon after a signal was asked for; the longest an app gets to end is less. */
const ASKED_MS = 60_000
/** The container ends right after the kernel killed it for its memory: one thing, not two. */
const MEMORY_MS = 10_000
/** The same stop again within this adds to the last one, so a crash loop is one row. */
const SAME_MS = 10 * 60_000
const RETRY_MS = 5_000
/** SIGHUP, which many programs take as "read your settings again". */
const HANG_UP = '1'

export interface Stop {
  projectId: string
  part: string | null
  reason: 'exit' | 'memory'
  exitCode: number | null
  at: Date
}

/** Turns Docker's events, in order, into the stops nobody asked for. */
export function createStopReader(): (event: ContainerEvent) => Stop | null {
  const asked = new Map<string, number>()
  const memory = new Map<string, number>()
  return (event) => {
    const { containerId: id, projectId, kind } = event
    if (!projectId || (kind !== 'app' && kind !== 'service')) return null
    const at = event.at.getTime()
    const within = (times: Map<string, number>, ms: number) => at - (times.get(id) ?? -ms) < ms
    const stop = (reason: Stop['reason'], exitCode: number | null): Stop => ({
      projectId,
      part: event.service,
      reason,
      exitCode,
      at: event.at,
    })
    if (event.action === 'kill') {
      if (event.signal !== HANG_UP) asked.set(id, at)
      return null
    }
    if (event.action === 'oom') {
      const again = within(memory, MEMORY_MS)
      memory.set(id, at)
      return again ? null : stop('memory', null)
    }
    const expected = within(asked, ASKED_MS) || within(memory, MEMORY_MS)
    asked.delete(id)
    memory.delete(id)
    return expected ? null : stop('exit', event.exitCode)
  }
}

export async function saveStop(db: Db, { at, ...stop }: Stop): Promise<void> {
  const [last] = await db
    .select()
    .from(appStops)
    .where(
      and(
        eq(appStops.projectId, stop.projectId),
        stop.part === null ? isNull(appStops.part) : eq(appStops.part, stop.part),
        gte(appStops.lastAt, new Date(at.getTime() - SAME_MS)),
      ),
    )
    .orderBy(desc(appStops.lastAt))
    .limit(1)
  if (last && last.reason === stop.reason && last.exitCode === stop.exitCode) {
    await db
      .update(appStops)
      .set({ times: last.times + 1, lastAt: at })
      .where(eq(appStops.id, last.id))
  } else {
    await db.insert(appStops).values({ ...stop, firstAt: at, lastAt: at })
  }
}

export async function pruneStops(db: Db, now = new Date()): Promise<void> {
  const before = new Date(now.getTime() - STOPS_KEPT_DAYS * 86_400_000)
  await db.delete(appStops).where(lt(appStops.lastAt, before))
}

/** Follows Docker until the returned function is called, which waits for the last save. */
export function watchStops(ctx: Ctx): () => Promise<void> {
  const stopping = new AbortController()
  const { signal } = stopping
  const read = createStopReader()
  let after: string | undefined
  // One at a time: a second crash must find the first one's row.
  let saving = Promise.resolve()

  const follow = async () => {
    while (!signal.aborted) {
      try {
        await ctx.docker.followContainerEvents(
          (event) => {
            after = event.timeNano
            const stop = read(event)
            if (!stop) return
            saving = saving
              .then(() => saveStop(ctx.db, stop))
              // An app deleted a moment ago has nowhere to keep it.
              .catch((error: unknown) =>
                ctx.log.warn({ err: error, project: stop.projectId }, 'Could not record a stop'),
              )
          },
          signal,
          after,
        )
      } catch (error) {
        ctx.log.warn({ err: error }, 'Lost Docker’s events; trying again')
      }
      await sleep(RETRY_MS, undefined, { signal }).catch(() => {})
    }
  }
  const following = follow()
  return async () => {
    stopping.abort()
    await following
    await saving
  }
}

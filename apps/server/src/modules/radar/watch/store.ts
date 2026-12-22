// The watch in the database (D101): adding counts up as they come in, and reading them back for
// the page. Only the worker writes traffic, so adding never races with itself.
import {
  type AttackKind,
  BLOCKS_MAX,
  REQUESTS_KEPT_DAYS,
  TRAFFIC_KEPT_DAYS,
  type TrafficSource,
  type TrafficTotals,
} from '@hangar/shared'
import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import type { Db } from '../../../db/client.ts'
import {
  blockedAddresses,
  trafficAddresses,
  trafficBuckets,
  trafficRequests,
} from '../../../db/schema.ts'
import { type AddressDay, isError, isRefused, type Seen, tally } from './ingest.ts'

const DAY = 86_400_000
/** One flood must not fill the disk: past these, requests are still counted, not listed. */
const REQUESTS_PER_SAVE = 1000
const REQUESTS_MAX = 100_000
const ADDRESSES_PER_DAY = 20_000
/** Postgres takes a limited number of values in one statement. */
const CHUNK = 500

const chunks = <T>(rows: T[]) =>
  Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, i) =>
    rows.slice(i * CHUNK, (i + 1) * CHUNK),
  )

const addTo = (table: string, column: string) =>
  sql.raw(`"${table}"."${column}" + excluded."${column}"`)

/** Saves what was read from the log, all or nothing. */
export async function saveSeen(db: Db, seen: Seen[]): Promise<AddressDay[]> {
  const { buckets, addresses } = tally(seen)
  const listed = seen
    .filter((s) => s.address && !s.blocked && (s.kind || isRefused(s) || isError(s)))
    // Attacks first, so ordinary errors never push them out.
    .sort((a, b) => Number(b.kind !== null) - Number(a.kind !== null))
    .slice(0, REQUESTS_PER_SAVE)
  await db.transaction(async (tx) => {
    for (const rows of chunks(buckets)) {
      const add = (column: string) => addTo('traffic_buckets', column)
      await tx
        .insert(trafficBuckets)
        .values(rows)
        .onConflictDoUpdate({
          target: [trafficBuckets.at, trafficBuckets.source, trafficBuckets.app],
          set: {
            requests: add('requests'),
            refused: add('refused'),
            errors: add('errors'),
            attacks: add('attacks'),
            blocked: add('blocked'),
            bytes: add('bytes'),
            ms: add('ms'),
          },
        })
    }
    for (const rows of chunks(addresses)) {
      const add = (column: string) => addTo('traffic_addresses', column)
      const known = await tx
        .select({
          address: trafficAddresses.address,
          day: trafficAddresses.day,
          kinds: trafficAddresses.kinds,
        })
        .from(trafficAddresses)
        .where(
          and(
            inArray(
              trafficAddresses.address,
              rows.map((r) => r.address),
            ),
            inArray(trafficAddresses.day, [...new Set(rows.map((r) => r.day))]),
          ),
        )
      const kindsOf = new Map(known.map((k) => [`${k.address} ${k.day}`, k.kinds]))
      let fresh = rows
      if (known.length < rows.length) {
        const [{ n } = { n: 0 }] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(trafficAddresses)
          .where(eq(trafficAddresses.day, rows[0]!.day))
        // A flood from endless addresses: keep only those that did something.
        if (n >= ADDRESSES_PER_DAY)
          fresh = rows.filter((r) => kindsOf.has(`${r.address} ${r.day}`) || r.attacks > 0)
      }
      if (!fresh.length) continue
      await tx
        .insert(trafficAddresses)
        .values(
          fresh.map((r) => {
            const kinds = { ...kindsOf.get(`${r.address} ${r.day}`) }
            for (const [kind, n] of Object.entries(r.kinds))
              kinds[kind as AttackKind] = (kinds[kind as AttackKind] ?? 0) + n
            return { ...r, kinds }
          }),
        )
        .onConflictDoUpdate({
          target: [trafficAddresses.address, trafficAddresses.day],
          set: {
            country: sql`coalesce(excluded.country, ${trafficAddresses.country})`,
            agent: sql`coalesce(excluded.agent, ${trafficAddresses.agent})`,
            app: sql`case when excluded.app = '' then ${trafficAddresses.app} else excluded.app end`,
            requests: add('requests'),
            refused: add('refused'),
            errors: add('errors'),
            blocked: add('blocked'),
            attacks: add('attacks'),
            kinds: sql`excluded.kinds`,
            firstSeenAt: sql`least(${trafficAddresses.firstSeenAt}, excluded.first_seen_at)`,
            lastSeenAt: sql`greatest(${trafficAddresses.lastSeenAt}, excluded.last_seen_at)`,
          },
        })
    }
    for (const rows of chunks(listed)) {
      await tx.insert(trafficRequests).values(
        rows.map((s) => ({
          at: new Date(s.at),
          address: s.address!,
          app: s.app,
          host: s.host,
          method: s.method,
          path: s.path,
          status: s.status,
          kind: s.kind,
        })),
      )
    }
  })
  return addresses
}

export async function pruneTraffic(db: Db, now = new Date()): Promise<void> {
  const before = (days: number) => new Date(now.getTime() - days * DAY)
  await db.delete(trafficBuckets).where(lt(trafficBuckets.at, before(TRAFFIC_KEPT_DAYS)))
  await db
    .delete(trafficAddresses)
    .where(lt(trafficAddresses.day, before(TRAFFIC_KEPT_DAYS).toISOString().slice(0, 10)))
  await db.delete(trafficRequests).where(lt(trafficRequests.at, before(REQUESTS_KEPT_DAYS)))
  await db.execute(sql`
    delete from traffic_requests where at < (
      select at from traffic_requests order by at desc offset ${REQUESTS_MAX} limit 1)`)
  await db.delete(blockedAddresses).where(lt(blockedAddresses.endedAt, before(90)))
}

const SUMS = sql.raw(`
  coalesce(sum(requests), 0)::float8 as requests, coalesce(sum(refused), 0)::float8 as refused,
  coalesce(sum(attacks), 0)::float8 as attacks, coalesce(sum(blocked), 0)::float8 as blocked,
  coalesce(sum(errors), 0)::float8 as errors, coalesce(sum(bytes), 0)::float8 as bytes,
  (sum(ms) / nullif(sum(requests), 0))::float8 as "averageMs"`)

export async function totalsBetween(db: Db, from: Date, to: Date): Promise<TrafficTotals> {
  const { rows } = await db.execute<TrafficTotals & Record<string, unknown>>(sql`
    select ${SUMS} from traffic_buckets
    where at >= ${from.toISOString()} and at < ${to.toISOString()}`)
  const { requests, refused, attacks, blocked, errors, bytes, averageMs } = rows[0]!
  return { requests, refused, attacks, blocked, errors, bytes, averageMs }
}

export async function appTotals(db: Db, from: Date) {
  const { rows } = await db.execute<TrafficTotals & { app: string }>(sql`
    select app, ${SUMS} from traffic_buckets where at >= ${from.toISOString()}
    group by app order by sum(requests) desc limit 50`)
  return rows
}

export async function sourceTotals(db: Db, from: Date) {
  const { rows } = await db.execute<{ source: TrafficSource; requests: number }>(sql`
    select source, sum(requests)::float8 as requests from traffic_buckets
    where at >= ${from.toISOString()} group by source`)
  return rows
}

export async function trafficSeries(db: Db, from: Date, stepSeconds: number) {
  const { rows } = await db.execute<{
    bucket: number
    requests: number
    refused: number
    attacks: number
    blocked: number
  }>(sql`
    select (floor(extract(epoch from at) / ${stepSeconds}::int) * ${stepSeconds}::int)::float8 as bucket,
      sum(requests)::float8 as requests, sum(refused)::float8 as refused,
      sum(attacks)::float8 as attacks, sum(blocked)::float8 as blocked
    from traffic_buckets where at >= ${from.toISOString()} group by 1 order by 1`)
  return rows
}

export async function countingSince(db: Db): Promise<Date | null> {
  const [row] = await db
    .select({ at: trafficBuckets.at })
    .from(trafficBuckets)
    .orderBy(trafficBuckets.at)
    .limit(1)
  return row?.at ?? null
}

export type AddressTotal = Omit<AddressDay, 'day'>

/** Days of the same address added together, newest details kept. */
export function mergeDays(rows: AddressDay[]): AddressTotal[] {
  const merged = new Map<string, AddressTotal>()
  for (const row of [...rows].sort((a, b) => a.lastSeenAt.getTime() - b.lastSeenAt.getTime())) {
    const m = merged.get(row.address)
    if (!m) {
      merged.set(row.address, { ...row, kinds: { ...row.kinds } })
      continue
    }
    for (const k of ['requests', 'refused', 'errors', 'blocked', 'attacks'] as const) m[k] += row[k]
    for (const [kind, n] of Object.entries(row.kinds))
      m.kinds[kind as AttackKind] = (m.kinds[kind as AttackKind] ?? 0) + n
    m.country = row.country ?? m.country
    m.agent = row.agent ?? m.agent
    m.app = row.app || m.app
    m.lastSeenAt = row.lastSeenAt
    if (row.firstSeenAt < m.firstSeenAt) m.firstSeenAt = row.firstSeenAt
  }
  return [...merged.values()]
}

/** Addresses seen since a time: every one, or only those that did something out of the ordinary. */
export async function addressesSince(
  db: Db,
  from: Date,
  show: 'odd' | 'all',
  only?: string[],
): Promise<AddressTotal[]> {
  const t = trafficAddresses
  const rows = await db
    .select()
    .from(t)
    .where(
      and(
        gte(t.day, from.toISOString().slice(0, 10)),
        gte(t.lastSeenAt, from),
        show === 'odd'
          ? or(gt(t.attacks, 0), gt(t.blocked, 0), gte(t.refused, 20), gte(t.errors, 60))
          : undefined,
        only ? inArray(t.address, only) : undefined,
      ),
    )
    .orderBy(desc(t.attacks), desc(t.requests))
    .limit(5000)
  return mergeDays(rows)
}

export async function attacksSince(db: Db, from: Date) {
  const [row] = await db
    .select({
      attacks: sql<number>`count(*)::int`,
      attackers: sql<number>`count(distinct ${trafficRequests.address})::int`,
    })
    .from(trafficRequests)
    .where(and(gte(trafficRequests.at, from), isNotNull(trafficRequests.kind)))
  return row ?? { attacks: 0, attackers: 0 }
}

export async function topPaths(db: Db, from: Date) {
  return db
    .select({ path: trafficRequests.path, requests: sql<number>`count(*)::int` })
    .from(trafficRequests)
    .where(and(gte(trafficRequests.at, from), isNotNull(trafficRequests.kind)))
    .groupBy(trafficRequests.path)
    .orderBy(desc(sql`count(*)`), trafficRequests.path)
    .limit(8)
}

export async function requestsOf(db: Db, address: string, limit = 100) {
  return db
    .select()
    .from(trafficRequests)
    .where(eq(trafficRequests.address, address))
    .orderBy(desc(trafficRequests.at))
    .limit(limit)
}

/** Refused and suspicious requests since a time, for the threat checks. */
export async function requestsSince(db: Db, from: Date) {
  return db
    .select()
    .from(trafficRequests)
    .where(gte(trafficRequests.at, from))
    .orderBy(desc(trafficRequests.at))
    .limit(20_000)
}

export type BlockRow = typeof blockedAddresses.$inferSelect

const active = (now: Date) =>
  and(
    isNull(blockedAddresses.endedAt),
    or(isNull(blockedAddresses.expiresAt), gt(blockedAddresses.expiresAt, now)),
  )

export async function activeBlocks(db: Db, now = new Date()): Promise<BlockRow[]> {
  return db
    .select()
    .from(blockedAddresses)
    .where(active(now))
    .orderBy(desc(blockedAddresses.createdAt))
}

export async function blockHistory(db: Db, address: string): Promise<BlockRow | null> {
  const [row] = await db
    .select()
    .from(blockedAddresses)
    .where(eq(blockedAddresses.address, address))
  return row ?? null
}

/** Blocks an address, or changes the block it has. False when the list is full. */
export async function saveBlock(
  db: Db,
  block: {
    address: string
    reason: string
    by: string | null
    times: number
    expiresAt: Date | null
  },
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('blocked-addresses', 0))`)
    const current = await activeBlocks(tx as unknown as Db, now)
    if (current.length >= BLOCKS_MAX && !current.some((b) => b.address === block.address))
      return false
    await tx
      .insert(blockedAddresses)
      .values({ ...block, createdAt: now })
      .onConflictDoUpdate({
        target: blockedAddresses.address,
        set: { ...block, createdAt: now, endedAt: null, hits: 0, lastHitAt: null },
      })
    return true
  })
}

export async function endBlock(db: Db, id: string, now = new Date()): Promise<BlockRow | null> {
  const [row] = await db
    .update(blockedAddresses)
    .set({ endedAt: now })
    .where(and(eq(blockedAddresses.id, id), isNull(blockedAddresses.endedAt)))
    .returning()
  return row ?? null
}

/** Ends blocks whose time is up; how many did. */
export async function endExpired(db: Db, now = new Date()): Promise<number> {
  const rows = await db
    .update(blockedAddresses)
    .set({ endedAt: now })
    .where(and(isNull(blockedAddresses.endedAt), lt(blockedAddresses.expiresAt, now)))
    .returning({ id: blockedAddresses.id })
  return rows.length
}

export async function addHits(db: Db, id: string, hits: number, at: Date): Promise<void> {
  await db
    .update(blockedAddresses)
    .set({ hits: sql`${blockedAddresses.hits} + ${hits}`, lastHitAt: at })
    .where(eq(blockedAddresses.id, id))
}

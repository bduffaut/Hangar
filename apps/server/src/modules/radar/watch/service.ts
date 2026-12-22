// The watch (D101) at work: reads the proxy's log every few seconds, blocks addresses, and puts
// the page together. The log is emptied as it is read, so what a visitor sent after a `?` is on
// disk for seconds and never in the database.
import {
  ADDRESSES_LISTED,
  ATTACK_KIND_IDS,
  type AttackKind,
  ATTACK_KINDS,
  type LiveRequest,
  LIVE_REQUESTS_KEPT,
  RADAR_MODULE_ID,
  TRAFFIC_SOURCES,
  WATCH_RANGE_MS,
  WATCH_STEP_MINUTES,
  type WatchAddress,
  type WatchBlocks,
  type WatchLive,
  type WatchOverview,
  type WatchRange,
} from '@hangar/shared'
import { open } from 'node:fs/promises'
import type { Ctx } from '../../../context.ts'
import { UserError } from '../../../errors.ts'
import { isBlockable, overlaps, parseBlock } from '../../../platform/net.ts'
import { syncRouting } from '../../../worker/reconciler.ts'
import { getUserById } from '../../auth/repo.ts'
import { MODULE_ID as INSTRUMENTS } from '../../instruments/services.ts'
import { getSettings, setSettings } from '../../settings/repo.ts'
import type { RadarSettings } from '../settings.ts'
import { openFindings } from '../store.ts'
import { readLine, type Seen } from './ingest.ts'
import { alertnessOf, blockHours, dangerScore, earnsBlock, pointsLost } from './score.ts'
import * as store from './store.ts'

const READ_EVERY_MS = 4000
/** Read at most this much at a time, and never let the log grow past the second number. */
const READ_MAX_BYTES = 8 * 1024 * 1024
const LOG_MAX_BYTES = 64 * 1024 * 1024
const HOUR = 3_600_000

interface State {
  live: LiveRequest[]
  nextId: number
  /** When requests came in during the last minute. */
  recent: number[]
  /** Why the log can't be read, in words. */
  problem: string | null
}
const states = new WeakMap<Ctx, State>()
function stateOf(ctx: Ctx): State {
  let state = states.get(ctx)
  if (!state) {
    state = { live: [], nextId: 1, recent: [], problem: null }
    states.set(ctx, state)
  }
  return state
}
/** Why traffic is not being counted, or null when it is. */
export const watchProblem = (ctx: Ctx) => stateOf(ctx).problem

/** Core's modules import each other through the registry, so it is only looked up when needed. */
async function radarState(ctx: Ctx, fresh = false) {
  const { moduleRegistry } = await import('../../../core/modules/index.ts')
  const state = await moduleRegistry(ctx).state(RADAR_MODULE_ID, fresh)
  return { enabled: state.enabled, settings: state.settings as unknown as RadarSettings }
}

/** The blocks the proxy should have now: none while Security is off, since nobody could undo one. */
export async function blocksForProxy(ctx: Ctx): Promise<string[]> {
  const { enabled, settings } = await radarState(ctx)
  if (!enabled) return []
  const never = settings.neverBlock.map(parseBlock).filter((b): b is string => b !== null)
  return (await store.activeBlocks(ctx.db))
    .map((b) => b.address)
    .filter((b) => !never.some((n) => overlaps(b, n)))
}

/** Reads whole new lines from `offset`, and empties the file once everything in it was used. */
export async function drainLog(
  path: string,
  offset: number,
  use: (lines: string[]) => Promise<void>,
): Promise<number> {
  const file = await open(path, 'r+')
  try {
    let { size } = await file.stat()
    if (size < offset) offset = 0
    if (size === offset) return offset
    const buffer = Buffer.alloc(Math.min(size - offset, READ_MAX_BYTES))
    const { bytesRead } = await file.read(buffer, 0, buffer.length, offset)
    const end = buffer.subarray(0, bytesRead).lastIndexOf(10) + 1
    if (end > 0) await use(buffer.toString('utf8', 0, end).split('\n'))
    offset += end
    ;({ size } = await file.stat())
    // The proxy only ever appends, so emptying is safe; a line written in this instant is lost.
    // Too big means a line that never ends, or more traffic than can be read: start over.
    if (size === offset || size > LOG_MAX_BYTES) {
      await file.truncate(0)
      return 0
    }
    return offset
  } finally {
    await file.close()
  }
}

function remember(state: State, seen: Seen[], now: number) {
  // The page asks for this list every few seconds; its own asking would drown everything else.
  const shown = seen.filter((s) => !s.path.startsWith('/api/m/radar/'))
  for (const s of shown.slice(-LIVE_REQUESTS_KEPT)) {
    state.live.push({
      id: state.nextId++,
      at: new Date(s.at).toISOString(),
      source: s.source,
      address: s.address,
      country: s.country,
      app: s.app || null,
      method: s.method,
      path: s.path,
      status: s.status,
      ms: Math.round(s.ms),
      kind: s.kind,
      blocked: s.blocked,
    })
  }
  state.live = state.live.slice(-LIVE_REQUESTS_KEPT)
  for (const s of shown) state.recent.push(s.at)
  state.recent = state.recent.filter((at) => at > now - 60_000)
}

async function countHits(ctx: Ctx, seen: Seen[]) {
  const blocked = seen.filter((s) => s.blocked && s.address)
  if (!blocked.length) return
  const hits = new Map<string, { n: number; at: number }>()
  for (const s of blocked) {
    const h = hits.get(s.address!) ?? { n: 0, at: 0 }
    hits.set(s.address!, { n: h.n + 1, at: Math.max(h.at, s.at) })
  }
  const blocks = await store.activeBlocks(ctx.db)
  for (const [address, h] of hits) {
    const block = blocks.find((b) => overlaps(b.address, address))
    if (block) await store.addHits(ctx.db, block.id, h.n, new Date(h.at))
  }
}

/** Blocks what earned it among addresses that just attacked. True when the proxy must hear of it. */
export async function autoBlock(
  ctx: Ctx,
  settings: RadarSettings,
  addresses: string[],
  now = new Date(),
): Promise<boolean> {
  const never = settings.neverBlock.map(parseBlock).filter((b): b is string => b !== null)
  const blocked = (await store.activeBlocks(ctx.db, now)).map((b) => b.address)
  const candidates = addresses.filter(
    (a) => isBlockable(a) && ![...never, ...blocked].some((b) => overlaps(b, a)),
  )
  if (!candidates.length) return false
  let changed = false
  const from = new Date(now.getTime() - 24 * HOUR)
  for (const a of await store.addressesSince(ctx.db, from, 'all', candidates)) {
    if (!earnsBlock(a)) continue
    const before = await store.blockHistory(ctx.db, a.address)
    // Someone unblocked it today: that was a decision, so it stands until tomorrow.
    const byHand = before?.endedAt && (!before.expiresAt || before.endedAt < before.expiresAt)
    if (byHand && before.endedAt! > from) continue
    const times = (before?.times ?? 0) + 1
    const worst = ATTACK_KIND_IDS.filter((k) => a.kinds[k]).sort(
      (x, y) => (a.kinds[y] ?? 0) - (a.kinds[x] ?? 0),
    )[0]
    const saved = await store.saveBlock(
      ctx.db,
      {
        address: a.address,
        reason: `${worst ? ATTACK_KINDS[worst].name : 'Attacking'}: ${a.attacks} attack attempts in a day`,
        by: null,
        times,
        expiresAt: new Date(now.getTime() + blockHours(times) * HOUR),
      },
      now,
    )
    changed ||= saved
    if (saved) ctx.log.info({ address: a.address, times }, 'Blocked an attacking address')
  }
  return changed
}

/** One look at the log: count, remember, block. Exported for tests. */
export async function watchOnce(ctx: Ctx, offset: number, now = new Date()): Promise<number> {
  const state = stateOf(ctx)
  const { enabled, settings } = await radarState(ctx)
  return drainLog(ctx.config.proxyAccessLog, offset, async (lines) => {
    // While Security is off the log is still emptied, so it never fills the disk.
    if (!enabled) return
    const seen = lines.map(readLine).filter((s): s is Seen => s !== null)
    if (!seen.length) return
    const addresses = await store.saveSeen(ctx.db, seen)
    remember(state, seen, now.getTime())
    // Counted already: nothing below may make the same lines be read again.
    try {
      await countHits(ctx, seen)
      const attacking = addresses.filter((a) => a.attacks > 0).map((a) => a.address)
      if (
        settings.autoBlock &&
        attacking.length &&
        (await autoBlock(ctx, settings, attacking, now))
      )
        await syncRouting(ctx)
    } catch (error) {
      ctx.log.warn({ err: error }, 'Could not block an address')
    }
  })
}

/** Worker: watches until the returned function is called. */
export function startWatch(ctx: Ctx): () => Promise<void> {
  const state = stateOf(ctx)
  let offset = 0
  let ticks = 0
  let last: string | null = null
  let running: Promise<void> | null = null
  const tick = async () => {
    try {
      offset = await watchOnce(ctx, offset)
      state.problem = null
    } catch (error) {
      const missing = (error as { code?: string }).code === 'ENOENT'
      const problem = missing
        ? 'The proxy has not written its log yet, so traffic is not counted. It starts once the proxy restarts with this version of Hangar: run sudo hangar-update on the server.'
        : 'Hangar could not read or save the proxy’s log, so traffic is not counted right now. It keeps trying; the reason is in Hangar’s own log.'
      if (state.problem !== problem && !missing)
        ctx.log.warn({ err: error }, 'Could not count traffic')
      state.problem = problem
    }
    try {
      if (ticks % 15 === 0) await store.endExpired(ctx.db)
      if (ticks % 900 === 0) await store.pruneTraffic(ctx.db)
      // The proxy follows blocks that ran out, Security being turned off, and hangar.yml.
      if (ticks % 5 === 0) {
        const want = JSON.stringify(await blocksForProxy(ctx))
        if (last !== null && last !== want) await syncRouting(ctx)
        last = want
      }
    } catch (error) {
      ctx.log.warn({ err: error }, 'Could not update blocked addresses')
    }
    ticks++
  }
  const timer = setInterval(() => {
    running ??= tick().finally(() => {
      running = null
    })
  }, READ_EVERY_MS)
  timer.unref()
  return async () => {
    clearInterval(timer)
    await running
  }
}

function addressView(a: store.AddressTotal, blocks: string[]): WatchAddress {
  return {
    address: a.address,
    country: a.country,
    requests: a.requests,
    refused: a.refused,
    errors: a.errors,
    attacks: a.attacks,
    kinds: ATTACK_KIND_IDS.filter((k) => a.kinds[k]),
    score: dangerScore(a),
    agent: a.agent,
    app: a.app || null,
    firstSeenAt: a.firstSeenAt.toISOString(),
    lastSeenAt: a.lastSeenAt.toISOString(),
    blocked: blocks.some((b) => overlaps(b, a.address)),
    canBlock: isBlockable(a.address),
  }
}

const worstFirst = (a: WatchAddress, b: WatchAddress) =>
  b.score - a.score || b.attacks - a.attacks || b.requests - a.requests

export async function watchOverview(
  ctx: Ctx,
  userId: string,
  settings: RadarSettings,
  range: WatchRange,
  now = new Date(),
): Promise<WatchOverview> {
  const { moduleRegistry } = await import('../../../core/modules/index.ts')
  const step = WATCH_STEP_MINUTES[range] * 60_000
  const points = WATCH_RANGE_MS[range] / step
  // Whole steps, so the first and last points of the chart count as much as the others.
  const end = Math.floor(now.getTime() / step) * step + step
  const from = new Date(end - points * step)
  const [
    since,
    totals,
    previous,
    series,
    sources,
    apps,
    odd,
    paths,
    lastHour,
    blocks,
    findings,
    stored,
    instruments,
    user,
  ] = await Promise.all([
    store.countingSince(ctx.db),
    store.totalsBetween(ctx.db, from, new Date(end)),
    store.totalsBetween(ctx.db, new Date(from.getTime() - WATCH_RANGE_MS[range]), from),
    store.trafficSeries(ctx.db, from, step / 1000),
    store.sourceTotals(ctx.db, from),
    store.appTotals(ctx.db, from),
    store.addressesSince(ctx.db, from, 'odd'),
    store.topPaths(ctx.db, from),
    store.attacksSince(ctx.db, new Date(now.getTime() - HOUR)),
    store.activeBlocks(ctx.db, now),
    openFindings(ctx.db),
    getSettings(ctx.db),
    moduleRegistry(ctx).state(INSTRUMENTS),
    getUserById(ctx.db, userId),
  ])
  const at = new Map(series.map((s) => [s.bucket * 1000, s]))
  const kinds = new Map<AttackKind, number>()
  const countries = new Map<string, { addresses: number; attacks: number }>()
  for (const a of odd) {
    if (!a.attacks) continue
    for (const [kind, n] of Object.entries(a.kinds))
      kinds.set(kind as AttackKind, (kinds.get(kind as AttackKind) ?? 0) + n)
    if (!a.country) continue
    const c = countries.get(a.country) ?? { addresses: 0, attacks: 0 }
    countries.set(a.country, { addresses: c.addresses + 1, attacks: c.attacks + a.attacks })
  }
  // No backups has points of its own below, so it does not cost twice.
  const lost = pointsLost(
    findings.filter((f) => !f.ignoredAt && f.check !== 'no-backups').map((f) => f.severity),
  )
  const boosts: WatchOverview['boosts'] = [
    { id: 'auto-block', points: 10, done: settings.autoBlock },
    { id: 'backups', points: 10, done: Boolean(stored.backups?.enabled) },
    { id: 'metrics', points: 5, done: instruments.enabled },
    {
      id: 'alert-channel',
      points: 5,
      done: (user?.alertSettings?.channels ?? []).some((c) => c.enabled),
    },
  ]
  const missing = boosts.reduce((sum, b) => sum + (b.done ? 0 : b.points), 0)
  const blockList = blocks.map((b) => b.address)
  return {
    range,
    since: since?.toISOString() ?? null,
    problem: watchProblem(ctx),
    alertness: alertnessOf(lastHour),
    lastHour,
    score: Math.max(0, 100 - lost - missing),
    lost,
    boosts,
    totals,
    previous,
    series: Array.from({ length: points }, (_, i) => {
      const t = from.getTime() + i * step
      const s = at.get(t)
      const refused = s?.refused ?? 0
      const attacks = s?.attacks ?? 0
      const blocked = s?.blocked ?? 0
      // An attack can also be refused, so the four parts are kept from adding up to too much.
      const ok = Math.max(0, (s?.requests ?? 0) - refused - attacks - blocked)
      return { at: new Date(t).toISOString(), ok, refused, attacks, blocked }
    }),
    sources: TRAFFIC_SOURCES.map((source) => ({
      source,
      requests: sources.find((s) => s.source === source)?.requests ?? 0,
    })),
    apps: apps.map((a) => ({
      name: a.app || null,
      requests: a.requests,
      attacks: a.attacks,
      errors: a.errors,
      bytes: a.bytes,
      averageMs: a.averageMs,
    })),
    kinds: [...kinds]
      .map(([kind, requests]) => ({ kind, requests }))
      .sort((a, b) => b.requests - a.requests),
    countries: [...countries]
      .map(([country, c]) => ({ country, ...c }))
      .sort((a, b) => b.attacks - a.attacks)
      .slice(0, 12),
    paths,
    mostWanted: odd
      .filter((a) => a.attacks > 0)
      .map((a) => addressView(a, blockList))
      .sort(worstFirst)
      .slice(0, 6),
    blockedNow: blocks.length,
    autoBlock: settings.autoBlock,
  }
}

export function watchLive(ctx: Ctx, after: number, now = Date.now()): WatchLive {
  const state = stateOf(ctx)
  // Ids start again when Hangar restarts: a page from before then gets everything.
  const from = after >= state.nextId ? 0 : after
  return {
    requests: state.live.filter((r) => r.id > from).reverse(),
    perSecond: state.recent.filter((at) => at > now - 60_000).length / 60,
  }
}

export async function watchAddresses(ctx: Ctx, range: WatchRange, show: 'odd' | 'all') {
  const from = new Date(Date.now() - WATCH_RANGE_MS[range])
  const blocks = (await store.activeBlocks(ctx.db)).map((b) => b.address)
  const addresses = (await store.addressesSince(ctx.db, from, show))
    .map((a) => addressView(a, blocks))
    .sort(worstFirst)
    .slice(0, ADDRESSES_LISTED)
  return { addresses }
}

export async function watchAddress(ctx: Ctx, address: string) {
  const from = new Date(Date.now() - WATCH_RANGE_MS['30d'])
  const [found] = await store.addressesSince(ctx.db, from, 'all', [address])
  if (!found)
    throw new UserError(
      404,
      'not_found',
      'Hangar has not seen that address in the last month.',
      'Counts older than that are deleted.',
    )
  const blocks = (await store.activeBlocks(ctx.db)).map((b) => b.address)
  return {
    address: addressView(found, blocks),
    requests: (await store.requestsOf(ctx.db, address)).map((r) => ({
      at: r.at.toISOString(),
      app: r.app || null,
      method: r.method,
      path: r.path,
      status: r.status,
      kind: r.kind,
    })),
  }
}

export async function watchBlocks(ctx: Ctx, fresh = false): Promise<WatchBlocks> {
  const { settings } = await radarState(ctx, fresh)
  return {
    autoBlock: settings.autoBlock,
    blocks: (await store.activeBlocks(ctx.db)).map((b) => ({
      id: b.id,
      address: b.address,
      reason: b.reason,
      by: b.by,
      createdAt: b.createdAt.toISOString(),
      expiresAt: b.expiresAt?.toISOString() ?? null,
      hits: b.hits,
      lastHitAt: b.lastHitAt?.toISOString() ?? null,
    })),
  }
}

export async function blockAddress(
  ctx: Ctx,
  by: string,
  input: { address: string; hours: number | null; reason: string },
): Promise<WatchBlocks> {
  const address = parseBlock(input.address)
  if (!address) {
    throw new UserError(
      400,
      'invalid_address',
      'That is not an address Hangar can block.',
      'Use one like 203.0.113.7, a range like 203.0.113.0/24, or an IPv6 address.',
    )
  }
  if (!isBlockable(address)) {
    throw new UserError(
      400,
      'own_address',
      'That address is on your own network, Tailscale or Cloudflare, so Hangar never blocks it.',
      'Blocking it could lock you or every visitor out.',
    )
  }
  const { settings } = await radarState(ctx, true)
  if (settings.neverBlock.some((n) => parseBlock(n) && overlaps(parseBlock(n)!, address))) {
    throw new UserError(
      409,
      'never_block',
      'hangar.yml says never to block that address.',
      'Take it out of modules.radar.neverBlock first.',
    )
  }
  const before = await store.blockHistory(ctx.db, address)
  const saved = await store.saveBlock(ctx.db, {
    address,
    reason: input.reason || 'Blocked by hand',
    by,
    times: before?.times ?? 0,
    expiresAt: input.hours === null ? null : new Date(Date.now() + input.hours * HOUR),
  })
  if (!saved)
    throw new UserError(
      409,
      'too_many_blocks',
      'The list of blocked addresses is full.',
      'Unblock some first. For a big attack, use Cloudflare’s own rules.',
    )
  await syncRouting(ctx)
  return watchBlocks(ctx)
}

export async function unblockAddress(ctx: Ctx, id: string): Promise<WatchBlocks> {
  if (await store.endBlock(ctx.db, id)) await syncRouting(ctx)
  return watchBlocks(ctx)
}

export async function setAutoBlock(ctx: Ctx, on: boolean): Promise<WatchBlocks> {
  const { moduleRegistry } = await import('../../../core/modules/index.ts')
  const { modules } = await getSettings(ctx.db)
  await setSettings(ctx.db, {
    modules: { ...modules, [RADAR_MODULE_ID]: { ...modules[RADAR_MODULE_ID], autoBlock: on } },
  })
  moduleRegistry(ctx).forget()
  return watchBlocks(ctx, true)
}

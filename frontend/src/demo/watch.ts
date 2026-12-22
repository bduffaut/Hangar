// The tour's Security page (D101): a believable week of visitors and scripts, worked out from fixed
// numbers so every visit looks the same. Every address is one kept free for examples (RFC 5737).
import {
  type AttackKind,
  type LiveRequest,
  WATCH_RANGE_MS,
  WATCH_STEP_MINUTES,
  type WatchActivity,
  type WatchAddress,
  type WatchAddressDetail,
  type WatchBlocks,
  type WatchConnections,
  type WatchLive,
  type WatchOverview,
  type WatchRange,
} from '@hangar/shared'
import { demoProjects } from './data.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
/** The same "random" number between 0 and 1 for the same input. */
const noise = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}
const appName = (i: number) => demoProjects()[i]?.name ?? 'blog'

let autoBlock = false
let blocks: WatchBlocks['blocks'] = [
  {
    id: '00000000-0000-4000-8000-0000000b0001',
    address: '198.51.100.23',
    reason: 'Looking for passwords, Looking for source code',
    by: 'you',
    createdAt: ago(2 * DAY),
    expiresAt: new Date(Date.now() + 5 * DAY).toISOString(),
    hits: 1284,
    lastHitAt: ago(4 * MINUTE),
  },
]

type Seed = [string, string | null, number, number, AttackKind[], number, string | null, number]
// address, country, requests, attacks, kinds, score, agent, minutes since it was last seen
const SEEDS: Seed[] = [
  [
    '198.51.100.23',
    'NL',
    1412,
    126,
    ['secrets', 'code', 'exploit'],
    100,
    'python-requests/2.32',
    4,
  ],
  ['203.0.113.77', 'US', 340, 58, ['injection', 'traversal'], 100, 'sqlmap/1.8', 22],
  ['192.0.2.140', 'BR', 96, 31, ['wordpress'], 75, 'Mozilla/5.0', 48],
  ['203.0.113.9', 'T1', 41, 12, ['admin', 'exploit'], 60, null, 190],
  ['192.0.2.61', 'DE', 12, 2, ['secrets'], 60, 'Go-http-client/2.0', 400],
  ['198.51.100.200', 'SG', 7, 1, ['wordpress'], 25, 'Mozilla/5.0', 900],
  ['203.0.113.180', 'BE', 2210, 0, [], 0, 'Mozilla/5.0 (Macintosh)', 2],
  ['192.0.2.33', 'BE', 890, 0, [], 0, 'Mozilla/5.0 (iPhone)', 11],
]
const addresses = (): WatchAddress[] =>
  SEEDS.map(([address, country, requests, attacks, kinds, score, agent, minutes], i) => ({
    address,
    country,
    requests,
    attacks,
    kinds,
    score,
    agent,
    refused: Math.round(attacks / 6),
    errors: attacks,
    app: appName(i % 2),
    firstSeenAt: ago(minutes * MINUTE + (i + 1) * 9 * HOUR),
    lastSeenAt: ago(minutes * MINUTE),
    blocked: blocks.some((b) => b.address === address),
    canBlock: true,
  }))

export function demoWatch(range: WatchRange): WatchOverview {
  const step = WATCH_STEP_MINUTES[range] * MINUTE
  const points = WATCH_RANGE_MS[range] / step
  const end = Math.floor(Date.now() / step) * step
  const size = step / (30 * MINUTE)
  const series = Array.from({ length: points }, (_, i) => {
    const at = end - (points - 1 - i) * step
    // Quiet at night, busiest in the evening.
    const day = size > 20 ? 0.6 : 0.55 - 0.45 * Math.cos(((at % DAY) / DAY) * Math.PI * 2 - 0.6)
    const burst = noise(i * 7) > 0.88 ? 9 : 1
    return {
      at: new Date(at).toISOString(),
      ok: Math.round((60 + 220 * day + 40 * noise(i)) * size),
      refused: Math.round(3 * noise(i + 3) * size),
      attacks: Math.round(2.4 * noise(i + 5) * burst * size),
      blocked: i > points * 0.4 ? Math.round(5 * noise(i + 9) * burst * size) : 0,
    }
  })
  const sum = (k: 'ok' | 'refused' | 'attacks' | 'blocked') => series.reduce((n, p) => n + p[k], 0)
  const requests = sum('ok') + sum('refused') + sum('attacks') + sum('blocked')
  const totals = {
    requests,
    refused: sum('refused'),
    attacks: sum('attacks'),
    blocked: sum('blocked'),
    errors: Math.round(requests * 0.012),
    bytes: requests * 48_000,
    averageMs: 84,
  }
  const all = addresses()
  const share = (part: number) => Math.round(totals.attacks * part)
  return {
    range,
    since: ago(30 * DAY),
    problem: null,
    alertness: 'watchful',
    lastHour: { attacks: 14, attackers: 3 },
    score: autoBlock ? 81 : 71,
    lost: 19,
    boosts: [
      { id: 'auto-block', points: 10, done: autoBlock },
      { id: 'backups', points: 10, done: true },
      { id: 'metrics', points: 5, done: true },
      { id: 'alert-channel', points: 5, done: true },
    ],
    totals,
    previous: {
      ...totals,
      requests: Math.round(requests * 0.91),
      attacks: Math.round(totals.attacks * 1.3),
      refused: Math.round(totals.refused * 1.1),
      bytes: totals.bytes * 0.88,
    },
    series,
    sources: [
      { source: 'internet', requests: Math.round(requests * 0.62) },
      { source: 'network', requests: Math.round(requests * 0.07) },
      { source: 'tailscale', requests: Math.round(requests * 0.31) },
    ],
    apps: [0.48, 0.27, 0.17].map((part, i) => ({
      name: appName(i),
      requests: Math.round(requests * part),
      attacks: share(part),
      errors: Math.round(totals.errors * part),
      bytes: totals.bytes * part,
      averageMs: 60 + i * 35,
    })),
    kinds: [
      { kind: 'secrets', requests: share(0.36) },
      { kind: 'wordpress', requests: share(0.27) },
      { kind: 'code', requests: share(0.18) },
      { kind: 'injection', requests: share(0.12) },
      { kind: 'exploit', requests: share(0.07) },
    ],
    countries: [
      { country: 'NL', addresses: 1, attacks: share(0.5) },
      { country: 'US', addresses: 1, attacks: share(0.25) },
      { country: 'BR', addresses: 1, attacks: share(0.15) },
      { country: 'T1', addresses: 1, attacks: share(0.1) },
    ],
    paths: ['/.env', '/wp-login.php', '/.git/config', '/xmlrpc.php', '/cgi-bin/luci'].map(
      (path, i) => ({ path, requests: share(0.24 - i * 0.045) }),
    ),
    mostWanted: all.filter((a) => a.attacks > 0),
    blockedNow: blocks.length,
    autoBlock,
  }
}

const TARGETS: [string, string, number, AttackKind | null][] = [
  ['203.0.113.180', '/', 200, null],
  ['203.0.113.180', '/assets/app.js', 200, null],
  ['192.0.2.33', '/photos/recent', 200, null],
  ['198.51.100.23', '/.env', 404, 'secrets'],
  ['192.0.2.33', '/api/albums', 200, null],
  ['192.0.2.140', '/wp-login.php', 404, 'wordpress'],
  ['203.0.113.180', '/about', 304, null],
  ['203.0.113.77', '/search', 400, 'injection'],
]
/** One request every two seconds, numbered by the clock, so asking again brings the next ones. */
const started = Date.now()
const TICK = 2000
function liveAt(id: number): LiveRequest {
  const [address, path, status, kind] = TARGETS[Math.floor(noise(id) * TARGETS.length)]!
  const seed = SEEDS.find((s) => s[0] === address)!
  const blocked = blocks.some((b) => b.address === address)
  return {
    id,
    at: new Date(started + (id - 40) * TICK).toISOString(),
    source: 'internet',
    address,
    country: seed[1],
    app: blocked ? null : appName(id % 3),
    method: 'GET',
    path,
    status: blocked ? 418 : status,
    ms: blocked ? 0 : Math.round(12 + noise(id + 2) * 140),
    kind: blocked ? null : kind,
    blocked,
  }
}
export function demoLive(after: number): WatchLive {
  const newest = 40 + Math.floor((Date.now() - started) / TICK)
  const from = Math.max(after, newest - 40)
  return {
    requests: Array.from({ length: Math.max(0, newest - from) }, (_, i) => liveAt(newest - i)),
    perSecond: 0.5,
  }
}

export const demoAddresses = (all: boolean) => ({
  addresses: addresses().filter((a) => all || a.attacks > 0),
})

export function demoAddress(address: string): WatchAddressDetail | null {
  const found = addresses().find((a) => a.address === address)
  if (!found) return null
  const paths = TARGETS.filter((t) => t[0] === address && t[3] !== null)
  return {
    address: found,
    requests: Array.from({ length: Math.min(12, found.attacks) }, (_, i) => {
      const [, path, status, kind] = paths[i % Math.max(1, paths.length)] ?? [
        '',
        '/phpmyadmin/',
        404,
        'admin' as const,
      ]
      return {
        at: ago((i + 1) * 7 * MINUTE),
        app: found.app,
        method: 'GET',
        path,
        status,
        kind,
      }
    }),
  }
}

export const demoBlocks = (): WatchBlocks => ({ blocks, autoBlock })
export function demoBlock(body: { address: string; hours: number | null }): WatchBlocks {
  blocks = [
    {
      id: crypto.randomUUID(),
      address: body.address,
      reason: 'Blocked by hand',
      by: 'you',
      createdAt: ago(0),
      expiresAt:
        body.hours === null ? null : new Date(Date.now() + body.hours * HOUR).toISOString(),
      hits: 0,
      lastHitAt: null,
    },
    ...blocks.filter((b) => b.address !== body.address),
  ]
  return demoBlocks()
}
export function demoUnblock(id: string): WatchBlocks {
  blocks = blocks.filter((b) => b.id !== id)
  return demoBlocks()
}
export function demoAutoBlock(on: boolean): WatchBlocks {
  autoBlock = on
  return demoBlocks()
}

export const demoConnections = (): WatchConnections => ({
  checkedAt: ago(2 * MINUTE),
  problem: null,
  apps: [
    {
      name: appName(0),
      sentPerSecond: 48_200,
      receivedPerSecond: 9100,
      inside: 6,
      outside: [
        { address: '203.0.113.40', port: 443, service: 'Web', connections: 3, warning: null },
        { address: '192.0.2.12', port: 587, service: 'Mail', connections: 1, warning: null },
      ],
    },
    {
      name: appName(1),
      sentPerSecond: 1200,
      receivedPerSecond: 640,
      inside: 2,
      outside: [
        { address: '198.51.100.90', port: 443, service: 'Web', connections: 1, warning: null },
      ],
    },
    {
      name: appName(2),
      sentPerSecond: 310,
      receivedPerSecond: 95,
      inside: 1,
      outside: [],
    },
  ],
})

export function demoActivity(): WatchActivity {
  const event = (
    n: number,
    minutes: number,
    kind: WatchActivity['events'][number]['kind'],
    username: string,
    what: string | null = null,
    target: string | null = null,
  ) => ({
    id: `demo-${n}`,
    at: ago(minutes * MINUTE),
    kind,
    username,
    address: username === 'sam' ? '100.101.7.20' : '100.90.12.4',
    what,
    target,
  })
  return {
    events: [
      event(1, 6, 'change', 'you', 'Block address'),
      event(2, 55, 'change', 'you', 'Deploy app', appName(0)),
      event(3, 58, 'sign_in', 'you'),
      event(4, 190, 'change', 'sam', 'Replace env', appName(1)),
      event(5, 192, 'sign_in', 'sam'),
      event(6, 193, 'sign_in_failed', 'sam'),
      event(7, 1500, 'refused', 'sam', 'Update settings'),
    ],
    sessions: [
      {
        id: '0'.repeat(32),
        username: 'you',
        signedInAt: ago(58 * MINUTE),
        lastSeenAt: ago(MINUTE),
        current: true,
      },
      {
        id: '1'.repeat(32),
        username: 'sam',
        signedInAt: ago(192 * MINUTE),
        lastSeenAt: ago(80 * MINUTE),
        current: false,
      },
    ],
  }
}

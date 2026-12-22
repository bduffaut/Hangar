// The watch (D101): what Security sees of the traffic to this computer. Every request the proxy
// answered is counted, the odd ones are kept, each address gets a danger score, and an admin (or
// Hangar, when asked to) can block one. All of it is worked out and kept on the computer itself.
import { z } from 'zod'

/** Where a request came from: the internet, the network the computer is on, or Tailscale. */
export const TRAFFIC_SOURCES = ['internet', 'network', 'tailscale'] as const
export type TrafficSource = (typeof TRAFFIC_SOURCES)[number]

export const trafficSourceCopy: Record<TrafficSource, string> = {
  internet: 'Internet',
  network: 'Your network',
  tailscale: 'Tailscale',
}

/**
 * What a suspicious request was after. `points` is what one such request adds to its address's
 * danger score; a kind that only attack scripts send adds the most.
 */
export const ATTACK_KINDS = {
  secrets: {
    name: 'Looking for passwords',
    detail: 'Asked for files that hold keys and passwords, like .env.',
    points: 30,
  },
  code: {
    name: 'Looking for source code',
    detail: 'Asked for code or backups left on a site by mistake, like .git.',
    points: 30,
  },
  injection: {
    name: 'Trying to break in',
    detail: 'Sent a database command, a script or a shell command inside an address.',
    points: 40,
  },
  traversal: {
    name: 'Reaching for system files',
    detail: 'Tried to climb out of the site’s folder to files of the computer.',
    points: 40,
  },
  wordpress: {
    name: 'Hunting WordPress',
    detail: 'Asked for WordPress sign-in and admin pages.',
    points: 25,
  },
  admin: {
    name: 'Hunting admin pages',
    detail: 'Asked for database tools and admin pages that are often left open.',
    points: 25,
  },
  exploit: {
    name: 'Trying a known hole',
    detail: 'Asked for the address of a known security hole in a router, camera or server.',
    points: 30,
  },
  scanner: {
    name: 'Using a scanning tool',
    detail: 'Named itself as a tool made for finding weak spots.',
    points: 30,
  },
} as const
export type AttackKind = keyof typeof ATTACK_KINDS
export const ATTACK_KIND_IDS = Object.keys(ATTACK_KINDS) as AttackKind[]
const attackKind = z.enum(ATTACK_KIND_IDS as [AttackKind, ...AttackKind[]])

/** How dangerous an address looks, from its score (0 to 100). */
export const DANGER_LEVELS = ['calm', 'odd', 'suspicious', 'attacker'] as const
export type DangerLevel = (typeof DANGER_LEVELS)[number]
export const dangerLevelCopy: Record<DangerLevel, string> = {
  calm: 'Nothing odd',
  odd: 'A bit odd',
  suspicious: 'Suspicious',
  attacker: 'Attacker',
}
/** From this score on, automatic blocking blocks the address. */
export const AUTO_BLOCK_SCORE = 80
export const dangerLevel = (score: number): DangerLevel =>
  score >= AUTO_BLOCK_SCORE ? 'attacker' : score >= 45 ? 'suspicious' : score >= 15 ? 'odd' : 'calm'

/** How the last hour looks, for the whole computer. */
export const ALERTNESS = ['calm', 'watchful', 'busy', 'attack'] as const
export type Alertness = (typeof ALERTNESS)[number]
export const alertnessCopy: Record<Alertness, { label: string; meaning: string }> = {
  calm: { label: 'All quiet', meaning: 'Nobody tried anything in the last hour.' },
  watchful: {
    label: 'The usual noise',
    meaning: 'A few scripts knocked in the last hour. Every site on the internet sees this.',
  },
  busy: {
    label: 'Busier than usual',
    meaning: 'More attack attempts than most hours. Look at the addresses behind them.',
  },
  attack: {
    label: 'Under attack',
    meaning: 'A lot of attack attempts right now. Block the addresses that keep trying.',
  },
}

const NICK_FIRST =
  'Sneaky Grumpy Nosy Clumsy Restless Greedy Shifty Sleepy Pushy Rusty Soggy Lanky Wobbly Dusty Cheeky Prickly Noisy Hasty Crooked Gloomy Bumbling Slippery Jittery Stubborn Muddy Peevish Creaky Bossy Fumbling Skulking Tatty Whiny'.split(
    ' ',
  )
const NICK_LAST =
  'Badger Magpie Raccoon Weasel Gull Ferret Crab Possum Pigeon Goose Jackal Stoat Toad Moth Newt Vulture Hyena Beetle Rook Eel Mole Wasp Marten Lemming Barnacle Leech Cuckoo Lynx Mantis Walrus Otter Gecko'.split(
    ' ',
  )
/** The same silly name for the same address every time: easier to remember than numbers. */
export function nicknameOf(address: string): string {
  let h = 2166136261
  for (let i = 0; i < address.length; i++) h = Math.imul(h ^ address.charCodeAt(i), 16777619)
  h ^= h >>> 15
  h = Math.imul(h, 2246822507) >>> 0
  return `${NICK_FIRST[h % NICK_FIRST.length]} ${NICK_LAST[(h >>> 12) % NICK_LAST.length]}`
}

export const WATCH_RANGES = ['24h', '7d', '30d'] as const
export type WatchRange = (typeof WATCH_RANGES)[number]
export const watchRangeCopy: Record<WatchRange, string> = {
  '24h': 'Last day',
  '7d': 'Last week',
  '30d': 'Last month',
}
/** How wide one point of the chart is, in minutes. */
export const WATCH_STEP_MINUTES: Record<WatchRange, number> = { '24h': 30, '7d': 120, '30d': 720 }
export const WATCH_RANGE_MS: Record<WatchRange, number> = {
  '24h': 86_400_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000,
}

export const TRAFFIC_KEPT_DAYS = 30
export const REQUESTS_KEPT_DAYS = 7
export const ACTIVITY_KEPT_DAYS = 90
export const ADDRESSES_LISTED = 100
export const LIVE_REQUESTS_KEPT = 200
export const BLOCKS_MAX = 500
/** How long a block lasts; null is until someone removes it. */
export const BLOCK_HOURS = [24, 168, 720] as const

const count = z.number().int().nonnegative()

const totals = z.object({
  requests: count,
  /** Requests a browser or script was refused: 401, 403 and 429. */
  refused: count,
  /** Requests that looked like an attack. */
  attacks: count,
  /** Requests turned away because their address is blocked. */
  blocked: count,
  errors: count,
  bytes: z.number().nonnegative(),
  /** Mean time to answer, in milliseconds; null with no requests. */
  averageMs: z.number().nonnegative().nullable(),
})
export type TrafficTotals = z.infer<typeof totals>

export const watchAddress = z.object({
  /** An IPv4 address, or the /64 an IPv6 address is in: one home or server has a whole /64. */
  address: z.string(),
  /** Two letters from Cloudflare, "T1" for Tor, or null when nobody said. */
  country: z.string().nullable(),
  requests: count,
  refused: count,
  errors: count,
  attacks: count,
  kinds: z.array(attackKind),
  score: z.number().int().min(0).max(100),
  /** What it calls itself (its User-Agent). Anyone can write anything here. */
  agent: z.string().nullable(),
  /** The app it asked last; null for none of them. */
  app: z.string().nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  blocked: z.boolean(),
  /** False for addresses on your own network, which Hangar never blocks. */
  canBlock: z.boolean(),
})
export type WatchAddress = z.infer<typeof watchAddress>

export const watchBoost = z.object({
  id: z.enum(['auto-block', 'metrics', 'alert-channel', 'backups']),
  points: count,
  done: z.boolean(),
})
export type WatchBoost = z.infer<typeof watchBoost>
export const watchBoostCopy: Record<WatchBoost['id'], { title: string; detail: string }> = {
  'auto-block': {
    title: 'Block attackers automatically',
    detail: 'An address that is clearly attacking is turned away before it reaches an app.',
  },
  metrics: {
    title: 'Turn on Metrics',
    detail: 'Security can then notice an app using far more CPU or memory than it usually does.',
  },
  'alert-channel': {
    title: 'Get alerts outside the dashboard',
    detail: 'A phone, chat or email hears about something serious while you are not looking.',
  },
  backups: {
    title: 'Back up every night',
    detail: 'If something does go wrong, you can go back to yesterday.',
  },
}

export const watchOverview = z.object({
  range: z.enum(WATCH_RANGES),
  /** When counting began, or null when no request was counted yet. */
  since: z.string().nullable(),
  /** Why traffic is not being counted, in words, or null when it is. */
  problem: z.string().nullable(),
  alertness: z.enum(ALERTNESS),
  lastHour: z.object({ attacks: count, attackers: count }),
  score: z.number().int().min(0).max(100),
  /** Points lost to open findings. */
  lost: count,
  boosts: z.array(watchBoost),
  totals,
  /** The same length of time just before, to compare with. */
  previous: totals,
  series: z.array(
    z.object({
      at: z.string(),
      ok: count,
      refused: count,
      attacks: count,
      blocked: count,
    }),
  ),
  sources: z.array(z.object({ source: z.enum(TRAFFIC_SOURCES), requests: count })),
  apps: z.array(
    z.object({
      name: z.string().nullable(),
      requests: count,
      attacks: count,
      errors: count,
      bytes: z.number().nonnegative(),
      averageMs: z.number().nonnegative().nullable(),
    }),
  ),
  kinds: z.array(z.object({ kind: attackKind, requests: count })),
  countries: z.array(z.object({ country: z.string(), addresses: count, attacks: count })),
  /** The most asked-for attack paths. */
  paths: z.array(z.object({ path: z.string(), requests: count })),
  mostWanted: z.array(watchAddress),
  blockedNow: count,
  autoBlock: z.boolean(),
})
export type WatchOverview = z.infer<typeof watchOverview>

export const watchQuery = z.object({ range: z.enum(WATCH_RANGES).default('24h') })

export const liveRequest = z.object({
  id: count,
  at: z.string(),
  source: z.enum(TRAFFIC_SOURCES),
  /** Null over Tailscale, where the proxy only sees Tailscale itself. */
  address: z.string().nullable(),
  country: z.string().nullable(),
  app: z.string().nullable(),
  method: z.string(),
  /** Without anything after `?`, which can hold secrets. */
  path: z.string(),
  status: count,
  ms: z.number().nonnegative(),
  kind: attackKind.nullable(),
  blocked: z.boolean(),
})
export type LiveRequest = z.infer<typeof liveRequest>
export const watchLiveQuery = z.object({ after: z.coerce.number().int().nonnegative().default(0) })
export const watchLive = z.object({
  /** Newest first. */
  requests: z.array(liveRequest),
  /** Requests a second over the last minute. */
  perSecond: z.number().nonnegative(),
})
export type WatchLive = z.infer<typeof watchLive>

export const watchAddressesQuery = z.object({
  range: z.enum(WATCH_RANGES).default('24h'),
  show: z.enum(['odd', 'all']).default('odd'),
})
export const watchAddresses = z.object({ addresses: z.array(watchAddress) })

export const watchAddressParams = z.object({ address: z.string().min(2).max(64) })
export const watchAddressDetail = z.object({
  address: watchAddress,
  /** Its refused and suspicious requests, newest first. */
  requests: z.array(
    z.object({
      at: z.string(),
      app: z.string().nullable(),
      method: z.string(),
      path: z.string(),
      status: count,
      kind: attackKind.nullable(),
    }),
  ),
})
export type WatchAddressDetail = z.infer<typeof watchAddressDetail>

export const watchBlock = z.object({
  id: z.string(),
  address: z.string(),
  reason: z.string(),
  /** Who blocked it, or null when Hangar did. */
  by: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
  /** Requests turned away since. */
  hits: count,
  lastHitAt: z.string().nullable(),
})
export type WatchBlock = z.infer<typeof watchBlock>
export const watchBlocks = z.object({ blocks: z.array(watchBlock), autoBlock: z.boolean() })
export type WatchBlocks = z.infer<typeof watchBlocks>
export const watchBlockBody = z.object({
  address: z
    .string()
    .trim()
    .min(2, 'Type the address to block, like 203.0.113.7.')
    .max(64, 'That is too long to be an address.'),
  hours: z.union([...BLOCK_HOURS.map((h) => z.literal(h)), z.null()], {
    error: 'Pick how long the block lasts from the list.',
  }),
  reason: z.string().trim().max(200, 'Use at most 200 characters for the reason.').default(''),
})
export const watchBlockParams = z.object({ id: z.uuid() })
export const watchAutoBlockBody = z.object({ on: z.boolean() })

/** Ports that mean something, for the list of what apps talk to. */
export const appConnection = z.object({
  address: z.string(),
  port: count,
  /** What usually answers on that port, or null. */
  service: z.string().nullable(),
  connections: count,
  /** Why this one deserves a look, or null. */
  warning: z.string().nullable(),
})
export const watchConnections = z.object({
  checkedAt: z.string().nullable(),
  problem: z.string().nullable(),
  apps: z.array(
    z.object({
      name: z.string(),
      /** Bytes a second since the look before; null on the first. */
      sentPerSecond: z.number().nonnegative().nullable(),
      receivedPerSecond: z.number().nonnegative().nullable(),
      outside: z.array(appConnection),
      /** Connections that stay between Hangar's own containers and your network. */
      inside: count,
    }),
  ),
})
export type WatchConnections = z.infer<typeof watchConnections>

export const ACTIVITY_KINDS = ['sign_in', 'sign_in_failed', 'change', 'refused'] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]
export const watchActivity = z.object({
  events: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      kind: z.enum(ACTIVITY_KINDS),
      username: z.string(),
      address: z.string(),
      /** For a change, what it was, from the name of the endpoint. */
      what: z.string().nullable(),
      /** For a change, the app or thing it was about. */
      target: z.string().nullable(),
    }),
  ),
  sessions: z.array(
    z.object({
      id: z.string(),
      username: z.string(),
      signedInAt: z.string(),
      lastSeenAt: z.string(),
      current: z.boolean(),
    }),
  ),
})
export type WatchActivity = z.infer<typeof watchActivity>
export const watchSessionParams = z.object({ id: z.string().regex(/^[0-9a-f]{32}$/) })

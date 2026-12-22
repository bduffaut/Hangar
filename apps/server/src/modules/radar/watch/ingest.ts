// From the proxy's log to counts (D101). Pure: text in, rows out. The service reads the log every
// few seconds, hands over what is new, and saves what comes back.
import type { AttackKind, TrafficSource } from '@hangar/shared'
import { isInternet, visitorKey } from '../../../platform/net.ts'
import { BLOCKED_ROUTER } from '../../../platform/proxy.ts'
import { classify } from './classify.ts'

/** What Hangar's own pages count under. No app can have this name: theirs are lowercase. */
export const HANGAR_ITSELF = 'Hangar'

export interface Seen {
  at: number
  source: TrafficSource
  /** Null over Tailscale, where every request comes from the computer itself. */
  address: string | null
  country: string | null
  /** The app's name, HANGAR_ITSELF, or '' when nothing answers there. */
  app: string
  host: string
  method: string
  path: string
  status: number
  bytes: number
  ms: number
  agent: string | null
  kind: AttackKind | null
  blocked: boolean
}

const APP_ROUTER =
  /^(?:app-|public-|https-|visits-|secure_public_|secure_visits_|tohttps_)([a-z0-9-]+)$/
const OWN_ROUTERS = new Set(['tower', 'tower-private', 'hooks', 'secure_hooks'])

export function appOfRouter(router: string): string {
  const name = router.replace(/@file$/, '')
  if (OWN_ROUTERS.has(name)) return HANGAR_ITSELF
  return APP_ROUTER.exec(name)?.[1] ?? ''
}

/** Text a stranger chose, made safe to keep and show: no control characters, and not endless. */
const tidy = (text: unknown, max: number) =>
  String(text ?? '')
    .replace(/[\p{Cc}\p{Surrogate}]/gu, '')
    .slice(0, max)

function sourceOf(entrypoint: string, address: string | null): TrafficSource | null {
  if (entrypoint === 'public' || entrypoint === 'websecure') return 'internet'
  if (entrypoint === 'private' || /^https84\d\d$/.test(entrypoint)) return 'tailscale'
  // Port 80 is the home network's, unless the computer itself is out on the internet.
  if (entrypoint === 'web') return address && isInternet(address) ? 'internet' : 'network'
  return null
}

/** One line of the log, or null for one that is not a visitor's request or can't be read. */
export function readLine(line: string): Seen | null {
  if (!line.startsWith('{')) return null
  let entry: Record<string, unknown>
  try {
    entry = JSON.parse(line) as Record<string, unknown>
  } catch {
    return null
  }
  const at = Date.parse(String(entry.StartUTC ?? entry.time ?? ''))
  const status = Number(entry.DownstreamStatus)
  if (!Number.isFinite(at) || !Number.isInteger(status) || status < 0 || status > 999) return null
  const headers = new Map(
    Object.entries(entry)
      .filter(([k]) => k.startsWith('request_'))
      .map(([k, v]) => [k.slice(8).toLowerCase(), String(v)]),
  )
  const entrypoint = String(entry.entryPointName ?? '')
  // Only the tunnel's entrypoint: straight to a port, anyone can send Cloudflare's headers.
  const tunnel = entrypoint === 'public'
  const address = visitorKey(
    (tunnel && headers.get('cf-connecting-ip')) || String(entry.ClientHost ?? ''),
  )
  const source = sourceOf(entrypoint, address)
  if (!source) return null
  const country = tunnel ? (headers.get('cf-ipcountry') ?? '').toUpperCase() : ''
  const target = String(entry.RequestPath ?? '')
  const agent = tidy(headers.get('user-agent'), 200) || null
  const router = String(entry.RouterName ?? '')
  const blocked = router.startsWith(BLOCKED_ROUTER)
  return {
    at,
    source,
    address: source === 'tailscale' ? null : address,
    country: /^(?:[A-Z]{2}|T1)$/.test(country) && country !== 'XX' ? country : null,
    app: appOfRouter(router),
    host: tidy(entry.RequestHost, 200),
    method: tidy(entry.RequestMethod, 10),
    path: tidy(target.split('?')[0], 300) || '/',
    status,
    bytes: Math.max(0, Number(entry.DownstreamContentSize) || 0),
    ms: Math.max(0, (Number(entry.Duration) || 0) / 1e6),
    agent,
    // Your own devices are not attackers, whatever an app's own pages are called.
    kind: source === 'tailscale' || blocked ? null : classify({ target, status, agent }),
    blocked,
  }
}

export const isRefused = (s: Pick<Seen, 'status' | 'blocked'>) =>
  !s.blocked && (s.status === 401 || s.status === 403 || s.status === 429)
export const isError = (s: Pick<Seen, 'status' | 'blocked'>) =>
  !s.blocked && !isRefused(s) && s.status >= 400

export const BUCKET_MS = 5 * 60_000

export interface Bucket {
  at: Date
  source: TrafficSource
  app: string
  requests: number
  refused: number
  errors: number
  attacks: number
  blocked: number
  bytes: number
  ms: number
}

export interface AddressDay {
  address: string
  day: string
  country: string | null
  agent: string | null
  app: string
  requests: number
  refused: number
  errors: number
  blocked: number
  attacks: number
  kinds: Partial<Record<AttackKind, number>>
  firstSeenAt: Date
  lastSeenAt: Date
}

/** Adds requests up into the rows the database keeps. */
export function tally(seen: Seen[]): { buckets: Bucket[]; addresses: AddressDay[] } {
  const buckets = new Map<string, Bucket>()
  const addresses = new Map<string, AddressDay>()
  for (const s of seen) {
    const one = {
      refused: Number(isRefused(s)),
      errors: Number(isError(s)),
      attacks: Number(s.kind !== null),
      blocked: Number(s.blocked),
    }
    const start = Math.floor(s.at / BUCKET_MS) * BUCKET_MS
    const bucketKey = `${start} ${s.source} ${s.app}`
    let b = buckets.get(bucketKey)
    if (!b) {
      b = {
        ...{ at: new Date(start), source: s.source, app: s.app, requests: 0, refused: 0 },
        ...{ errors: 0, attacks: 0, blocked: 0, bytes: 0, ms: 0 },
      }
      buckets.set(bucketKey, b)
    }
    b.requests++
    b.refused += one.refused
    b.errors += one.errors
    b.attacks += one.attacks
    b.blocked += one.blocked
    b.bytes += s.bytes
    b.ms += s.ms

    if (!s.address) continue
    const at = new Date(s.at)
    const day = at.toISOString().slice(0, 10)
    const addressKey = `${s.address} ${day}`
    let a = addresses.get(addressKey)
    if (!a) {
      a = {
        ...{ address: s.address, day, country: null, agent: null, app: '', requests: 0 },
        ...{ refused: 0, errors: 0, blocked: 0, attacks: 0, kinds: {} },
        ...{ firstSeenAt: at, lastSeenAt: at },
      }
      addresses.set(addressKey, a)
    }
    a.requests++
    a.refused += one.refused
    a.errors += one.errors
    a.attacks += one.attacks
    a.blocked += one.blocked
    if (s.kind) a.kinds[s.kind] = (a.kinds[s.kind] ?? 0) + 1
    a.country = s.country ?? a.country
    a.agent = s.agent ?? a.agent
    a.app = s.app || a.app
    if (at < a.firstSeenAt) a.firstSeenAt = at
    if (at > a.lastSeenAt) a.lastSeenAt = at
  }
  return { buckets: [...buckets.values()], addresses: [...addresses.values()] }
}

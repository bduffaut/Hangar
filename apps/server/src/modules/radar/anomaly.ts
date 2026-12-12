// Anomalies (D82): the computer or an app behaving unlike itself, from Instruments' readings. A
// reading is unusual when it sits far outside its own last day, measured by the median and the
// median absolute deviation (robust to the spikes a day normally has), and is also high in plain
// terms, so a quiet app going from 1% to 4% never alerts. Pure: the sweep fetches the series.
import type { InstrumentPoint } from '@hangar/shared'
import type { Draft } from './finding.ts'

/** Readings every 5 minutes over the last day. */
export const ANOMALY_STEP = 300
export const ANOMALY_WINDOW = 86_400
/** The latest 15 minutes are compared with everything before them. */
const RECENT_POINTS = 3
/** At least 3 hours of history before anything is called unusual. */
const MIN_BASELINE = 36
/** How many deviations out counts as unusual. */
const Z_LIMIT = 6

export interface Series {
  /** Null for the computer. */
  projectId: string | null
  name: string
  points: InstrumentPoint[]
}

const values = (points: InstrumentPoint[]) =>
  points.map(([, v]) => v).filter((v): v is number => v !== null && Number.isFinite(v))

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/**
 * How unusual the latest readings are against the rest: a robust z-score, or null with too
 * little history. A flat baseline uses a small floor for its spread, so one blip on a perfectly
 * steady line isn't infinitely unusual.
 */
export function unusualness(
  points: InstrumentPoint[],
  floor: number,
): { z: number; recent: number; usual: number } | null {
  const all = values(points)
  if (all.length < MIN_BASELINE + RECENT_POINTS) return null
  const baseline = all.slice(0, -RECENT_POINTS)
  const recentValues = all.slice(-RECENT_POINTS)
  const usual = median(baseline)
  const mad = median(baseline.map((v) => Math.abs(v - usual)))
  const spread = Math.max(1.4826 * mad, floor)
  // The calmest of the latest readings, so one sample alone never counts.
  const recent = Math.min(...recentValues)
  return { z: (recent - usual) / spread, recent, usual }
}

const pct = (v: number) => `${Math.round(v)}%`
const mb = (v: number) =>
  v >= 1024 ** 3 ? `${(v / 1024 ** 3).toFixed(1)} GB` : `${Math.round(v / 1024 ** 2)} MB`

export function cpuFinding(s: Series, host: boolean): Draft | null {
  const u = unusualness(s.points, host ? 2 : 1)
  // The computer above 70% of all cores, or an app above half a core.
  if (!u || u.z < Z_LIMIT || u.recent < (host ? 70 : 50)) return null
  const who = host ? 'The computer' : s.name
  return {
    check: 'cpu-unusual',
    subject: s.projectId ?? 'host',
    severity: 'medium',
    title: `${who} is using unusual CPU`,
    detail: `${who} has used ${pct(u.recent)} ${host ? 'of its CPU' : 'of one core'} for the last 15 minutes, against ${pct(u.usual)} usually. A job that runs once in a while does this, and so does a miner someone slipped in.`,
    steps: host
      ? [
          'Open Instruments to see which app it is, or run `top` on the computer.',
          'If nothing you started explains it, check the apps updated or installed lately.',
        ]
      : [
          `Open ${s.name}'s logs and see what it is doing.`,
          "If it isn't something you expect, stop it and check its image and settings.",
        ],
    projectId: s.projectId,
    fix: null,
  }
}

export function memoryFinding(s: Series, host: boolean): Draft | null {
  const u = unusualness(s.points, host ? 2 : 32 * 1024 ** 2)
  if (!u || u.z < Z_LIMIT) return null
  // The computer above 85%, or an app at least half again its usual and above 256 MB.
  if (host ? u.recent < 85 : u.recent < Math.max(u.usual * 1.5, 256 * 1024 ** 2)) return null
  const who = host ? 'The computer' : s.name
  return {
    check: 'memory-unusual',
    subject: s.projectId ?? 'host',
    severity: host ? 'medium' : 'low',
    title: `${who} is using unusual memory`,
    detail: host
      ? `The computer has used ${pct(u.recent)} of its memory for the last 15 minutes, against ${pct(u.usual)} usually. When it runs out, Linux stops apps to free some.`
      : `${s.name} uses ${mb(u.recent)}, against ${mb(u.usual)} usually.`,
    steps: host
      ? ['Open Instruments to see which app grew.']
      : [
          `Open ${s.name}'s logs, and restart it if it is stuck. A memory limit in hangar.yml keeps it from taking the computer down.`,
        ],
    projectId: s.projectId,
    fix: null,
  }
}

/** Least-squares slope (per second) and how well a line fits (r²). */
export function trend(points: InstrumentPoint[]): { slope: number; r2: number } | null {
  const pts = points.filter((p): p is [number, number] => p[1] !== null)
  if (pts.length < 12) return null
  const n = pts.length
  const mx = pts.reduce((a, [x]) => a + x, 0) / n
  const my = pts.reduce((a, [, y]) => a + y, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (const [x, y] of pts) {
    sxy += (x - mx) * (y - my)
    sxx += (x - mx) ** 2
    syy += (y - my) ** 2
  }
  if (sxx === 0 || syy === 0) return null
  return { slope: sxy / sxx, r2: (sxy * sxy) / (sxx * syy) }
}

/**
 * An app whose memory has climbed steadily for the last 6 hours, by half again and at least
 * 200 MB: the usual sign of a leak, which ends with the app being stopped.
 */
export function climbingFinding(s: Series): Draft | null {
  const last6h = s.points.slice(-72)
  const t = trend(last6h)
  const vals = values(last6h)
  if (!t || t.slope <= 0 || t.r2 < 0.9 || vals.length < 12) return null
  const first = vals[0]!
  const last = vals.at(-1)!
  if (last < first * 1.5 || last - first < 200 * 1024 ** 2) return null
  return {
    check: 'memory-climbing',
    subject: s.projectId ?? 'host',
    severity: 'low',
    title: `${s.name}'s memory keeps climbing`,
    detail: `${s.name} went from ${mb(first)} to ${mb(last)} over the last 6 hours, steadily. Apps that leak memory do this until they are stopped.`,
    steps: [`Restarting ${s.name} frees it for now. A newer version may fix the leak.`],
    projectId: s.projectId,
    fix: null,
  }
}

export function anomalyFindings(input: {
  hostCpu: Series | null
  hostMemory: Series | null
  appCpu: Series[]
  appMemory: Series[]
}): Draft[] {
  const found: (Draft | null)[] = []
  if (input.hostCpu) found.push(cpuFinding(input.hostCpu, true))
  if (input.hostMemory) found.push(memoryFinding(input.hostMemory, true))
  for (const s of input.appCpu) found.push(cpuFinding(s, false))
  for (const s of input.appMemory) found.push(climbingFinding(s) ?? memoryFinding(s, false)) // a leak says more than a jump
  return found.filter((d): d is Draft => d !== null)
}

// Readings over time as a small table (D104), so a hot moment can be matched to the app that was
// busy then. Pure.
import type { InstrumentPoint } from '@hangar/shared'

/** Rows in one table: enough to see when, few enough to read. */
const ROWS = 48

export interface Column {
  name: string
  points: InstrumentPoint[]
  /** Divides each value, as for bytes shown in MB. */
  scale?: number
}

const minute = (seconds: number) => `${new Date(seconds * 1000).toISOString().slice(0, 16)}Z`

/** The highest value and when it was, for a summary. */
export function peakOf(points: InstrumentPoint[]): string | null {
  let best: [number, number] | null = null
  for (const [at, value] of points) {
    if (value !== null && (!best || value > best[1])) best = [at, value]
  }
  return best && minute(best[0])
}

/** One row per stretch of time with the highest value in it: an average would hide a short peak. */
export function overTime(columns: Column[]): string {
  const times = [...new Set(columns.flatMap((c) => c.points.map(([at]) => at)))].sort(
    (a, b) => a - b,
  )
  const size = Math.max(1, Math.ceil(times.length / ROWS))
  const values = columns.map((c) => new Map(c.points))
  const rows: string[] = []
  for (let i = 0; i < times.length; i += size) {
    const stretch = times.slice(i, i + size)
    const cells = columns.map(({ scale = 1 }, c) => {
      const seen = stretch.map((at) => values[c]!.get(at) ?? null).filter((v) => v !== null)
      return seen.length ? String(Math.round((Math.max(...seen) / scale) * 10) / 10) : ''
    })
    rows.push([minute(stretch[0]!), ...cells].join(','))
  }
  return [['from', ...columns.map((c) => c.name)].join(','), ...rows].join('\n')
}

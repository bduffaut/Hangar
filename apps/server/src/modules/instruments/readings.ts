// Named readings (D81): each PromQL query Hangar asks of Prometheus, defined once. The Instruments
// page uses them today; Radar's anomaly checks will reuse the same names instead of writing their
// own queries.
import type { InstrumentPoint } from '@hangar/shared'

/** What Hangar needs from a metrics store. Prometheus implements it; tests use a fake. */
export interface MetricsSource {
  /** One series per label set, over [from, to] (seconds) with points every `step` seconds. */
  range(query: string, from: number, to: number, step: number): Promise<RangeSeries[]>
  /** Whether the store answers at all. */
  ready(): Promise<boolean>
}

export interface RangeSeries {
  labels: Record<string, string>
  points: InstrumentPoint[]
}

/** A rate window that always covers at least two scrapes, whatever the step. */
const windowFor = (step: number) => `${Math.max(step * 2, 60)}s`

export const READINGS = {
  /** Percent of all cores in use. */
  hostCpu: (step: number) =>
    `100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[${windowFor(step)}])))`,
  /** Percent of memory in use (what Linux could not give back right away). */
  hostMemory: () => '100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)',
  /** Percent of the system disk in use. */
  hostDisk: () =>
    '100 * (1 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"})',
  /** The hottest sensor, in degrees Celsius: hardware monitors, or the thermal zones of an ARM board. */
  hostTemperature: () => 'max(node_hwmon_temp_celsius) or max(node_thermal_zone_temp)',
  /** Each app's CPU, in percent of one core, from core's own exporter. */
  appCpu: (step: number) =>
    `avg by (project_id, app) (avg_over_time(hangar_app_cpu_percent[${windowFor(step)}]))`,
  /** Each app's memory, in bytes. */
  appMemory: (step: number) =>
    `avg by (project_id, app) (avg_over_time(hangar_app_memory_bytes[${windowFor(step)}]))`,
} as const

export type ReadingName = keyof typeof READINGS

/** Rounds values for the wire: two decimals is more than a chart can show. */
export const roundPoints = (points: InstrumentPoint[]): InstrumentPoint[] =>
  points.map(([at, value]) => [at, value === null ? null : Math.round(value * 100) / 100])

/**
 * Prometheus leaves out the steps where a series had no sample. The chart needs every step, so a
 * missing one becomes null (a gap) instead of the line joining across it.
 */
export function fillSteps(
  points: InstrumentPoint[],
  from: number,
  to: number,
  step: number,
): InstrumentPoint[] {
  const byTime = new Map(points.map(([at, value]) => [at, value]))
  const filled: InstrumentPoint[] = []
  const start = Math.ceil(from / step) * step
  for (let at = start; at <= to; at += step) filled.push([at, byTime.get(at) ?? null])
  return filled
}

interface PrometheusMatrix {
  status: 'success' | 'error'
  error?: string
  data?: {
    resultType: string
    result: { metric: Record<string, string>; values: [number, string][] }[]
  }
}

/** Asks Prometheus's HTTP API, on the module's own network. */
export function createPrometheusSource(baseUrl: string, timeoutMs = 10_000): MetricsSource {
  return {
    async range(query, from, to, step) {
      const url = new URL('/api/v1/query_range', baseUrl)
      url.search = new URLSearchParams({
        query,
        start: String(from),
        end: String(to),
        step: String(step),
      }).toString()
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
      const body = (await response.json().catch(() => null)) as PrometheusMatrix | null
      if (!response.ok || body?.status !== 'success' || !body.data) {
        throw new Error(body?.error ?? `Prometheus answered HTTP ${response.status}`)
      }
      return body.data.result.map((r) => ({
        labels: r.metric,
        points: r.values.map(([at, value]): InstrumentPoint => {
          const n = Number(value)
          return [at, Number.isFinite(n) ? n : null]
        }),
      }))
    },
    async ready() {
      const response = await fetch(new URL('/-/ready', baseUrl), {
        signal: AbortSignal.timeout(3000),
      }).catch(() => null)
      return response?.ok ?? false
    },
  }
}

// Per-app readings for Prometheus, from core itself (D81). Core already reads each app's CPU and
// memory through the runtime, so Prometheus scrapes core instead of cAdvisor: cAdvisor would need
// the Docker socket mounted, which Hangar never gives anything but core.
import { readingsByApp } from '../../worker/copies.ts'
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Ctx } from '../../context.ts'
import { listProjectRoutes } from '../projects/repo.ts'

/** Where Prometheus scrapes core, under the module's API prefix so it is gone while it is off. */
export const SCRAPE_PATH = '/api/m/instruments/scrape'

/** The bearer token Prometheus sends; derived from the instance key, so nothing is stored. */
export function scrapeToken(instanceKey: Buffer): string {
  return createHmac('sha256', instanceKey).update('hangar-instruments-scrape').digest('hex')
}

/** Compares in constant time, so the token cannot be guessed a character at a time. */
export function isScrapeToken(header: string | undefined, token: string): boolean {
  const given = Buffer.from(header?.replace(/^Bearer\s+/i, '') ?? '')
  const want = Buffer.from(token)
  return given.length === want.length && timingSafeEqual(given, want)
}

export interface AppReading {
  projectId: string
  app: string
  cpuPercent: number
  memoryBytes: number
}

const escape = (value: string) =>
  value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')

/** Prometheus's text format, version 0.0.4. */
export function renderExposition(readings: AppReading[]): string {
  const lines: string[] = []
  const gauge = (name: string, help: string, value: (r: AppReading) => number) => {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`)
    for (const r of readings) {
      lines.push(`${name}{project_id="${escape(r.projectId)}",app="${escape(r.app)}"} ${value(r)}`)
    }
  }
  gauge('hangar_app_cpu_percent', 'CPU an app uses, in percent of one core.', (r) =>
    Number(r.cpuPercent.toFixed(3)),
  )
  gauge('hangar_app_memory_bytes', 'Memory an app uses, in bytes.', (r) =>
    Math.round(r.memoryBytes),
  )
  return `${lines.join('\n')}\n`
}

/** Reads every running app once, for one scrape. */
export async function readApps(ctx: Ctx): Promise<AppReading[]> {
  const [workloads, projects] = await Promise.all([
    ctx.runtime.list({ kind: 'app' }),
    listProjectRoutes(ctx.db),
  ])
  const names = new Map(projects.map((p) => [p.id, p.name]))
  const running = workloads.filter((w) => w.running && w.projectId && names.has(w.projectId))
  const stats = await Promise.all(running.map((w) => ctx.runtime.stats(w.id).catch(() => null)))
  // One series per app: its current deployment's copies (D84) added together. Two series with the
  // same labels would make Prometheus drop the whole scrape, as during a rolling deploy.
  const current = new Map(projects.map((p) => [p.id, p.deploymentId]))
  return [...readingsByApp(running, stats, current)].map(([projectId, s]) => ({
    projectId,
    app: names.get(projectId)!,
    cpuPercent: s.cpuPercent,
    memoryBytes: s.memoryUsedBytes,
  }))
}

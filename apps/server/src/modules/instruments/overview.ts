// The Instruments page's data (D81): the computer's readings and each app's, over one window.
import {
  INSTRUMENT_RANGES,
  type InstrumentPoint,
  type InstrumentRange,
  type InstrumentsOverview,
} from '@hangar/shared'
import { fillSteps, type MetricsSource, READINGS, roundPoints } from './readings.ts'

export interface OverviewViewer {
  admin: boolean
  /** The apps this viewer may see: their own, or all of them for an admin. */
  projects: { id: string; name: string }[]
}

export async function buildOverview(
  source: MetricsSource,
  range: InstrumentRange,
  viewer: OverviewViewer,
  now = Date.now(),
): Promise<InstrumentsOverview> {
  const { seconds, stepSeconds: step } = INSTRUMENT_RANGES[range]
  const to = Math.floor(now / 1000 / step) * step
  const from = to - seconds
  const empty = { range, host: null, apps: [] }
  if (!(await source.ready())) {
    return {
      ...empty,
      ready: false,
      problem: 'Prometheus is starting. Readings appear here a minute after it is up.',
    }
  }
  const single = async (query: string): Promise<InstrumentPoint[]> => {
    const [first] = await source.range(query, from, to, step)
    return first ? roundPoints(fillSteps(first.points, from, to, step)) : []
  }
  try {
    const [host, cpu, memory] = await Promise.all([
      viewer.admin
        ? Promise.all([
            single(READINGS.hostCpu(step)),
            single(READINGS.hostMemory()),
            single(READINGS.hostDisk()),
            single(READINGS.hostTemperature()),
          ])
        : null,
      source.range(READINGS.appCpu(step), from, to, step),
      source.range(READINGS.appMemory(step), from, to, step),
    ])
    const series = (all: typeof cpu, id: string) => {
      const found = all.find((s) => s.labels.project_id === id)
      return found ? roundPoints(fillSteps(found.points, from, to, step)) : []
    }
    const apps = viewer.projects
      .map((p) => ({
        projectId: p.id,
        name: p.name,
        cpu: series(cpu, p.id),
        memory: series(memory, p.id),
      }))
      // An app with no readings in the window never ran in it; leave it off the page.
      .filter((a) => a.cpu.length || a.memory.length)
      .sort((a, b) => a.name.localeCompare(b.name))
    return {
      range,
      ready: true,
      problem: null,
      host: host ? { cpu: host[0], memory: host[1], disk: host[2], temperature: host[3] } : null,
      apps,
    }
  } catch (error) {
    return {
      ...empty,
      ready: false,
      problem: `Prometheus could not answer: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

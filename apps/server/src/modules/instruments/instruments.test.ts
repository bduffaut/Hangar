import { describe, expect, it } from 'vitest'
import { isScrapeToken, renderExposition, scrapeToken } from './exporter.ts'
import { buildOverview } from './overview.ts'
import { fillSteps, type MetricsSource, READINGS, type RangeSeries } from './readings.ts'
import {
  NETWORK,
  nodeExporterSpec,
  prometheusConfig,
  prometheusSpec,
  PROMETHEUS_IMAGE,
  NODE_EXPORTER_IMAGE,
} from './services.ts'
import { instrumentsSettings } from './settings.ts'

const settings = instrumentsSettings.parse({})
const core = { host: 'hangar-core', port: '3000' }

describe('settings', () => {
  it('needs nothing but enabled', () => {
    expect(settings).toEqual({ retention: '15d', scrapeInterval: '15s' })
  })
  it('refuses a retention it cannot read', () => {
    expect(instrumentsSettings.safeParse({ retention: 'two weeks' }).success).toBe(false)
  })
})

describe('services', () => {
  it('pins both images by digest', () => {
    for (const image of [PROMETHEUS_IMAGE, NODE_EXPORTER_IMAGE]) {
      expect(image).toMatch(/:v[\d.]+@sha256:[0-9a-f]{64}$/)
    }
  })

  it('publishes no port, and keeps both on the module network alone', () => {
    for (const spec of [prometheusSpec(settings, core, 't'), nodeExporterSpec()]) {
      expect(spec.ports ?? []).toEqual([])
      expect(spec.network).toBe(NETWORK)
      expect(spec.extraNetworks ?? []).toEqual([])
      expect(spec.kind).toBe('module')
      expect(spec.mounts?.some((m) => m.source.includes('docker.sock'))).toBe(false)
    }
  })

  it('gives node-exporter read-only views of the computer only', () => {
    const mounts = nodeExporterSpec().mounts!
    expect(mounts.every((m) => m.type === 'bind' && m.readOnly)).toBe(true)
    expect(mounts.map((m) => m.source)).toEqual(['/proc', '/sys', '/'])
  })

  it('scrapes node-exporter and core, with the token for core', () => {
    const config = prometheusConfig(settings, core, 'secret-token')
    expect(config).toContain('hangar-instruments-node:9100')
    expect(config).toContain('hangar-core:3000')
    expect(config).toContain('/api/m/instruments/scrape')
    expect(config).toContain('credentials: secret-token')
  })

  it('keeps readings as long as the settings say, and redeploys when they change', () => {
    const a = prometheusSpec(settings, core, 't')
    const b = prometheusSpec({ ...settings, retention: '30d' }, core, 't')
    expect(a.command![0]).toContain('--storage.tsdb.retention.time=15d')
    expect(b.command![0]).toContain('--storage.tsdb.retention.time=30d')
    expect(a.fingerprint).not.toBe(b.fingerprint)
    expect(prometheusSpec(settings, core, 't').fingerprint).toBe(a.fingerprint)
  })

  it('passes the configuration in the environment, not on the command line', () => {
    const spec = prometheusSpec(settings, core, 'secret-token')
    expect(spec.command!.join(' ')).not.toContain('secret-token')
    expect(spec.env.HANGAR_PROMETHEUS_CONFIG).toContain('secret-token')
  })
})

describe('exporter', () => {
  it('writes the text format Prometheus reads, escaping labels', () => {
    const text = renderExposition([
      { projectId: 'p1', app: 'blog', cpuPercent: 12.3456, memoryBytes: 1048576.4 },
      { projectId: 'p2', app: 'we"ird', cpuPercent: 0, memoryBytes: 0 },
    ])
    expect(text).toContain('# TYPE hangar_app_cpu_percent gauge')
    expect(text).toContain('hangar_app_cpu_percent{project_id="p1",app="blog"} 12.346')
    expect(text).toContain('hangar_app_memory_bytes{project_id="p1",app="blog"} 1048576')
    expect(text).toContain('app="we\\"ird"')
    expect(text.endsWith('\n')).toBe(true)
  })

  it('accepts only its own token', () => {
    const token = scrapeToken(Buffer.alloc(32, 1))
    expect(token).toBe(scrapeToken(Buffer.alloc(32, 1)))
    expect(token).not.toBe(scrapeToken(Buffer.alloc(32, 2)))
    expect(isScrapeToken(`Bearer ${token}`, token)).toBe(true)
    expect(isScrapeToken(`Bearer ${token.slice(1)}x`, token)).toBe(false)
    expect(isScrapeToken(undefined, token)).toBe(false)
    expect(isScrapeToken('Bearer ', token)).toBe(false)
  })
})

describe('readings', () => {
  it('fills the steps Prometheus left out with gaps', () => {
    expect(
      fillSteps(
        [
          [60, 1],
          [180, 3],
        ],
        60,
        180,
        60,
      ),
    ).toEqual([
      [60, 1],
      [120, null],
      [180, 3],
    ])
  })

  it('always looks back over at least a minute', () => {
    expect(READINGS.hostCpu(30)).toContain('[60s]')
    expect(READINGS.appCpu(3600)).toContain('[7200s]')
  })
})

describe('overview', () => {
  const now = Date.UTC(2026, 11, 12, 12, 0, 0)
  const fake = (answers: Record<string, RangeSeries[]>, ready = true): MetricsSource => ({
    ready: async () => ready,
    range: async (query, from, _to, step) =>
      (answers[query] ?? []).map((s) => ({
        ...s,
        points: s.points.length ? s.points : [[from + step, 1]],
      })),
  })
  const apps: Record<string, RangeSeries[]> = {
    [READINGS.appCpu(30)]: [
      { labels: { project_id: 'p1', app: 'blog' }, points: [] },
      { labels: { project_id: 'p2', app: 'shop' }, points: [] },
    ],
    [READINGS.appMemory(30)]: [{ labels: { project_id: 'p1', app: 'blog' }, points: [] }],
    [READINGS.hostCpu(30)]: [{ labels: {}, points: [] }],
  }
  const projects = [
    { id: 'p1', name: 'blog' },
    { id: 'p2', name: 'shop' },
    { id: 'p3', name: 'idle' },
  ]

  it('gives an admin the computer and every app that ran', async () => {
    const view = await buildOverview(fake(apps), '1h', { admin: true, projects }, now)
    expect(view.ready).toBe(true)
    expect(view.host!.cpu).toHaveLength(121)
    expect(view.host!.temperature).toEqual([])
    expect(view.apps.map((a) => a.name)).toEqual(['blog', 'shop'])
  })

  it('gives a member their own apps and nothing of the computer', async () => {
    const view = await buildOverview(
      fake(apps),
      '1h',
      { admin: false, projects: [projects[1]!] },
      now,
    )
    expect(view.host).toBeNull()
    expect(view.apps.map((a) => a.projectId)).toEqual(['p2'])
  })

  it('says so while Prometheus is starting', async () => {
    const view = await buildOverview(fake({}, false), '24h', { admin: true, projects }, now)
    expect(view).toMatchObject({ ready: false, host: null, apps: [] })
    expect(view.problem).toMatch(/starting/)
  })

  it('reports a query that failed instead of throwing', async () => {
    const broken: MetricsSource = {
      ready: async () => true,
      range: async () => {
        throw new Error('bad_data')
      },
    }
    const view = await buildOverview(broken, '7d', { admin: true, projects }, now)
    expect(view.ready).toBe(false)
    expect(view.problem).toContain('bad_data')
  })
})

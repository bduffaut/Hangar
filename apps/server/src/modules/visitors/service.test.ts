import { SETTING_DEFAULTS, type Settings, type VisitorsState } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import type { Project } from '../projects/repo.ts'
import { fillSeries, notTrackedReason } from './service.ts'

const UMAMI = '11111111-1111-4111-8111-111111111111'
const settings: Settings = { ...SETTING_DEFAULTS, visitorsApp: UMAMI, visitorsOn: true }
const ready: { problem: VisitorsState | null; pluginReady: boolean } = {
  problem: null,
  pluginReady: true,
}
const site = {
  id: '22222222-2222-4222-8222-222222222222',
  web: true,
  hostnames: ['blog.example.com'],
  trackVisitors: true,
  visitorsSiteId: '33333333-3333-4333-8333-333333333333',
} as Project

describe('which apps are counted (D59)', () => {
  it('counts a public web app once Umami and the proxy are ready', () => {
    expect(notTrackedReason(settings, site, ready)).toBeNull()
  })

  it('says why, in order of what to fix first', () => {
    const reason = (s: Settings, p: Partial<Project>, r = ready) =>
      notTrackedReason(s, { ...site, ...p } as Project, r)
    expect(reason(settings, { id: UMAMI })).toMatch(/Umami itself/)
    expect(reason(settings, { web: false })).toMatch(/not a web page/)
    expect(reason(settings, { hostnames: [] })).toMatch(/no public address/)
    expect(reason({ ...settings, visitorsApp: null }, {})).toMatch(/not installed/)
    expect(reason({ ...settings, visitorsOn: false }, {})).toMatch(/turned visitor tracking off/)
    expect(reason(settings, { trackVisitors: false })).toMatch(/Turned off for this app/)
    expect(reason(settings, {}, { problem: 'unreachable', pluginReady: true })).toMatch(
      /not counting/,
    )
    expect(reason(settings, { visitorsSiteId: null })).toMatch(/adding it/)
    expect(reason(settings, {}, { problem: null, pluginReady: false })).toMatch(/proxy/)
  })
})

describe('fillSeries', () => {
  const endAt = Date.parse('2026-12-08T14:35:00Z')

  it('has every hour of the last day, oldest first, with Umami counts where it had any', () => {
    const series = fillSeries(
      '24h',
      endAt,
      [
        { x: '2026-12-08 14:00:00', y: 7 },
        { x: '2026-12-08T09:00:00Z', y: 3 },
      ],
      [{ x: '2026-12-08 14:00:00', y: 4 }],
    )
    expect(series).toHaveLength(24)
    expect(series.at(-1)).toEqual({ at: '2026-12-08T14:00:00.000Z', views: 7, visitors: 4 })
    expect(series[0]!.at).toBe('2026-12-07T15:00:00.000Z')
    expect(series.find((b) => b.at.startsWith('2026-12-08T09'))).toMatchObject({ views: 3 })
    expect(series.filter((b) => b.views === 0)).toHaveLength(22)
  })

  it('has a bucket per day for longer ranges', () => {
    const series = fillSeries('7d', endAt, [{ x: '2026-12-05', y: 12 }], [])
    expect(series).toHaveLength(7)
    expect(series.at(-1)!.at).toBe('2026-12-08T00:00:00.000Z')
    expect(series.find((b) => b.at.startsWith('2026-12-05'))).toMatchObject({ views: 12 })
  })
})

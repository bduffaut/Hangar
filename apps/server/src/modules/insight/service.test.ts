import { describe, expect, it } from 'vitest'
import type { DeployRow } from './repo.ts'
import {
  containerView,
  median,
  summarizeAddresses,
  summarizeDeploys,
  summarizeUptime,
} from './service.ts'

const NOW = Date.parse('2026-12-09T12:00:00Z')
const MIN = 60_000

const deploy = (status: string, at: number, build: number | null, start: number | null) => {
  const startedAt = at + 2000
  const deployingAt = build === null ? null : startedAt + build * 1000
  return {
    status,
    createdAt: at,
    startedAt,
    deployingAt,
    finishedAt: start === null || deployingAt === null ? null : deployingAt + start * 1000,
  } satisfies DeployRow
}

describe('median', () => {
  it('is the middle value, or the mean of the two middle ones', () => {
    expect(median([])).toBeNull()
    expect(median([5])).toBe(5)
    expect(median([9, 1, 5])).toBe(5)
    expect(median([1, 2, 3, 10])).toBe(2.5)
  })
})

describe('summarizeDeploys', () => {
  it('counts finished deployments per UTC day, oldest first, and leaves cancelled ones out', () => {
    const rows = [
      deploy('ready', NOW - 60 * MIN, 40, 6),
      deploy('failed', NOW - 90 * MIN, null, null),
      deploy('cancelled', NOW - 100 * MIN, null, null),
      deploy('ready', NOW - 3 * 24 * 60 * MIN, 50, 10),
      // Outside the window.
      deploy('ready', NOW - 40 * 24 * 60 * MIN, 50, 10),
    ]
    const summary = summarizeDeploys(rows, [], NOW, 30)
    expect(summary.days).toHaveLength(30)
    expect(summary.days.at(-1)).toEqual({ date: '2026-12-09', ready: 1, failed: 1 })
    expect(summary.days.at(-4)).toEqual({ date: '2026-12-06', ready: 1, failed: 0 })
    expect(summary.days[0]!.date).toBe('2026-11-10')
    expect(summary).toMatchObject({ total: 3, ready: 2, failed: 1 })
  })

  it('takes medians of build, start, and whole times from successful deployments', () => {
    const ready = [
      deploy('ready', NOW - 10 * MIN, 30, 5),
      deploy('ready', NOW - 20 * MIN, 60, 7),
      deploy('ready', NOW - 30 * MIN, 90, 9),
      // A rollback has no build, and old rows have no deploying time: neither skews the median.
      { ...deploy('ready', NOW - 40 * MIN, 0, 4), deployingAt: null },
    ]
    const summary = summarizeDeploys([], ready, NOW)
    expect(summary.medianBuildSeconds).toBe(60)
    expect(summary.medianStartSeconds).toBe(7)
    // Whole times: 35, 67, 99, and the rollback's 4.
    expect(summary.medianTotalSeconds).toBe(51)
  })

  it('has no medians without data', () => {
    const summary = summarizeDeploys([], [], NOW)
    expect(summary.medianBuildSeconds).toBeNull()
    expect(summary.total).toBe(0)
  })
})

describe('summarizeAddresses', () => {
  const at = (minutes: number) => NOW - minutes * MIN
  it('summarizes each address in order, with buckets of the checks', () => {
    const rows = [
      { hostname: 'a.example.com', at: at(9), live: true, responseMs: 100 },
      { hostname: 'a.example.com', at: at(8), live: true, responseMs: 300 },
      { hostname: 'a.example.com', at: at(2), live: false, responseMs: null },
      { hostname: 'b.example.com', at: at(1), live: true, responseMs: 50 },
    ]
    const [a, b, c] = summarizeAddresses(
      ['a.example.com', 'b.example.com', 'c.example.com'],
      rows,
      300,
    )
    expect(a).toMatchObject({ hostname: 'a.example.com', checks: 3, live: 2, medianMs: 200 })
    expect(a!.series).toEqual([
      { at: new Date(Math.floor(at(9) / 300_000) * 300_000).toISOString(), live: true, ms: 200 },
      { at: new Date(Math.floor(at(2) / 300_000) * 300_000).toISOString(), live: false, ms: null },
    ])
    expect(b).toMatchObject({ checks: 1, live: 1, medianMs: 50 })
    expect(c).toEqual({
      hostname: 'c.example.com',
      checks: 0,
      live: 0,
      medianMs: null,
      series: [],
    })
  })
})

describe('containerView', () => {
  it('reports what Docker says, and no health without a health check', () => {
    expect(containerView(null)).toBeNull()
    const base = {
      running: true,
      restarting: false,
      restartCount: 2,
      exitCode: 0,
      startedAt: new Date(NOW),
      oomKilled: false,
      health: 'none' as const,
      failingStreak: 0,
      fingerprint: null,
    }
    expect(containerView(base)).toEqual({
      state: 'running',
      startedAt: new Date(NOW).toISOString(),
      restartCount: 2,
      oomKilled: false,
      health: null,
      failingStreak: null,
    })
    expect(
      containerView({
        ...base,
        running: false,
        restarting: true,
        health: 'unhealthy',
        failingStreak: 3,
      }),
    ).toMatchObject({ state: 'restarting', health: 'unhealthy', failingStreak: 3 })
  })
})

describe('summarizeUptime', () => {
  const now = Date.parse('2026-12-11T12:00:00Z')
  const row = (day: string, part: Partial<{ e: number; u: number; c: number; l: number }>) => ({
    day,
    minutesExpected: part.e ?? 0,
    minutesUp: part.u ?? 0,
    checks: part.c ?? 0,
    live: part.l ?? 0,
  })

  it('counts checks first, minutes without them, and nothing on a day with neither', () => {
    const { days, percent } = summarizeUptime(
      [
        row('2026-12-09', { e: 1440, u: 720 }),
        row('2026-12-10', { e: 1440, u: 1440, c: 100, l: 99 }),
        row('2026-12-11', { e: 0 }),
      ],
      now,
      3,
    )
    expect(days).toEqual([
      { date: '2026-12-09', percent: 50 },
      { date: '2026-12-10', percent: 99 },
      { date: '2026-12-11', percent: null },
    ])
    expect(percent).toBe(74.5)
  })

  it('has no total before anything was counted', () => {
    const { days, percent } = summarizeUptime([], now, 90)
    expect(days).toHaveLength(90)
    expect(days.at(-1)!.date).toBe('2026-12-11')
    expect(percent).toBeNull()
  })
})

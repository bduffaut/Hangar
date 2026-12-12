import type { InstrumentPoint } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { anomalyFindings, median, trend, unusualness } from './anomaly.ts'

/** A day of 5-minute readings: `usual` with a little wobble, then `latest` for the last three. */
function day(usual: number, latest: number[], wobble = 0.05): InstrumentPoint[] {
  const points: InstrumentPoint[] = []
  for (let i = 0; i < 285; i++) points.push([i * 300, usual * (1 + wobble * Math.sin(i))])
  latest.forEach((v, i) => points.push([(285 + i) * 300, v]))
  return points
}

describe('anomaly detection', () => {
  it('measures the median and how unusual the latest readings are', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(unusualness(day(10, [10, 10, 10]), 1)!.z).toBeLessThan(1)
    expect(unusualness(day(10, [90, 90, 90]), 1)!.z).toBeGreaterThan(6)
    expect(unusualness(day(10, [90]).slice(0, 20), 1)).toBeNull()
  })

  it('needs all of the last 15 minutes, not one spike', () => {
    expect(
      anomalyFindings({
        hostCpu: { projectId: null, name: 'host', points: day(10, [95, 10, 95]) },
        hostMemory: null,
        appCpu: [],
        appMemory: [],
      }),
    ).toEqual([])
  })

  it('flags CPU far above usual and high in plain terms', () => {
    const found = anomalyFindings({
      hostCpu: { projectId: null, name: 'host', points: day(10, [92, 95, 93]) },
      hostMemory: null,
      appCpu: [
        { projectId: 'p1', name: 'Wiki', points: day(2, [180, 190, 185]) },
        // Far above its usual, but a quiet app at 8% of a core is nothing to worry about.
        { projectId: 'p2', name: 'Blog', points: day(0.5, [8, 8, 8]) },
      ],
      appMemory: [],
    })
    expect(found.map((f) => [f.check, f.subject])).toEqual([
      ['cpu-unusual', 'host'],
      ['cpu-unusual', 'p1'],
    ])
    expect(found[1]!.detail).toContain('180% of one core')
  })

  it('flags memory that jumped, and memory that keeps climbing', () => {
    const mb = 1024 ** 2
    const climbing: InstrumentPoint[] = []
    for (let i = 0; i < 288; i++)
      climbing.push([i * 300, i < 216 ? 300 * mb : 300 * mb + (i - 216) * 6 * mb])
    const found = anomalyFindings({
      hostCpu: null,
      hostMemory: { projectId: null, name: 'host', points: day(40, [91, 92, 93]) },
      appCpu: [],
      appMemory: [
        { projectId: 'p1', name: 'Wiki', points: day(200 * mb, [900 * mb, 910 * mb, 905 * mb]) },
        { projectId: 'p3', name: 'Leaky', points: climbing },
      ],
    })
    expect(found.map((f) => [f.check, f.subject])).toEqual([
      ['memory-unusual', 'host'],
      ['memory-unusual', 'p1'],
      ['memory-climbing', 'p3'],
    ])
    expect(found[2]!.detail).toMatch(/from 30\d MB to 7\d\d MB/)
  })

  it('fits a line', () => {
    const t = trend(Array.from({ length: 20 }, (_, i): InstrumentPoint => [i, 2 * i + 1]))!
    expect(t.slope).toBeCloseTo(2)
    expect(t.r2).toBeCloseTo(1)
  })
})

import { describe, expect, it } from 'vitest'
import { binaryScale, fillBuckets, tickWords } from './series.ts'

const MB = 1024 ** 2

describe('a chart axis', () => {
  it('steps bytes in powers of two, with room for the highest reading', () => {
    expect(binaryScale(63 * MB)).toEqual({ step: 32 * MB, max: 64 * MB })
    expect(binaryScale(288 * MB)).toEqual({ step: 128 * MB, max: 384 * MB })
  })
  it('has an axis before there are readings', () => {
    expect(binaryScale(0).max).toBeGreaterThan(0)
  })
  it('leaves out decimals that say nothing', () => {
    expect(tickWords('50.0%')).toBe('50%')
    expect(tickWords('32.0 MB')).toBe('32 MB')
    expect(tickWords('1.5 GB')).toBe('1.5 GB')
    expect(tickWords('1.05 s')).toBe('1.05 s')
  })
})

describe('fillBuckets', () => {
  it('has one entry per bucket, oldest first, with gaps where nothing was measured', () => {
    const step = 300_000
    const to = Date.parse('2026-12-09T12:07:00Z')
    const filled = fillBuckets(
      [
        { at: '2026-12-09T11:55:00Z', value: 1 },
        { at: '2026-12-09T12:05:00Z', value: 3 },
      ],
      { to, count: 4, stepMs: step },
    )
    expect(filled.map((b) => new Date(b.at).toISOString().slice(11, 16))).toEqual([
      '11:50',
      '11:55',
      '12:00',
      '12:05',
    ])
    expect(filled.map((b) => b.value)).toEqual([null, 1, null, 3])
  })
})

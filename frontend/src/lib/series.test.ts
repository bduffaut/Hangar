import { describe, expect, it } from 'vitest'
import { fillBuckets } from './series.ts'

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

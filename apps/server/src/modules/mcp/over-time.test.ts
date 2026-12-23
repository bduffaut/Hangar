import type { InstrumentPoint } from '@hangar/shared'
import { expect, it } from 'vitest'
import { overTime, peakOf } from './over-time.ts'

const START = Date.parse('2026-12-22T00:00:00Z') / 1000
const points = (values: (number | null)[]): InstrumentPoint[] =>
  values.map((v, i) => [START + i * 600, v])

it('says when the peak was', () => {
  expect(peakOf(points([1, 9, null, 3]))).toBe('2026-12-22T00:10Z')
  expect(peakOf(points([null]))).toBeNull()
})

it('keeps a short peak in a table of at most 48 rows', () => {
  const values = Array.from({ length: 144 }, (_, i) => (i === 100 ? 92.04 : 50))
  const rows = overTime([
    { name: 'server °C', points: points(values) },
    { name: 'blog memory MB', points: points([1024 * 1024]), scale: 1024 * 1024 },
  ]).split('\n')
  expect(rows).toHaveLength(49)
  expect(rows[0]).toBe('from,server °C,blog memory MB')
  expect(rows[1]).toBe('2026-12-22T00:00Z,50,1')
  expect(rows[2]).toBe('2026-12-22T00:30Z,50,')
  expect(rows.filter((r) => r.includes('92'))).toEqual(['2026-12-22T16:30Z,92,'])
})

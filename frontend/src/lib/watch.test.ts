import { describe, expect, it } from 'vitest'
import { blipAt, change, countryName } from './watch.ts'

describe('the watch in words', () => {
  it('compares with the time before', () => {
    expect(change(10, 0)).toBeNull()
    expect(change(15, 10)).toBe('50% more than before')
    expect(change(5, 10)).toBe('50% less than before')
    expect(change(10, 10)).toBe('Same as before')
  })
  it('names countries, Tor and nothing at all', () => {
    expect(countryName('T1')).toBe('Tor (hidden)')
    expect(countryName(null)).toBe('Unknown')
    expect(countryName('?')).toBe('?')
  })
  it('keeps blips on the scope, worse ones nearer', () => {
    const far = (score: number) => {
      const { x, y } = blipAt('203.0.113.7', score)
      return Math.hypot(x - 100, y - 100)
    }
    expect(far(0)).toBeLessThan(96)
    expect(far(100)).toBeLessThan(far(20))
    expect(blipAt('a', 5)).toEqual(blipAt('a', 5))
  })
})

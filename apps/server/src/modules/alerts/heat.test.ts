import { beforeEach, describe, expect, it } from 'vitest'
import { sustainedHeat } from './service.ts'

const minute = (n: number) => n * 60_000

describe('sustained heat', () => {
  beforeEach(() => {
    sustainedHeat(null, 0)
  })

  it('speaks up only after ten hot minutes in a row', () => {
    for (let n = 0; n < 10; n++) expect(sustainedHeat(92, minute(n))).toBe(false)
    expect(sustainedHeat(90, minute(10))).toBe(true)
  })

  it('starts again after one cooler reading', () => {
    sustainedHeat(95, minute(0))
    sustainedHeat(89.9, minute(9))
    expect(sustainedHeat(95, minute(10))).toBe(false)
    expect(sustainedHeat(95, minute(20))).toBe(true)
  })

  it('starts again after a missed reading', () => {
    sustainedHeat(95, minute(0))
    sustainedHeat(null, minute(5))
    expect(sustainedHeat(95, minute(10))).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { slideTime } from './expand.ts'

describe('how long a box takes to change size', () => {
  it('gives taller things longer, up to a limit', () => {
    expect(slideTime(0, 100)).toBe(235)
    expect(slideTime(0, 5000)).toBe(360)
  })
  it('closes a quarter quicker than it opens', () => {
    expect(slideTime(100, 0)).toBe(176)
  })
})

import { describe, expect, it } from 'vitest'
import { closesOnRelease, rubberBand, speedometer, springAt } from './sheet.ts'

describe('a bottom sheet', () => {
  it('closes on a quick flick down, however short', () => {
    expect(closesOnRelease(20, 0.8, 500)).toBe(true)
  })
  it('closes when it was dragged more than half way', () => {
    expect(closesOnRelease(300, 0, 500)).toBe(true)
    expect(closesOnRelease(120, 0, 500)).toBe(false)
  })
  it('stays open when the finger turned back up', () => {
    expect(closesOnRelease(400, -0.3, 500)).toBe(false)
  })
  it('resists past its top, less the further it is pulled', () => {
    const near = rubberBand(-40, 500)
    const far = rubberBand(-400, 500)
    expect(near).toBeGreaterThan(-40)
    expect(near).toBeLessThan(0)
    expect(far / -400).toBeLessThan(near / -40)
  })
  it('measures only the last moment of a drag', () => {
    const speed = speedometer()
    speed.add(0, 0)
    speed.add(300, 100)
    speed.add(300, 170)
    // It stopped before letting go, so the fast start does not count.
    expect(speed.get(175)).toBe(0)
  })
  it('starts where the finger left it and comes to rest', () => {
    const at = springAt(200, 0, 0.5, 380)
    expect(at(0)).toBe(200)
    expect(Math.abs(at(900))).toBeLessThan(0.5)
  })
})

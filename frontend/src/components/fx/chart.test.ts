import { describe, expect, it } from 'vitest'
import {
  contours,
  placeWaypoints,
  stationFor,
  terrainField,
  TILE_H,
  TILE_W,
  wrapDelta,
} from './chart.ts'

describe('living chart', () => {
  it('repeats the terrain seamlessly at the tile edges', () => {
    const field = terrainField()
    for (const [x, y] of [
      [0, 0],
      [37, 911],
      [1500, 12],
    ] as const) {
      expect(field(x + TILE_W, y)).toBeCloseTo(field(x, y), 6)
      expect(field(x, y + TILE_H)).toBeCloseTo(field(x, y), 6)
    }
  })

  it('draws some contour lines', () => {
    const lines = contours(terrainField())
    expect(lines.normal.length).toBeGreaterThan(100)
    expect(lines.index.length).toBeGreaterThan(20)
  })

  it('pans the short way round', () => {
    expect(wrapDelta({ x: 10, y: 10 }, { x: TILE_W - 10, y: 10 })).toEqual({ x: -20, y: 0 })
  })

  it('gives each page and app a stable place', () => {
    expect(stationFor('apps')).toEqual(stationFor('apps'))
    const [a, b] = placeWaypoints([
      { name: 'blog', active: false },
      { name: 'photos', active: true },
    ])
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThan(100)
    expect(b!.active && b!.label).toBe(true)
  })
})

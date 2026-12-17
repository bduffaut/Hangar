// The living chart behind the app: graticule, terrain contours, and the courses of the person's
// apps drawn as departures from the hangar, with slow blips flying them. Canvas 2D, no library.
//
// The world is one periodic tile (TILE_W × TILE_H) that repeats in both directions, so the camera
// can pan anywhere. Everything static is drawn once: the terrain into an offscreen canvas, the
// graticule into a small repeating pattern. Each frame only blits those and draws the courses.

export const TILE_W = 1920
export const TILE_H = 1440

/** Where the hangar itself sits in the tile. Courses to every app start here. */
export const HOME = { x: TILE_W * 0.5, y: TILE_H * 0.5 } as const

export interface Waypoint {
  name: string
  x: number
  y: number
  /** Labelled on the chart: the person's own apps. */
  label: boolean
  /** A deploy is under way: its course is drawn in magenta. */
  active: boolean
}

export interface ChartColors {
  canvas: string
  ink: string
  label: string
  accent: string
  grid: number
  gridMajor: number
  terrain: number
  terrainIndex: number
  course: number
}

export interface Point {
  x: number
  y: number
}

/** FNV-1a: a stable 32-bit hash, so a name always lands in the same place. */
export function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Mulberry32: a small seeded generator for the terrain lattice. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const mod = (n: number, m: number) => ((n % m) + m) % m
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

/**
 * Value noise that repeats every TILE_W × TILE_H, in four octaves. Each octave's lattice divides
 * the tile evenly, which is what makes the terrain seamless where tiles meet.
 */
export function terrainField(seed = 7): (x: number, y: number) => number {
  const octaves = [480, 240, 120, 60].map((cell, i) => {
    const cols = TILE_W / cell
    const rows = TILE_H / cell
    const next = random(seed + i * 101)
    const values = Float32Array.from({ length: cols * rows }, next)
    return { cell, cols, rows, values, amplitude: 0.5 ** i }
  })
  const total = octaves.reduce((sum, o) => sum + o.amplitude, 0)
  return (x, y) => {
    let sum = 0
    for (const o of octaves) {
      const gx = x / o.cell
      const gy = y / o.cell
      const x0 = Math.floor(gx)
      const y0 = Math.floor(gy)
      const tx = fade(gx - x0)
      const ty = fade(gy - y0)
      const at = (cx: number, cy: number) => o.values[mod(cy, o.rows) * o.cols + mod(cx, o.cols)]!
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx
      const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx
      sum += (top + (bottom - top) * ty) * o.amplitude
    }
    return sum / total
  }
}

/**
 * Contour lines of the field by marching squares, as flat [x1, y1, x2, y2, …] segment lists: one
 * for ordinary contours and one for every fourth (index) contour, drawn a little stronger.
 */
export function contours(
  field: (x: number, y: number) => number,
  step = 12,
  levels = [0.3, 0.34, 0.38, 0.42, 0.46, 0.5, 0.54, 0.58, 0.62, 0.66, 0.7],
): { normal: number[]; index: number[] } {
  const cols = TILE_W / step
  const rows = TILE_H / step
  const values = new Float32Array((cols + 1) * (rows + 1))
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) values[j * (cols + 1) + i] = field(i * step, j * step)
  }
  const normal: number[] = []
  const index: number[] = []
  levels.forEach((level, n) => {
    const out = n % 4 === 1 ? index : normal
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = values[j * (cols + 1) + i]!
        const b = values[j * (cols + 1) + i + 1]!
        const c = values[(j + 1) * (cols + 1) + i + 1]!
        const d = values[(j + 1) * (cols + 1) + i]!
        const code =
          (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0)
        if (code === 0 || code === 15) continue
        const x = i * step
        const y = j * step
        const lerp = (p: number, q: number) => (level - p) / (q - p)
        const top = [x + step * lerp(a, b), y]
        const right = [x + step, y + step * lerp(b, c)]
        const bottom = [x + step * lerp(d, c), y + step]
        const left = [x, y + step * lerp(a, d)]
        const edges: number[][][] = {
          1: [[left, bottom]],
          2: [[bottom, right]],
          3: [[left, right]],
          4: [[top, right]],
          5: [
            [left, top],
            [bottom, right],
          ],
          6: [[top, bottom]],
          7: [[left, top]],
          8: [[left, top]],
          9: [[top, bottom]],
          10: [
            [top, right],
            [left, bottom],
          ],
          11: [[top, right]],
          12: [[left, right]],
          13: [[bottom, right]],
          14: [[left, bottom]],
        }[code]!
        for (const [p, q] of edges) out.push(p![0]!, p![1]!, q![0]!, q![1]!)
      }
    }
  })
  return { normal, index }
}

/**
 * Places each app on the chart, stable by name: on a ring around the hangar, nudged apart from
 * the ones already placed. Without apps, a few unnamed waypoints keep the chart alive.
 */
export function placeWaypoints(apps: { name: string; active: boolean }[]): Waypoint[] {
  const named = apps.length > 0
  const list = named
    ? apps.slice(0, 14)
    : ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO'].map((name) => ({ name, active: false }))
  const placed: Waypoint[] = []
  for (const app of list) {
    const h = hash(app.name)
    let angle = ((h % 3600) / 3600) * Math.PI * 2
    const radius = 260 + ((h >>> 12) % 360)
    let point = { x: 0, y: 0 }
    for (let attempt = 0; attempt < 12; attempt++) {
      point = { x: HOME.x + Math.cos(angle) * radius, y: HOME.y + Math.sin(angle) * radius * 0.8 }
      if (placed.every((p) => Math.hypot(p.x - point.x, p.y - point.y) > 150)) break
      angle += 0.55
    }
    placed.push({ name: app.name, ...point, label: named, active: app.active })
  }
  return placed
}

/** A gentle arc from the hangar to a waypoint: a quadratic curve bowed to one side. */
export function course(to: Point): { from: Point; control: Point; to: Point; length: number } {
  const from = HOME
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  const bow = 0.18
  return {
    from,
    control: { x: from.x + dx / 2 - dy * bow, y: from.y + dy / 2 + dx * bow },
    to,
    length,
  }
}

export function onCurve(c: ReturnType<typeof course>, t: number): Point {
  const u = 1 - t
  return {
    x: u * u * c.from.x + 2 * u * t * c.control.x + t * t * c.to.x,
    y: u * u * c.from.y + 2 * u * t * c.control.y + t * t * c.to.y,
  }
}

/** The camera position for a page: stable per page, anywhere on the tile. */
export function stationFor(key: string): Point {
  const h = hash(key)
  return { x: ((h % 997) / 997) * TILE_W, y: (((h >>> 10) % 991) / 991) * TILE_H }
}

/** The shortest way from one camera position to another on the repeating tile. */
export function wrapDelta(from: Point, to: Point): Point {
  const dx = mod(to.x - from.x + TILE_W / 2, TILE_W) - TILE_W / 2
  const dy = mod(to.y - from.y + TILE_H / 2, TILE_H) - TILE_H / 2
  return { x: dx, y: dy }
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** Offsets that put copies of a tile-space box on screen, given the camera's top left. */
function copies(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  cam: Point,
  w: number,
  h: number,
) {
  const out: Point[] = []
  const startX = Math.floor((cam.x - maxX) / TILE_W) + 1
  const startY = Math.floor((cam.y - maxY) / TILE_H) + 1
  for (let ky = startY; minY + ky * TILE_H < cam.y + h; ky++) {
    for (let kx = startX; minX + kx * TILE_W < cam.x + w; kx++) {
      out.push({ x: kx * TILE_W - cam.x, y: ky * TILE_H - cam.y })
    }
  }
  return out
}

/** How far the terrain moves compared with the graticule: a little depth while panning. */
const PARALLAX = 0.6
const FONT = '500 11px "IBM Plex Sans Variable", system-ui, sans-serif'

/** Owns one canvas. Call `draw(time)`; everything else is cached until colors or size change. */
export class ChartRenderer {
  private ctx: CanvasRenderingContext2D
  private width = 0
  private height = 0
  private dpr = 1
  private terrain: HTMLCanvasElement | null = null
  private grid: CanvasPattern | null = null
  private colors: ChartColors | null = null
  private waypoints: Waypoint[] = []
  private courses: { wp: Waypoint; c: ReturnType<typeof course>; phase: number }[] = []
  private segments: { normal: number[]; index: number[] } | null = null

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
  }

  resize(width: number, height: number, devicePixelRatio: number) {
    this.dpr = Math.min(devicePixelRatio || 1, 1.5)
    this.width = width
    this.height = height
    this.canvas.width = Math.round(width * this.dpr)
    this.canvas.height = Math.round(height * this.dpr)
    const terrainScale = Math.max(width, height) < 900 ? 0.75 : 1
    if (!this.terrain || this.terrain.width !== Math.round(TILE_W * terrainScale)) {
      this.terrain = null
    }
    if (this.colors) this.bake()
  }

  setColors(colors: ChartColors) {
    this.colors = colors
    this.bake()
  }

  /**
   * Which waypoints are named: all of them on the home page, only the app's own on its page, none
   * elsewhere, where faint names would sit under the page's own text.
   */
  private labels: 'all' | 'none' | string = 'all'
  setLabels(labels: 'all' | 'none' | string) {
    this.labels = labels
  }

  setWaypoints(waypoints: Waypoint[]) {
    this.waypoints = waypoints
    this.courses = waypoints.map((wp) => ({
      wp,
      c: course(wp),
      phase: (hash(wp.name) % 1000) / 1000,
    }))
  }

  /** Draws the static layers once: terrain into an offscreen canvas, the graticule as a pattern. */
  private bake() {
    const colors = this.colors!
    this.segments ??= contours(terrainField())
    const scale = Math.max(this.width, this.height) < 900 ? 0.75 : 1
    const terrain = this.terrain ?? document.createElement('canvas')
    terrain.width = Math.round(TILE_W * scale)
    terrain.height = Math.round(TILE_H * scale)
    const t = terrain.getContext('2d')!
    t.setTransform(scale, 0, 0, scale, 0, 0)
    t.clearRect(0, 0, TILE_W, TILE_H)
    t.lineCap = 'round'
    for (const [list, alpha, width] of [
      [this.segments.normal, colors.terrain, 1],
      [this.segments.index, colors.terrainIndex, 1.25],
    ] as const) {
      t.beginPath()
      for (let i = 0; i < list.length; i += 4) {
        t.moveTo(list[i]!, list[i + 1]!)
        t.lineTo(list[i + 2]!, list[i + 3]!)
      }
      t.strokeStyle = rgba(colors.ink, alpha)
      t.lineWidth = width
      t.stroke()
    }
    this.terrain = terrain

    // The graticule: a major line every 160 px with minute ticks every 16 px along it.
    const cell = 160
    const tile = document.createElement('canvas')
    tile.width = Math.round(cell * this.dpr)
    tile.height = Math.round(cell * this.dpr)
    const g = tile.getContext('2d')!
    g.scale(this.dpr, this.dpr)
    g.strokeStyle = rgba(colors.ink, colors.gridMajor)
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(0.5, 0)
    g.lineTo(0.5, cell)
    g.moveTo(0, 0.5)
    g.lineTo(cell, 0.5)
    g.stroke()
    g.strokeStyle = rgba(colors.ink, colors.grid)
    g.beginPath()
    for (let i = 16; i < cell; i += 16) {
      const long = i === cell / 2 ? 7 : 3.5
      g.moveTo(0.5, i + 0.5)
      g.lineTo(0.5 + long, i + 0.5)
      g.moveTo(i + 0.5, 0.5)
      g.lineTo(i + 0.5, 0.5 + long)
    }
    g.moveTo(cell / 2 + 0.5, 0)
    g.lineTo(cell / 2 + 0.5, cell)
    g.moveTo(0, cell / 2 + 0.5)
    g.lineTo(cell, cell / 2 + 0.5)
    g.stroke()
    this.grid = this.ctx.createPattern(tile, 'repeat')
    // The pattern is drawn under the canvas's own pixel-ratio scale: undo it for the tile.
    this.grid?.setTransform(new DOMMatrix().scale(1 / this.dpr))
  }

  /** One frame. `cam` is the tile point at the screen's top left; `time` is in seconds. */
  draw(cam: Point, time: number) {
    const { ctx, colors } = this
    if (!colors || !this.terrain || !this.grid) return
    const { width: w, height: h } = this
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.fillStyle = colors.canvas
    ctx.fillRect(0, 0, w, h)

    // Terrain, slower than the rest.
    const tc = { x: cam.x * PARALLAX, y: cam.y * PARALLAX }
    for (const o of copies(0, 0, TILE_W, TILE_H, tc, w, h)) {
      ctx.drawImage(this.terrain, o.x, o.y, TILE_W, TILE_H)
    }

    // Graticule.
    ctx.save()
    ctx.translate(-mod(cam.x, 160), -mod(cam.y, 160))
    ctx.fillStyle = this.grid
    ctx.fillRect(0, 0, w + 160, h + 160)
    ctx.restore()

    // Courses, waypoints, and the hangar.
    ctx.lineCap = 'round'
    ctx.font = FONT
    ctx.textBaseline = 'middle'
    for (const { wp, c, phase } of this.courses) {
      const minX = Math.min(c.from.x, c.control.x, c.to.x) - 80
      const minY = Math.min(c.from.y, c.control.y, c.to.y) - 20
      const maxX = Math.max(c.from.x, c.control.x, c.to.x) + 160
      const maxY = Math.max(c.from.y, c.control.y, c.to.y) + 20
      const color = wp.active ? colors.accent : colors.ink
      const strength = wp.active ? Math.min(1, colors.course * 2) : colors.course
      // A slow blip: about 18 px a second, a little quicker while a deploy is under way.
      const speed = wp.active ? 34 : 18
      const t = (phase + (time * speed) / c.length) % 1
      for (const o of copies(minX, minY, maxX, maxY, cam, w, h)) {
        ctx.beginPath()
        ctx.moveTo(c.from.x + o.x, c.from.y + o.y)
        ctx.quadraticCurveTo(c.control.x + o.x, c.control.y + o.y, c.to.x + o.x, c.to.y + o.y)
        ctx.strokeStyle = rgba(color, strength * 0.55)
        ctx.lineWidth = 1
        ctx.setLineDash(wp.active ? [] : [6, 5])
        ctx.stroke()
        ctx.setLineDash([])

        // The waypoint: an open triangle, the chart symbol for a reporting point.
        const x = wp.x + o.x
        const y = wp.y + o.y
        ctx.beginPath()
        ctx.moveTo(x, y - 5)
        ctx.lineTo(x + 4.5, y + 3)
        ctx.lineTo(x - 4.5, y + 3)
        ctx.closePath()
        ctx.strokeStyle = rgba(color, Math.min(1, strength * 1.6))
        ctx.lineWidth = 1.25
        ctx.stroke()
        if (wp.label && (this.labels === 'all' || this.labels === wp.name)) {
          ctx.fillStyle = rgba(colors.label, wp.active ? 0.8 : 0.45)
          ctx.fillText(wp.name, x + 9, y)
        }

        // The blip and its short trail.
        ctx.beginPath()
        for (let k = 0; k <= 6; k++) {
          const p = onCurve(c, Math.max(0, t - k * 0.012))
          if (k === 0) ctx.moveTo(p.x + o.x, p.y + o.y)
          else ctx.lineTo(p.x + o.x, p.y + o.y)
        }
        ctx.strokeStyle = rgba(color, Math.min(1, strength * 1.2))
        ctx.lineWidth = 1.5
        ctx.stroke()
        const head = onCurve(c, t)
        ctx.beginPath()
        ctx.arc(head.x + o.x, head.y + o.y, 2.2, 0, Math.PI * 2)
        ctx.fillStyle = rgba(color, Math.min(1, strength * 2.4))
        ctx.fill()
      }
    }
    // The hangar: an airport symbol, a ring with four runway ticks.
    for (const o of copies(HOME.x - 12, HOME.y - 12, HOME.x + 12, HOME.y + 12, cam, w, h)) {
      const x = HOME.x + o.x
      const y = HOME.y + o.y
      ctx.beginPath()
      ctx.arc(x, y, 6, 0, Math.PI * 2)
      for (const [dx, dy] of [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ] as const) {
        ctx.moveTo(x + dx * 6, y + dy * 6)
        ctx.lineTo(x + dx * 10, y + dy * 10)
      }
      ctx.strokeStyle = rgba(colors.ink, Math.min(1, colors.course * 1.8))
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
  }
}

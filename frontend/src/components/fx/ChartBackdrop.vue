<script setup lang="ts">
// The living chart behind every page (see chart.ts and docs/DESIGN.md). Mounted once in App.vue.
// It never takes input, is hidden from assistive technology, pans to each page's own position on
// the chart, drifts at about 30 frames a second and pans at the screen's own rate, stops while the
// tab is hidden, and holds still for people who ask for reduced motion.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { backdrop, palettes } from '../../theme/tokens.ts'
import { isDark } from '../../theme/useTheme.ts'
import {
  ChartRenderer,
  easeInOut,
  HOME,
  type Point,
  placeWaypoints,
  stationFor,
  wrapDelta,
} from './chart.ts'

const props = defineProps<{
  /** The person's apps, drawn as waypoints with courses from the hangar. */
  apps: { name: string; active: boolean }[]
  /** Identifies the page; each page has its own position on the chart. */
  station: string
  /** Center this waypoint instead: an app's name, or `@home` for the hangar itself. */
  focus?: string | null
}>()

const PAN_MS = 900
const vignette = computed(() => backdrop[isDark.value ? 'dark' : 'light'].vignette)
const canvas = ref<HTMLCanvasElement | null>(null)
let renderer: ChartRenderer | null = null
let waypoints = placeWaypoints(props.apps)
let cam: Point = { x: 0, y: 0 }
let pan: { from: Point; delta: Point; start: number } | null = null
let raf = 0
let last = 0
const started = performance.now()

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const narrow = () => window.innerWidth < 720

/** The camera (the screen's top left, in chart space) for the current page. */
function target(): Point {
  const w = window.innerWidth
  const h = window.innerHeight
  const anchor = narrow() ? { x: 0.5, y: 0.3 } : { x: 0.64, y: 0.42 }
  const point =
    props.focus === '@home'
      ? HOME
      : (waypoints.find((wp) => wp.name === props.focus) ?? stationFor(props.station))
  return { x: point.x - w * anchor.x, y: point.y - h * anchor.y }
}

/** Names on the chart: every app's at home, only its own on an app's page, none elsewhere. */
function labelsFor(): string {
  if (props.focus === '@home') return 'all'
  return props.focus ?? 'none'
}

function colors() {
  const scheme = isDark.value ? 'dark' : 'light'
  const p = palettes[scheme]
  return { ...backdrop[scheme], canvas: p.canvas, accent: p.accent }
}

function paint(now = performance.now()) {
  if (pan) {
    const progress = Math.min(1, (now - pan.start) / PAN_MS)
    const eased = easeInOut(progress)
    cam = { x: pan.from.x + pan.delta.x * eased, y: pan.from.y + pan.delta.y * eased }
    if (progress === 1) pan = null
  }
  // With reduced motion the blips stay where they are.
  const time = reducedMotion.matches ? 0 : (now - started) / 1000
  renderer?.draw(cam, time)
}

function frame(now: number) {
  raf = requestAnimationFrame(frame)
  // Flying between pages runs at the screen's own rate, so the pan glides. Drifting in place runs
  // at about 30 frames a second (24 on phones), plenty for something this slow. The small
  // allowance keeps that a steady every-other-frame on a 60 Hz screen instead of a stutter
  // between 30 and 20 when a frame lands a millisecond early.
  const interval = pan ? 0 : narrow() ? 1000 / 24 : 1000 / 30
  if (now - last < interval - 3) return
  last = now
  paint(now)
}

function start() {
  if (raf || reducedMotion.matches || document.hidden) return
  raf = requestAnimationFrame(frame)
}
function stop() {
  cancelAnimationFrame(raf)
  raf = 0
}
/** Redraw once, for changes while still (reduced motion, hidden tab). */
function refresh() {
  if (!raf) paint()
}

let lastWidth = 0
function resize() {
  if (!renderer) return
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio)
  // Phones resize the height as their address bar slides; only a new width moves the camera.
  if (!pan && window.innerWidth !== lastWidth) cam = target()
  lastWidth = window.innerWidth
  refresh()
}

function onVisibility() {
  if (document.hidden) stop()
  else start()
}
function onMotionChange() {
  stop()
  start()
  refresh()
}

onMounted(() => {
  renderer = new ChartRenderer(canvas.value!)
  renderer.setWaypoints(waypoints)
  renderer.setLabels(labelsFor())
  renderer.setColors(colors())
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio)
  cam = target()
  lastWidth = window.innerWidth
  paint()
  start()
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', onVisibility)
  reducedMotion.addEventListener('change', onMotionChange)
})

onBeforeUnmount(() => {
  stop()
  window.removeEventListener('resize', resize)
  document.removeEventListener('visibilitychange', onVisibility)
  reducedMotion.removeEventListener('change', onMotionChange)
})

// Flying to the new page: the shortest way round the chart, eased in and out.
watch(
  () => [props.station, props.focus],
  () => {
    renderer?.setLabels(labelsFor())
    const next = target()
    if (reducedMotion.matches) {
      pan = null
      cam = next
    } else {
      pan = { from: cam, delta: wrapDelta(cam, next), start: performance.now() }
    }
    refresh()
  },
)

watch(
  () => props.apps.map((a) => `${a.name}:${a.active}`).join(','),
  () => {
    waypoints = placeWaypoints(props.apps)
    renderer?.setWaypoints(waypoints)
    if (!pan) cam = target()
    refresh()
  },
)

watch(isDark, () => {
  renderer?.setColors(colors())
  refresh()
})
</script>

<template>
  <div
    class="hg-backdrop"
    :class="{ 'is-quiet': !focus }"
    aria-hidden="true"
    :style="{ '--hg-backdrop-vignette': vignette }"
  >
    <canvas ref="canvas" class="hg-backdrop-canvas" />
  </div>
</template>

<style scoped>
.hg-backdrop {
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: var(--hg-canvas);
}
.hg-backdrop-canvas {
  display: block;
  width: 100%;
  height: 100%;
  transition: opacity 600ms ease;
}
/* Pages of lists and forms keep the chart faint, so their content reads first; the home page and
   an app's own page, where the chart is the point, show it in full. */
.hg-backdrop.is-quiet .hg-backdrop-canvas {
  opacity: 0.45;
}
/* The edges settle into the canvas color, so the chart frames the page instead of filling it. */
.hg-backdrop::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 75% 70% at 60% 45%,
    transparent 40%,
    color-mix(in srgb, var(--hg-canvas) calc(var(--hg-backdrop-vignette, 0.85) * 100%), transparent)
      100%
  );
}
@media print {
  .hg-backdrop {
    display: none;
  }
}
</style>

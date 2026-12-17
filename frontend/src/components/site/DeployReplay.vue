<script setup lang="ts">
import { type DeploymentStatus, landingCopy } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BaseIcon } from '../../ui/index.ts'
import RunwayLights from '../RunwayLights.vue'
import StatusBadge from '../StatusBadge.vue'

// The front page's one moving instrument: a push flying its route, leg by leg (download, build,
// start, check, switch), then live, then the next app's push. Drawn with the dashboard's own
// status mark and runway lights. It pauses off screen and in a hidden tab, has a pause button,
// and with reduced motion shows one finished deploy, still.
const copy = landingCopy.demo
const flights = copy.flights

/** Real milliseconds per leg; the clock shows them about seven times slower, like a real build. */
const LEG_MS = [900, 2600, 1000, 1100, 700]
const PUSH_MS = 700
const HOLD_MS = 3600
const FLIGHT_MS = PUSH_MS + LEG_MS.reduce((a, b) => a + b, 0) + HOLD_MS
const SCALE = 7

const flightIndex = ref(0)
/** Milliseconds into the current flight. */
const t = ref(FLIGHT_MS - HOLD_MS)
const paused = ref(false)
const still = ref(false)

const flight = computed(() => flights[flightIndex.value % flights.length]!)

/** How far along each leg is, 0 to 1. */
const legs = computed(() => {
  let at = t.value - PUSH_MS
  return LEG_MS.map((ms) => {
    const p = Math.min(Math.max(at / ms, 0), 1)
    at -= ms
    return p
  })
})
const legsDone = computed(() => legs.value.filter((p) => p >= 1).length)
const current = computed(() => legs.value.findIndex((p) => p > 0 && p < 1))
/** Where the aircraft is on the course, 0 (the push) to 1 (live). */
const course = computed(() => legs.value.reduce((a, b) => a + b, 0) / LEG_MS.length)
const live = computed(() => legsDone.value === LEG_MS.length)

const status = computed<DeploymentStatus>(() => {
  if (live.value) return 'ready'
  if (t.value < PUSH_MS) return 'queued'
  return legsDone.value < 2 ? 'building' : 'deploying'
})

/** Simulated seconds since the push, as m:ss. */
const clock = computed(() => {
  const worked = Math.min(t.value - PUSH_MS, FLIGHT_MS - HOLD_MS - PUSH_MS)
  const seconds = Math.max(0, Math.round((worked * SCALE) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})

/** The log so far, newest last: one line per leg started. */
const log = computed(() => {
  const lines: { at: string; text: string; now: boolean }[] = []
  let start = PUSH_MS
  flight.value.log.forEach((text, i) => {
    if (legs.value[i]! > 0) {
      const s = Math.round(((start - PUSH_MS) * SCALE) / 1000)
      lines.push({
        at: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
        text,
        now: i === current.value,
      })
    }
    start += LEG_MS[i]!
  })
  return lines.slice(-3)
})

/** Earlier deploys, then one light per flight in this visit. */
const history = ref(
  Array.from({ length: 11 }, (_, i) => ({
    id: `h${i}`,
    number: 37 + i,
    status: (i === 6 ? 'failed' : 'ready') as DeploymentStatus,
  })),
)
const lights = computed(() => [
  ...history.value,
  { id: `f${flightIndex.value}`, number: 48 + flightIndex.value, status: status.value },
])

let frame = 0
let last = 0
let visible = true
function tick(now: number) {
  if (last && visible && !paused.value && document.visibilityState === 'visible') {
    // A long gap (a background tab) never skips the flight ahead.
    t.value += Math.min(now - last, 100)
    if (t.value >= FLIGHT_MS) {
      history.value = [
        ...history.value.slice(1),
        { id: `f${flightIndex.value}`, number: 48 + flightIndex.value, status: 'ready' },
      ]
      flightIndex.value++
      t.value = 0
    }
  }
  last = now
  frame = requestAnimationFrame(tick)
}

const root = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | undefined
onMounted(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    still.value = true
    return
  }
  t.value = 0
  frame = requestAnimationFrame(tick)
  if (root.value && typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(([entry]) => (visible = entry?.isIntersecting ?? true))
    observer.observe(root.value)
  }
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
})
</script>

<template>
  <figure ref="root" class="hg-replay hg-glass" :class="{ 'is-live': live }">
    <figcaption class="hg-visually-hidden">
      {{ copy.label }}: a push to {{ flight.repo }} downloads, builds, starts next to the running
      version, is checked, and goes live at {{ flight.address }}.
    </figcaption>
    <div class="hg-replay-body" aria-hidden="true" inert>
      <div class="hg-replay-head">
        <div class="hg-replay-app">
          <span class="hg-replay-name">{{ flight.app }}</span>
          <span class="hg-replay-repo">{{ flight.repo }}</span>
        </div>
        <span class="hg-reading hg-replay-clock">{{ clock }}</span>
      </div>

      <p class="hg-replay-commit">
        <BaseIcon name="branch" :size="15" />
        <code>{{ flight.sha }}</code>
        <span class="hg-replay-message">{{ flight.commit }}</span>
      </p>

      <!-- The route: the push, then a waypoint per leg; the course line draws as legs complete. -->
      <div class="hg-replay-route" :style="{ '--course': course }">
        <span class="hg-replay-track" />
        <span class="hg-replay-flown" />
        <span class="hg-replay-plane" />
        <ol>
          <li
            v-for="(leg, i) in copy.legs"
            :key="leg"
            :class="{ 'is-done': legs[i]! >= 1, 'is-now': i === current }"
            :style="{ '--x': (i + 1) / copy.legs.length }"
          >
            <span class="hg-replay-mark" />
            <span class="hg-replay-leg">{{ leg }}</span>
          </li>
        </ol>
      </div>

      <ol class="hg-replay-log">
        <li v-for="line in log" :key="line.text" :class="{ 'is-now': line.now }">
          <span class="hg-replay-at">{{ line.at }}</span>
          <span>{{ line.text }}</span>
        </li>
      </ol>

      <div class="hg-replay-foot">
        <StatusBadge :status="status" />
        <span class="hg-replay-address" :class="{ 'is-up': live }">
          <BaseIcon name="globe" :size="15" />{{ flight.address }}
        </span>
        <RunwayLights :recent="lights" :slots="12" class="hg-replay-lights" />
      </div>
    </div>
    <button
      v-if="!still"
      type="button"
      class="hg-replay-toggle"
      :aria-label="paused ? copy.play : copy.pause"
      :aria-pressed="paused"
      @click="paused = !paused"
    >
      <BaseIcon v-if="paused" name="play" :size="13" />
      <svg v-else width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" />
      </svg>
    </button>
  </figure>
</template>

<style scoped>
.hg-replay {
  margin: 0;
  min-width: 0;
}
.hg-replay-body {
  display: grid;
  gap: var(--hg-space-5);
  padding: var(--hg-space-5) clamp(var(--hg-space-4), 3vw, var(--hg-space-6));
}
.hg-replay-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--hg-space-4);
}
.hg-replay-app {
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}
.hg-replay-name {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xl);
  line-height: 1.05;
}
.hg-replay-repo {
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-replay-clock {
  font-size: var(--hg-size-xxl);
  color: var(--hg-ink);
  min-width: 4ch;
  text-align: right;
}
.hg-replay.is-live .hg-replay-clock {
  color: var(--hg-status-ready);
}
.hg-replay-commit {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  min-width: 0;
  max-width: none;
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-replay-commit code {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink);
}
.hg-replay-message {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--hg-ink);
}

/* The route */
.hg-replay-route {
  --course: 0;
  position: relative;
  height: 3.25rem;
  margin: 0 0.5rem 0 0.25rem;
}
.hg-replay-track,
.hg-replay-flown {
  position: absolute;
  left: 0;
  right: 0;
  top: 7px;
  height: 0;
}
.hg-replay-track {
  border-top: 1.5px dashed color-mix(in srgb, var(--hg-ink-muted) 55%, transparent);
}
.hg-replay-flown {
  border-top: 2px solid var(--hg-accent);
  top: 6.5px;
  transform-origin: left;
  transform: scaleX(var(--course));
}
/* The aircraft symbol of a navigation display, flying the course. */
.hg-replay-plane {
  position: absolute;
  top: 1px;
  left: calc(var(--course) * 100% - 6px);
  width: 0;
  height: 0;
  border-top: 6.5px solid transparent;
  border-bottom: 6.5px solid transparent;
  border-left: 12px solid var(--hg-accent);
  filter: drop-shadow(0 0 6px color-mix(in srgb, var(--hg-accent) 60%, transparent));
}
.hg-replay-route::before {
  /* The origin: where the push left from. */
  content: '';
  position: absolute;
  left: -4px;
  top: 3px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--hg-accent);
}
.hg-replay-route ol {
  list-style: none;
  margin: 0;
  padding: 0;
}
.hg-replay-route li {
  position: absolute;
  top: 0;
  left: calc(var(--x) * 100%);
  display: grid;
  justify-items: center;
  gap: var(--hg-space-2);
  transform: translateX(-50%);
}
.hg-replay-route li:last-child {
  justify-items: end;
  transform: translateX(-100%) translateX(8px);
}
.hg-replay-mark {
  width: 11px;
  height: 11px;
  margin-top: 1.5px;
  border: 1.5px solid var(--hg-ink-muted);
  background: var(--hg-panel);
  transform: rotate(45deg);
  transition:
    background-color var(--hg-motion-base) var(--hg-motion-easing),
    border-color var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-replay-route li:last-child .hg-replay-mark {
  margin-right: 2px;
}
.hg-replay-route li.is-now .hg-replay-mark {
  border-color: var(--hg-accent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--hg-accent) 25%, transparent);
}
.hg-replay-route li.is-done .hg-replay-mark {
  border-color: var(--hg-accent);
  background: var(--hg-accent);
}
.hg-replay.is-live .hg-replay-route li:last-child .hg-replay-mark {
  border-color: var(--hg-status-ready);
  background: var(--hg-status-ready);
}
.hg-replay-leg {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  white-space: nowrap;
}
.hg-replay-route li.is-now .hg-replay-leg,
.hg-replay-route li.is-done .hg-replay-leg {
  color: var(--hg-ink);
}

/* The log: the last three lines, in the console face. */
.hg-replay-log {
  list-style: none;
  margin: 0;
  padding: var(--hg-space-3) var(--hg-space-4);
  display: grid;
  align-content: end;
  gap: 0.2rem;
  /* Three lines tall from the start, so nothing below moves as lines arrive. */
  height: calc(3 * 1.5em + 0.4rem + 2 * var(--hg-space-3));
  background: var(--hg-console);
  color: var(--hg-console-ink);
  font-family: var(--hg-mono);
  font-size: var(--hg-size-xs);
  line-height: 1.5;
  border-radius: var(--hg-radius-sm);
  overflow: hidden;
}
.hg-replay-log li {
  display: flex;
  gap: var(--hg-space-3);
  min-width: 0;
  white-space: nowrap;
  opacity: 0.6;
}
.hg-replay-log li span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.hg-replay-log li.is-now,
.hg-replay-log li:last-child {
  opacity: 1;
}
.hg-replay-at {
  color: var(--hg-ink-muted);
  flex: none;
}

.hg-replay-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-3) var(--hg-space-4);
  padding: var(--hg-space-4) 2.5rem 0 0;
  border-top: 1px solid var(--hg-glass-edge);
}
.hg-replay-address {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
  transition: color var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-replay-address.is-up {
  color: var(--hg-ink);
}
.hg-replay-lights {
  margin-left: auto;
}

.hg-replay-toggle {
  position: absolute;
  right: var(--hg-space-2);
  bottom: var(--hg-space-3);
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--hg-ink-muted);
  cursor: pointer;
}
.hg-replay-toggle:hover {
  color: var(--hg-ink);
}

@media (max-width: 30rem) {
  .hg-replay-leg {
    font-size: var(--hg-size-xs);
  }
  .hg-replay-lights {
    display: none;
  }
}
</style>

<script setup lang="ts">
import { demoCopy, guideCopy } from '@hangar/shared'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useTour } from '../composables/useTour.ts'
import { BaseButton } from '../ui/index.ts'

// The guided tour, drawn over the page. A step with a target lights it up: the page dims around
// it and the card sits beside it. A step without one (a whole page) leaves the page in view and
// docks the card to the side, or to the bottom on phones. Each step can live on another page; the
// tour flies there first. Keyboard: arrows move between steps, Escape closes, Tab stays in the card.
const tour = useTour()
const route = useRoute()
const router = useRouter()

interface Box {
  top: number
  left: number
  width: number
  height: number
}
const box = ref<Box | null>(null)
const card = ref<HTMLElement | null>(null)
const cardPosition = ref<{ top: number; left: number } | null>(null)
/** For a moment after each step change the highlight and card glide to their new place. */
const moving = ref(false)
/** The step's page is still loading, or its target is not there yet. */
const settling = ref(false)
/** On phones: the sheet sits at the top instead of the bottom. */
const sheetTop = ref(false)

/** Space kept between the highlight, the card, and the window edges. */
const GAP = 14
const PAD = 8
const PHONE = '(max-width: 44rem)'

const index = computed(() => tour.step.value ?? 0)
const total = tour.steps.length
const isLast = computed(() => index.value >= total - 1)
const docked = computed(() => !box.value)

/** The step's element, or the whole widget box around it, so the highlight covers its frame. */
function target() {
  const step = tour.current.value
  if (!step?.target) return null
  const element = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`)
  if (!element || element.getClientRects().length === 0) return null
  return element.closest<HTMLElement>('.hg-widget') ?? element
}

// While the tour is open the highlight is re-measured every frame, so it stays on its target
// through scrolling, data arriving and changing the layout, and window resizes.
let frame = 0
function track() {
  const element = settling.value ? null : target()
  if (element) {
    const r = element.getBoundingClientRect()
    const next = {
      top: r.top - PAD,
      left: r.left - PAD,
      width: r.width + PAD * 2,
      height: r.height + PAD * 2,
    }
    const prev = box.value
    if (!prev || Object.entries(next).some(([k, v]) => Math.abs(prev[k as keyof Box] - v) > 0.5)) {
      box.value = next
    }
  } else if (box.value) {
    box.value = null
  }
  placeCard()
  frame = requestAnimationFrame(track)
}

/**
 * Beside the highlight, never over it: below if it fits, then above, then to the right or left.
 * Docked (no highlight): bottom right. Phones use a bottom sheet placed by CSS.
 */
function placeCard() {
  const el = card.value
  if (!el) return
  if (window.matchMedia(PHONE).matches) {
    if (cardPosition.value) cardPosition.value = null
    // The sheet moves to the top when what it points at starts in the lower half (the tab bar).
    const b = box.value
    sheetTop.value = Boolean(b && b.top > window.innerHeight / 2)
    return
  }
  const vw = window.innerWidth
  const vh = window.innerHeight
  const w = el.offsetWidth
  const h = el.offsetHeight
  const b = box.value
  let top: number
  let left: number
  if (!b) {
    top = vh - h - GAP * 2
    left = vw - w - GAP * 2
  } else {
    const alignX = b.left + b.width / 2 > vw / 2 ? b.left + b.width - w : b.left
    const alignY = Math.min(Math.max(GAP, b.top), vh - h - GAP)
    if (b.top + b.height + GAP + h <= vh - GAP) {
      top = b.top + b.height + GAP
      left = alignX
    } else if (b.top - GAP - h >= GAP) {
      top = b.top - GAP - h
      left = alignX
    } else if (b.left + b.width + GAP + w <= vw - GAP) {
      top = alignY
      left = b.left + b.width + GAP
    } else if (b.left - GAP - w >= GAP) {
      top = alignY
      left = b.left - GAP - w
    } else {
      // A target bigger than the window: the card sits at its bottom edge, inside it.
      top = vh - h - GAP
      left = alignX
    }
  }
  left = Math.min(Math.max(GAP, left), vw - w - GAP)
  top = Math.min(Math.max(GAP, top), vh - h - GAP)
  const prev = cardPosition.value
  if (!prev || Math.abs(prev.top - top) > 0.5 || Math.abs(prev.left - left) > 0.5) {
    cardPosition.value = { top, left }
  }
}

// Focus returns to where it was when the tour ends.
let returnFocus: HTMLElement | null = null
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
let glide: ReturnType<typeof setTimeout> | undefined

/** Brings the target into view: centered, or near the top on phones, above the bottom sheet. */
function reveal(element: HTMLElement) {
  const behavior = reducedMotion() ? 'auto' : 'smooth'
  if (window.matchMedia(PHONE).matches) {
    const top = element.getBoundingClientRect().top + window.scrollY - 72
    window.scrollTo({ top: Math.max(0, top), behavior })
  } else {
    element.scrollIntoView({ block: 'center', behavior })
  }
}

/** True when the step's page is the one showing. */
function onStepPage() {
  const where = tour.current.value?.route
  if (!where) return true
  return router.resolve(where).path === route.path
}

watch(
  () => tour.step.value,
  async (step, previous) => {
    if (step === null) {
      cancelAnimationFrame(frame)
      frame = 0
      box.value = null
      cardPosition.value = null
      returnFocus?.focus({ preventScroll: true })
      returnFocus = null
      return
    }
    if (previous === null || previous === undefined) {
      returnFocus = document.activeElement as HTMLElement | null
    }
    moving.value = previous !== null && previous !== undefined && !reducedMotion()
    clearTimeout(glide)
    glide = setTimeout(() => (moving.value = false), 600)

    settling.value = true
    if (!onStepPage()) {
      await router.push(tour.current.value!.route!).catch(() => {})
      if (tour.step.value !== step) return
      // The new page fades in; give it a moment before measuring.
      await new Promise((resolve) => setTimeout(resolve, 260))
    } else if (!tour.current.value?.target) {
      window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })
    }
    await nextTick()
    // Wait for the target to render (data arriving), then light it up. A step whose target never
    // shows (a widget removed from the board) is skipped on a real Hangar; on the site the card
    // docks instead, so the tour never jumps past a page.
    const wanted = tour.current.value?.target
    for (let tries = 0; wanted && !target() && tries < 30; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    if (tour.step.value !== step) return
    settling.value = false
    const element = target()
    if (wanted && !element && !tour.current.value?.route) {
      tour.next()
      return
    }
    if (element) reveal(element)
    if (!frame) frame = requestAnimationFrame(track)
    // After the card is placed (it stays hidden until then, and hidden elements take no focus).
    requestAnimationFrame(() =>
      requestAnimationFrame(() => card.value?.focus({ preventScroll: true })),
    )
  },
  { immediate: true },
)

const onKey = (event: KeyboardEvent) => {
  if (tour.step.value === null || !card.value) return
  // Another dialog on top (the install prompt) keeps its own keys.
  if (document.querySelector('.p-dialog-mask')) return
  const inCard = card.value.contains(document.activeElement)
  // Docked, the page stays usable: keys only act when the card has focus.
  if (docked.value && !inCard) return
  if (event.key === 'Escape') {
    event.preventDefault()
    tour.finish()
    return
  }
  const typing = (event.target as HTMLElement | null)?.closest('input, textarea, select')
  if (!typing && event.key === 'ArrowRight') {
    event.preventDefault()
    tour.next()
    return
  }
  if (!typing && event.key === 'ArrowLeft') {
    event.preventDefault()
    tour.back()
    return
  }
  if (event.key !== 'Tab' || docked.value) return
  const focusable = [...card.value.querySelectorAll<HTMLElement>('button:not([disabled])')]
  if (focusable.length === 0) return
  const first = focusable[0]!
  const last = focusable.at(-1)!
  if (event.shiftKey && (document.activeElement === first || !inCard)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (document.activeElement === last || !inCard)) {
    event.preventDefault()
    first.focus()
  }
}
window.addEventListener('keydown', onKey)
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  cancelAnimationFrame(frame)
  clearTimeout(glide)
})

const cardStyle = computed(() =>
  cardPosition.value
    ? { top: `${cardPosition.value.top}px`, left: `${cardPosition.value.left}px` }
    : {},
)
const nextLabel = computed(() => (isLast.value ? guideCopy.tourDone : guideCopy.tourNext))
</script>

<template>
  <div
    v-if="tour.current.value"
    class="hg-tour"
    :class="{ 'is-docked': docked, 'is-moving': moving }"
  >
    <div
      v-if="box"
      class="hg-tour-spotlight"
      aria-hidden="true"
      :style="{
        top: `${box.top}px`,
        left: `${box.left}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      }"
    />
    <div
      ref="card"
      class="hg-tour-card hg-glass"
      role="dialog"
      :aria-modal="docked ? 'false' : 'true'"
      aria-labelledby="hg-tour-title"
      aria-describedby="hg-tour-body"
      tabindex="-1"
      :class="{ 'is-placed': cardPosition !== null, 'is-top': sheetTop }"
      :style="cardStyle"
    >
      <div class="hg-tour-route" aria-hidden="true">
        <span
          v-for="n in total"
          :key="n"
          class="hg-tour-waypoint"
          :class="{ 'is-done': n - 1 < index, 'is-now': n - 1 === index }"
        />
      </div>
      <p class="hg-tour-progress">{{ demoCopy.tourProgress(index + 1, total) }}</p>
      <Transition name="hg-tour-step" mode="out-in">
        <div :key="index" class="hg-tour-text">
          <h2 id="hg-tour-title">{{ tour.current.value.title }}</h2>
          <p id="hg-tour-body">{{ tour.current.value.body }}</p>
        </div>
      </Transition>
      <p class="hg-visually-hidden">{{ demoCopy.tourKeys }}</p>
      <div class="hg-tour-actions">
        <BaseButton variant="ghost" size="sm" :label="guideCopy.tourSkip" @click="tour.finish()" />
        <span class="hg-tour-spacer" />
        <BaseButton v-if="index > 0" size="sm" :label="demoCopy.tourBack" @click="tour.back()" />
        <BaseButton variant="primary" size="sm" :label="nextLabel" @click="tour.next()" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.hg-tour {
  position: fixed;
  inset: 0;
  z-index: 1000;
}
/* Docked, the page stays visible and usable around the card. */
.hg-tour.is-docked {
  pointer-events: none;
}
.hg-tour.is-docked .hg-tour-card {
  pointer-events: auto;
}

/*
 * The highlight: the page dims around it, a magenta frame with corner ticks marks the place.
 * Positioned from the target every frame, so it only glides right after a step change.
 */
.hg-tour-spotlight {
  position: fixed;
  border-radius: var(--hg-radius-sm);
  box-shadow: 0 0 0 200vmax var(--hg-scrim);
  outline: 1px solid var(--hg-accent);
  pointer-events: none;
}
.hg-tour-spotlight::before {
  content: '';
  position: absolute;
  inset: -5px;
  --t: 12px;
  background:
    linear-gradient(var(--hg-accent) 0 0) top left / var(--t) 2px no-repeat,
    linear-gradient(var(--hg-accent) 0 0) top left / 2px var(--t) no-repeat,
    linear-gradient(var(--hg-accent) 0 0) top right / var(--t) 2px no-repeat,
    linear-gradient(var(--hg-accent) 0 0) top right / 2px var(--t) no-repeat,
    linear-gradient(var(--hg-accent) 0 0) bottom left / var(--t) 2px no-repeat,
    linear-gradient(var(--hg-accent) 0 0) bottom left / 2px var(--t) no-repeat,
    linear-gradient(var(--hg-accent) 0 0) bottom right / var(--t) 2px no-repeat,
    linear-gradient(var(--hg-accent) 0 0) bottom right / 2px var(--t) no-repeat;
}
.hg-tour.is-moving .hg-tour-spotlight,
.hg-tour.is-moving .hg-tour-card {
  transition:
    top 480ms var(--hg-motion-glide),
    left 480ms var(--hg-motion-glide),
    width 480ms var(--hg-motion-glide),
    height 480ms var(--hg-motion-glide);
}

.hg-tour-card {
  position: fixed;
  width: min(23rem, calc(100vw - 1.5rem));
  display: grid;
  gap: var(--hg-space-2);
  padding: var(--hg-space-4) var(--hg-space-5) var(--hg-space-4);
  background: var(--hg-panel);
  border-top: 2px solid var(--hg-accent);
  color: var(--hg-ink);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
  visibility: hidden;
}
.hg-tour-card.is-placed {
  visibility: visible;
}
/* Focus lands on the card when a step opens; the magenta top edge already marks it. */
.hg-tour-card:focus {
  outline: none;
}

/* Progress, drawn as the route: a waypoint per step, the course line up to where you are. */
.hg-tour-route {
  display: flex;
  align-items: center;
  margin-bottom: var(--hg-space-1);
}
.hg-tour-waypoint {
  position: relative;
  flex: 1;
  height: 10px;
}
.hg-tour-waypoint:last-child {
  flex: none;
  width: 10px;
}
.hg-tour-waypoint::before {
  content: '';
  position: absolute;
  left: 0;
  top: 1px;
  width: 8px;
  height: 8px;
  border: 1.5px solid var(--hg-ink-muted);
  transform: rotate(45deg);
  background: var(--hg-panel);
  transition:
    background-color var(--hg-motion-base) var(--hg-motion-easing),
    border-color var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-tour-waypoint::after {
  content: '';
  position: absolute;
  left: 12px;
  right: 2px;
  top: 4.5px;
  height: 1px;
  background: var(--hg-line);
}
.hg-tour-waypoint:last-child::after {
  display: none;
}
.hg-tour-waypoint.is-done::before {
  border-color: var(--hg-accent);
  background: var(--hg-accent);
}
.hg-tour-waypoint.is-done::after {
  height: 2px;
  top: 4px;
  background: var(--hg-accent);
}
.hg-tour-waypoint.is-now::before {
  border-color: var(--hg-accent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--hg-accent) 22%, transparent);
}
.hg-tour-progress {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-tour-text {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-tour-text h2 {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-lg);
  letter-spacing: -0.005em;
}
.hg-tour-text p {
  font-size: var(--hg-size-sm);
  line-height: 1.6;
  color: color-mix(in srgb, var(--hg-ink) 88%, var(--hg-ink-muted));
}
.hg-tour-actions {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  margin-top: var(--hg-space-2);
}
.hg-tour-spacer {
  flex: 1;
}
.hg-tour-actions :deep(.p-button-text) {
  margin-left: calc(-1 * var(--hg-space-3));
}

.hg-tour-step-enter-active,
.hg-tour-step-leave-active {
  transition: opacity 160ms var(--hg-motion-easing);
}
.hg-tour-step-enter-from,
.hg-tour-step-leave-to {
  opacity: 0;
}

/* Phones: a sheet along the bottom, over the navigation bar, within thumb reach. */
@media (max-width: 44rem) {
  .hg-tour-card {
    left: 0;
    right: 0;
    bottom: 0;
    width: auto;
    visibility: visible;
    padding: var(--hg-space-4) var(--hg-space-4)
      calc(var(--hg-space-4) + env(safe-area-inset-bottom));
    border-left: 0;
    border-right: 0;
    border-bottom: 0;
    border-radius: 0;
  }
  .hg-tour-card.is-top {
    top: 0;
    bottom: auto;
    padding-top: calc(var(--hg-space-4) + env(safe-area-inset-top));
    border-top: 0;
    border-bottom: 2px solid var(--hg-accent);
  }
  .hg-tour-actions :deep(.p-button) {
    min-height: 2.75rem;
  }
}
</style>

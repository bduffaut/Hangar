import { demoCopy, guideCopy } from '@hangar/shared'
import { computed, ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { askToSignUp, isDemo } from '../demo/mode.ts'

// The guided tour. Each step points at an element marked with data-tour="<target>". On a real
// Hangar it is a first-visit tour of the home screen, shown once per browser and restarted from
// the Guide. On the site it walks through the sample hangar page by page (each step has a route),
// and remembers where the visitor stopped so the tour can be resumed.
export interface TourStep {
  title: string
  body: string
  target?: string
  route?: RouteLocationRaw
}

const STORAGE_KEY = 'hangar.tour-done'
/** On the site: `{ step, done }`, where the visitor stopped and whether they read to the end. */
const DEMO_KEY = 'hangar.tour-demo'

interface Saved {
  step: number
  done: boolean
}

const steps: readonly TourStep[] = isDemo()
  ? (demoCopy.tour as readonly TourStep[])
  : (guideCopy.tour as readonly TourStep[])

const step = ref<number | null>(null)
const saved = ref<Saved | null>(load())

function load(): Saved | null {
  try {
    if (isDemo()) {
      const raw = localStorage.getItem(DEMO_KEY)
      if (!raw) return null
      const value = JSON.parse(raw) as Partial<Saved>
      const at = Number(value.step)
      return {
        step: Number.isInteger(at) ? Math.min(Math.max(at, 0), steps.length - 1) : 0,
        done: value.done === true,
      }
    }
    return localStorage.getItem(STORAGE_KEY) === '1' ? { step: 0, done: true } : null
  } catch {
    return null
  }
}

function save(value: Saved) {
  saved.value = value
  try {
    if (isDemo()) localStorage.setItem(DEMO_KEY, JSON.stringify(value))
    else localStorage.setItem(STORAGE_KEY, '1')
  } catch {
    // Private browsing: the tour may show again next visit.
  }
}

/** `completed`: the last step was read, rather than the tour closed part way. */
function finish(completed = false) {
  const at = step.value
  if (at === null) return
  step.value = null
  save({ step: completed ? 0 : at, done: completed || saved.value?.done === true })
  if (isDemo() && completed) askToSignUp('tour-done')
}

function go(index: number) {
  step.value = Math.min(Math.max(index, 0), steps.length - 1)
  if (isDemo()) save({ step: step.value, done: saved.value?.done === true })
}

export function useTour() {
  return {
    steps,
    step,
    current: computed(() => (step.value === null ? null : (steps[step.value] ?? null))),
    /** Where a closed tour would pick up, when it was left part way. */
    resumeAt: computed(() => {
      const s = saved.value
      return s && s.step > 0 && step.value === null ? s.step : null
    }),
    start: () => go(0),
    resume: () => go(saved.value?.step ?? 0),
    startIfNew: () => {
      if (!saved.value && step.value === null) go(0)
    },
    next: () => {
      if (step.value === null) return
      if (step.value >= steps.length - 1) finish(true)
      else go(step.value + 1)
    },
    back: () => {
      if (step.value !== null && step.value > 0) go(step.value - 1)
    },
    finish: () => finish(),
  }
}

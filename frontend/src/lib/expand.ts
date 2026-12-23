// Things that open in place: a question's answer, "More options", a form that takes the place of a
// summary. The box around them grows and shrinks, so what is below moves along instead of jumping.
// Height is the one size worth animating, for that reason. Everything can be turned around midway.
import { nextTick } from 'vue'

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
const FADE = { duration: 160, easing: 'ease' }

/** Taller things take a little longer, within limits, and closing is a quarter quicker. */
export const slideTime = (from: number, to: number) =>
  Math.round(Math.min(360, 200 + Math.abs(to - from) * 0.35) * (to < from ? 0.75 : 1))

const height = (el: Element) => el.getBoundingClientRect().height

const running = new WeakMap<Element, { stop: () => void; done: () => void }>()

function slide(box: HTMLElement, from: number, to: number, done: () => void) {
  running.get(box)?.stop()
  const { overflow, alignContent } = box.style
  // Clipped while it moves; a grid must not stretch its rows into the extra room.
  box.style.overflow = 'clip'
  box.style.alignContent = 'start'
  const run = box.animate(
    { height: [`${from}px`, `${to}px`] },
    { duration: slideTime(from, to), easing: EASE, fill: 'forwards' },
  )
  const stop = () => {
    running.delete(box)
    run.cancel()
    box.style.overflow = overflow
    box.style.alignContent = alignContent
  }
  run.onfinish = () => {
    done()
    stop()
  }
  running.set(box, { stop, done })
}

/** Ends what is moving in a box, keeping what it was going to do. */
function settle(box: Element) {
  const now = running.get(box)
  now?.done()
  now?.stop()
}

/** The height of a box without one of the things in it. */
function heightWithout(box: Element, el: HTMLElement) {
  const { display } = el.style
  el.style.display = 'none'
  const value = height(box)
  el.style.display = display
  return value
}

// For Vue's <Transition :css="false">, through BaseExpand.

export function grow(node: Element, done: () => void) {
  const el = node as HTMLElement
  const box = el.parentElement
  if (!box || reduced()) return done()
  // Turned around midway: from the height it has right now.
  const now = running.has(box) ? height(box) : null
  settle(box)
  const from = now ?? heightWithout(box, el)
  slide(box, from, height(box), done)
  el.animate({ opacity: [0, 1] }, FADE)
}

export function shrink(node: Element, done: () => void) {
  const el = node as HTMLElement
  const box = el.parentElement
  if (!box || reduced()) return done()
  const from = height(box)
  settle(box)
  slide(box, from, heightWithout(box, el), done)
  el.animate({ opacity: [Number(getComputedStyle(el).opacity), 0] }, { ...FADE, fill: 'forwards' })
}

/** Runs a change that makes a box taller or shorter, and moves it there. */
export async function resize(box: HTMLElement | null | undefined, change: () => void) {
  if (!box || reduced()) return change()
  const from = height(box)
  change()
  await nextTick()
  settle(box)
  slide(box, from, height(box), () => {})
}

/** One thing in place of another: the old goes at once, and the box moves to the new one's size. */
export function swapper() {
  let from: number | null = null
  return {
    leave(el: Element, done: () => void) {
      const box = el.parentElement
      from = box && !reduced() ? height(box) : null
      done()
    },
    enter(el: Element, done: () => void) {
      const box = el.parentElement
      if (!box || from === null) return done()
      settle(box)
      slide(box, from, height(box), done)
      el.animate({ opacity: [0, 1] }, FADE)
      from = null
    },
  }
}

/** The closed height of a <details>, measured within one frame, so it is never seen closed. */
function closedHeight(details: HTMLDetailsElement) {
  details.open = false
  const value = height(details)
  details.open = true
  return value
}

/** Closes a <details> the way a click on its summary does. */
export function closeDetails(details: HTMLDetailsElement | null | undefined) {
  if (!details?.open || details.hasAttribute('data-closing')) return
  if (reduced()) {
    details.open = false
    return
  }
  const from = height(details)
  running.get(details)?.stop()
  // Its arrow turns back now, not once it is shut.
  details.setAttribute('data-closing', '')
  slide(details, from, closedHeight(details), () => {
    details.open = false
    details.removeAttribute('data-closing')
  })
}

function openDetails(details: HTMLDetailsElement) {
  const from = height(details)
  running.get(details)?.stop()
  details.removeAttribute('data-closing')
  details.open = true
  slide(details, from, height(details), () => {})
}

/**
 * Every <details> on the page opens and closes smoothly, including ones added later. They stay
 * real <details>, so the keyboard and find in page still work.
 */
export function smoothDetails(root: Document = document) {
  root.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element) || event.defaultPrevented) return
    const summary = target.closest('summary')
    const details = summary?.parentElement
    if (!(details instanceof HTMLDetailsElement)) return
    if (reduced() || target.closest('a, button, input, label')) return
    event.preventDefault()
    if (details.open && !details.hasAttribute('data-closing')) closeDetails(details)
    else openDetails(details)
  })
}

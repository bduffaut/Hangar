// The movement of a bottom sheet on a phone: it follows the finger, keeps the finger's speed when
// let go, resists past its top, can be caught on the way, and dims the page behind it as it moves.
// Movement only: the component adds the dialog role, focus, Escape and the scroll lock.
// Units: px, ms, px per ms.

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

interface Animation {
  stop: () => void
}

/** Moves a value with a critically damped spring, starting at the speed the finger had. */
export function springAt(from: number, to: number, velocity: number, duration: number) {
  const w = (2 * Math.PI) / duration
  const x0 = from - to
  return (t: number) => to + Math.exp(-w * t) * (x0 + (velocity + w * x0) * t)
}

function spring(options: {
  from: number
  to: number
  velocity: number
  duration: number
  onUpdate: (value: number) => void
  onDone: () => void
}): Animation {
  const { to, onUpdate, onDone } = options
  const at = springAt(options.from, to, options.velocity, options.duration)
  const start = performance.now()
  let raf = 0
  let stopped = false
  const tick = (now: number) => {
    const t = Math.max(0, now - start)
    const value = at(t)
    if (t > 32 && Math.abs(value - to) < 0.5 && Math.abs(at(t + 16) - value) < 0.25) {
      onUpdate(to)
      onDone()
      return
    }
    onUpdate(value)
    if (!stopped) raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return {
    stop: () => {
      stopped = true
      cancelAnimationFrame(raf)
    },
  }
}

/** Resistance past a limit: the further you pull, the less it moves. */
export const rubberBand = (distance: number, size: number, tension = 0.55) =>
  (1 - 1 / ((Math.abs(distance) * tension) / size + 1)) * size * Math.sign(distance)

/** Whether letting go closes the sheet: where it was heading, not just where it is. */
export const closesOnRelease = (y: number, velocity: number, height: number) =>
  velocity > -0.1 && (velocity > 0.45 || y + velocity * 200 > height * 0.5)

/** Speed over the last 80 ms, so slowing down or turning back before letting go counts. */
export function speedometer() {
  let points: [number, number][] = []
  return {
    add(value: number, t: number) {
      points.push([value, t])
      points = points.filter((p) => t - p[1] <= 80)
    },
    get(now: number) {
      const recent = points.filter((p) => now - p[1] <= 80)
      const first = recent[0]
      const last = recent.at(-1)
      if (!first || !last || last[1] <= first[1]) return 0
      return (last[0] - first[0]) / (last[1] - first[1])
    },
  }
}

export interface Sheet {
  open: () => void
  close: () => void
  destroy: () => void
}

/**
 * Touch drags the sheet from anywhere, once its content is scrolled to the top. A mouse drags the
 * handle only, so text in the sheet stays selectable.
 */
export function createSheet(
  sheet: HTMLElement,
  parts: {
    scrim: HTMLElement
    scroller: HTMLElement
    handle: HTMLElement
    onClosed: () => void
  },
): Sheet {
  const { scrim, scroller, handle, onClosed } = parts
  const SLOP = 4
  let height = sheet.offsetHeight
  let y = height
  let anim: Animation | null = null
  let state: 'closed' | 'opening' | 'open' | 'closing' = 'closed'
  let drag: { pointer: number; y: number; speed: ReturnType<typeof speedometer> } | null = null
  const off = new AbortController()

  const render = (next: number) => {
    y = next
    sheet.style.transform = `translate3d(0, ${y}px, 0)`
    scrim.style.opacity = String(Math.max(0, Math.min(1, 1 - y / height)))
  }
  const halt = () => {
    anim?.stop()
    anim = null
  }

  function settle(open: boolean, velocity = 0) {
    halt()
    height = sheet.offsetHeight || height
    state = open ? 'opening' : 'closing'
    const done = () => {
      anim = null
      state = open ? 'open' : 'closed'
      if (!open) onClosed()
    }
    if (reduced()) {
      if (open) render(0)
      const runs = [sheet, scrim].map((el) =>
        el.animate(
          { opacity: open ? [0, 1] : [Number(getComputedStyle(el).opacity), 0] },
          { duration: 160, easing: 'ease', fill: open ? 'none' : 'forwards' },
        ),
      )
      anim = { stop: () => runs.forEach((run) => run.cancel()) }
      runs[0]!.finished.then(done, () => {})
      return
    }
    anim = spring({
      from: y,
      to: open ? 0 : height,
      velocity,
      duration: open ? 380 : 280,
      onUpdate: (value) => {
        render(open ? value : Math.min(value, height))
        // Off the screen is closed: nobody waits for the last half pixel.
        if (!open && value >= height - 1) {
          halt()
          render(height)
          done()
        }
      },
      onDone: done,
    })
  }

  function begin(clientY: number, t: number) {
    height = sheet.offsetHeight || height
    drag = { pointer: clientY, y, speed: speedometer() }
    drag.speed.add(clientY, t)
  }
  function move(clientY: number, t: number) {
    if (!drag) return
    const raw = drag.y + clientY - drag.pointer
    render(raw < 0 ? rubberBand(raw, height) : raw)
    drag.speed.add(clientY, t)
  }
  function release(t: number) {
    if (!drag) return
    const velocity = drag.speed.get(t)
    drag = null
    settle(!closesOnRelease(y, velocity, height), velocity)
  }

  // Raw touch events, because the browser would claim the gesture for scrolling.
  let touch: {
    id: number
    x: number
    y: number
    caught: boolean
    mode: 'undecided' | 'drag' | 'pass'
    inScroller: boolean
  } | null = null
  const find = (e: TouchEvent) => [...e.changedTouches].find((c) => c.identifier === touch?.id)
  sheet.addEventListener(
    'touchstart',
    (e) => {
      const c = e.changedTouches[0]
      if (touch || !c || state === 'closed') return
      const caught = anim !== null
      halt()
      touch = {
        id: c.identifier,
        x: c.clientX,
        y: c.clientY,
        caught,
        mode: 'undecided',
        inScroller: scroller.contains(e.target as Node),
      }
    },
    { passive: true, signal: off.signal },
  )
  sheet.addEventListener(
    'touchmove',
    (e) => {
      const c = find(e)
      if (!c || !touch) return
      if (touch.mode === 'undecided') {
        const dx = c.clientX - touch.x
        const dy = c.clientY - touch.y
        if (Math.hypot(dx, dy) < SLOP) return
        const scrolls =
          touch.inScroller &&
          !touch.caught &&
          (scroller.scrollTop > 0 || (dy < 0 && scroller.scrollHeight > scroller.clientHeight))
        touch.mode = Math.abs(dy) > Math.abs(dx) && !scrolls && e.cancelable ? 'drag' : 'pass'
        if (touch.mode === 'drag') begin(touch.y + Math.sign(dy) * SLOP, e.timeStamp)
      }
      if (touch.mode === 'drag') {
        if (e.cancelable) e.preventDefault()
        move(c.clientY, e.timeStamp)
      }
    },
    { passive: false, signal: off.signal },
  )
  const touchEnd = (e: TouchEvent) => {
    if (!find(e) || !touch) return
    const { mode, caught } = touch
    touch = null
    if (mode === 'drag') release(e.timeStamp)
    else if (caught) settle(y < height * 0.5)
  }
  sheet.addEventListener('touchend', touchEnd, { signal: off.signal })
  sheet.addEventListener('touchcancel', touchEnd, { signal: off.signal })

  let pointer: number | null = null
  handle.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch' || e.button !== 0 || pointer !== null || state === 'closed')
        return
      pointer = e.pointerId
      handle.setPointerCapture(pointer)
      halt()
      begin(e.clientY, e.timeStamp)
    },
    { signal: off.signal },
  )
  handle.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId === pointer) move(e.clientY, e.timeStamp)
    },
    { signal: off.signal },
  )
  const pointerUp = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return
    pointer = null
    release(e.timeStamp)
  }
  handle.addEventListener('pointerup', pointerUp, { signal: off.signal })
  handle.addEventListener('pointercancel', pointerUp, { signal: off.signal })

  render(height)
  return {
    open() {
      if (state === 'closed' || state === 'closing') settle(true)
    },
    close() {
      if (state === 'open' || state === 'opening') settle(false)
    },
    destroy() {
      halt()
      off.abort()
    },
  }
}

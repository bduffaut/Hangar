import { describe, expect, it } from 'vitest'
import { onReturn } from './onReturn.ts'

function sources() {
  let clock = 0
  const win = new EventTarget()
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'hidden' as DocumentVisibilityState,
  })
  return {
    win,
    doc,
    tick: (ms: number) => (clock += ms),
    sources: { window: win, document: doc, now: () => clock },
  }
}

describe('onReturn', () => {
  it('calls back once when someone comes back to the tab', () => {
    const { win, doc, tick, sources: s } = sources()
    let calls = 0
    onReturn(() => calls++, 1500, s)
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    win.dispatchEvent(new Event('focus'))
    expect(calls).toBe(1)
    tick(2000)
    win.dispatchEvent(new Event('online'))
    expect(calls).toBe(2)
  })

  it('ignores the tab being hidden, and stops when asked', () => {
    const { win, doc, tick, sources: s } = sources()
    let calls = 0
    const stop = onReturn(() => calls++, 1500, s)
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(calls).toBe(0)
    stop()
    tick(5000)
    win.dispatchEvent(new Event('focus'))
    expect(calls).toBe(0)
  })
})

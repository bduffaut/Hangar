import { deflateSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { glide, isReply, Scroller, type ScrollTarget, unpackHistory } from './terminal-scroll.ts'

const ROW = 20

/** A terminal with `above` rows of history, once it is open. */
function terminal(over: Partial<ScrollTarget> = {}, above = 100) {
  const seen = { open: false, from: 0 }
  const target = {
    rowHeight: () => ROW,
    takesMouse: () => false,
    hasHistory: () => true,
    turnWheel: vi.fn(),
    scrollThere: vi.fn(),
    ask: vi.fn(),
    history: {
      isOpen: () => seen.open,
      move: vi.fn((rows: number) => {
        seen.from = Math.min(above, Math.max(0, seen.from - rows))
        return seen.from === 0
      }),
      close: vi.fn(() => {
        seen.open = false
      }),
    },
    ...over,
  }
  return { target, seen, scroller: new Scroller(target) }
}

describe('scrolling a terminal', () => {
  it('fetches the history once, then moves through it without asking again', () => {
    const { target, seen, scroller } = terminal()
    scroller.move(-10, 0)
    scroller.flush(0)
    expect(target.ask).not.toHaveBeenCalled()
    scroller.move(-15, 16)
    scroller.flush(16)
    expect(target.ask).toHaveBeenCalledExactlyOnceWith(true)
    // What was moved while waiting is not lost.
    scroller.move(-40, 32)
    scroller.flush(32)
    seen.open = true
    scroller.answered('history')
    scroller.flush(48)
    expect(seen.from).toBe(3)
    scroller.move(-ROW * 5, 64)
    scroller.flush(64)
    expect(seen.from).toBe(8)
    expect(target.ask).toHaveBeenCalledTimes(1)
    expect(target.scrollThere).not.toHaveBeenCalled()
  })

  it('goes back to the live terminal at the bottom, and drops the rest of the glide', () => {
    const { target, seen, scroller } = terminal()
    seen.open = true
    seen.from = 2
    scroller.move(ROW * 3, 0)
    scroller.flush(0)
    expect(target.history.close).toHaveBeenCalledOnce()
    scroller.move(ROW * 3, 16)
    scroller.flush(16)
    expect(target.ask).not.toHaveBeenCalled()
    // Back up at once is a new movement.
    scroller.move(-ROW, 32)
    scroller.flush(32)
    expect(target.ask).toHaveBeenCalledWith(true)
  })

  it('never leaves a still picture over the live terminal', () => {
    const { target, seen, scroller } = terminal()
    scroller.move(-ROW, 0)
    scroller.flush(0)
    scroller.move(ROW, 16)
    seen.open = true
    scroller.answered('history')
    scroller.flush(32)
    expect(target.history.close).toHaveBeenCalledOnce()
  })

  it('asks once when there is no history, until the next movement', () => {
    const { target, scroller } = terminal()
    scroller.move(-ROW, 0)
    scroller.flush(0)
    scroller.answered('nothing')
    scroller.move(-ROW * 2, 16)
    scroller.flush(16)
    expect(target.ask).toHaveBeenCalledTimes(1)
    scroller.move(-ROW, 1_000)
    scroller.flush(1_000)
    expect(target.ask).toHaveBeenCalledTimes(2)
  })

  it('turns the wheel a step for each row when the program takes the mouse', () => {
    const { target, scroller } = terminal({ takesMouse: () => true })
    for (let i = 0; i < 10; i++) {
      scroller.move(-6, i * 16)
      scroller.flush(i * 16)
    }
    const steps = vi.mocked(target.turnWheel).mock.calls.reduce((sum, [rows]) => sum + rows, 0)
    expect(steps).toBe(-3)
    scroller.move(-ROW * 4, 200)
    scroller.flush(200)
    expect(target.turnWheel).toHaveBeenLastCalledWith(-4)
    expect(target.ask).not.toHaveBeenCalled()
  })

  it('has the computer scroll a full-screen program, a few steps at once', () => {
    const { target, scroller } = terminal()
    scroller.move(ROW, 0)
    scroller.flush(0)
    expect(target.ask).toHaveBeenCalledWith(false)
    scroller.answered('computer')
    expect(scroller.flush(100)).toBe(false)
    expect(target.scrollThere).toHaveBeenLastCalledWith(1)
    scroller.move(ROW * 2, 110)
    // Too soon after the last: more to do later.
    expect(scroller.flush(110)).toBe(true)
    scroller.move(ROW, 126)
    scroller.flush(145)
    expect(target.scrollThere).toHaveBeenLastCalledWith(3)
  })

  it('scrolls as before with an agent that cannot hand over the history, or did not', () => {
    const old = terminal({ hasHistory: () => false })
    old.scroller.move(-ROW * 2, 0)
    old.scroller.flush(0)
    expect(old.target.scrollThere).toHaveBeenCalledWith(-2)
    const failed = terminal()
    failed.scroller.move(-ROW * 2, 0)
    failed.scroller.flush(0)
    failed.scroller.answered('failed')
    failed.scroller.flush(16)
    expect(failed.target.scrollThere).toHaveBeenCalledWith(-2)
  })

  it('glides after a flick and comes to rest', () => {
    let speed = 1.5
    let frames = 0
    let far = 0
    for (let next = glide(speed, 16); next; next = glide(speed, 16)) {
      speed = next.speed
      far += next.pixels
      frames++
    }
    expect(far).toBeGreaterThan(200)
    expect(frames).toBeLessThan(120)
  })

  it('unpacks the history with its colors, ending on the last line', async () => {
    const data = deflateSync('one\n\u001b[31mtwo é\n').toString('base64')
    expect(await unpackHistory(data)).toBe('one\r\n\u001b[31mtwo é')
  })

  it('tells an answer to the program from typing', () => {
    for (const reply of ['\u001b[I', '\u001b[?1;2c', '\u001b[12;4R', '\u001b]11;rgb:0/0/0\u0007'])
      expect(isReply(reply)).toBe(true)
    for (const typed of [
      'a',
      '\r',
      '\u001b',
      '\u001b[A',
      '\u001b[1;5C',
      '\u001b\r',
      '\u001b[200~x',
    ])
      expect(isReply(typed)).toBe(false)
  })
})

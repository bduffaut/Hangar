// Scrolling a terminal the way a native one does (D106). The session's history is tmux's, on the
// computer, and asking tmux for every step meant a command there and a new screen over the network
// each time. So the history comes over once, when someone starts to scroll up, and the browser
// scrolls through it by itself. A program that takes the mouse, or fills the screen, scrolls its own
// text instead, a step for each row moved. No DOM here, so it can be tested.

/** A pause this long ends a movement; a trackpad's glide has none. */
const PAUSE_MS = 160
/** The computer has this long to answer before the next movement asks again. */
const ANSWER_MS = 3_000
/** Steps that go to the computer are gathered for this long: each is a command there. */
const REMOTE_MS = 40
/** Rows one frame may move a program by. */
const STEPS_MAX = 40

export interface ScrollTarget {
  rowHeight(): number
  /** The program in front takes the mouse, so the wheel is its own. */
  takesMouse(): boolean
  /** The computer can hand over the session's history. An older agent scrolls by itself only. */
  hasHistory(): boolean
  /** Turns the wheel for the program, one step a row; negative is up. */
  turnWheel(rows: number): void
  /** Has the computer scroll: arrow keys in a full-screen program, tmux's copy mode otherwise. */
  scrollThere(rows: number): void
  /** Asks who scrolls, with the history itself when `wanted`. Ends in `answered`. */
  ask(wanted: boolean): void
  /** The history on screen, if it is. `move` says whether that reached the bottom. */
  history: { isOpen(): boolean; move(rows: number): boolean; close(): void }
}

export class Scroller {
  private pixels = 0
  /** Who scrolls, for as long as this movement lasts: found out once. */
  private by: 'unknown' | 'asked' | 'computer' | 'nobody' = 'unknown'
  private askedAt = 0
  private wanted = false
  private movedAt = -Infinity
  private sentAt = -Infinity

  constructor(private target: ScrollTarget) {}

  /** The person moved this far; negative is up. `flush` then does it, once a frame. */
  move(pixels: number, now: number) {
    if (now - this.movedAt > PAUSE_MS) {
      this.pixels = 0
      if (this.by !== 'asked' || now - this.askedAt > ANSWER_MS) this.by = 'unknown'
    }
    this.movedAt = now
    this.pixels += pixels
  }

  /** True when there is more to do on the next frame. */
  flush(now: number): boolean {
    const { target } = this
    if (target.history.isOpen()) {
      // At the bottom the live terminal is back: what is over it stands still.
      if (target.history.move(this.take())) {
        target.history.close()
        // The rest of the glide has nowhere to go.
        this.by = 'nobody'
        this.wanted = false
        this.pixels = 0
      }
      return false
    }
    if (target.takesMouse()) {
      const rows = this.take()
      if (rows) target.turnWheel(Math.max(-STEPS_MAX, Math.min(STEPS_MAX, rows)))
      return false
    }
    if (this.by === 'nobody') {
      // At the bottom already, or nothing to see. Turning back up after a glide down is new.
      if (this.pixels > 0 || this.wanted) this.pixels = 0
      else this.by = 'unknown'
    }
    if (this.by === 'asked' || Math.abs(this.pixels) < this.row()) return false
    if (this.by === 'unknown' && target.hasHistory()) {
      this.by = 'asked'
      this.askedAt = now
      this.wanted = this.pixels < 0
      target.ask(this.wanted)
      return false
    }
    if (now - this.sentAt < REMOTE_MS) return true
    const rows = this.take()
    if (rows) {
      this.sentAt = now
      target.scrollThere(Math.max(-200, Math.min(200, rows)))
    }
    return false
  }

  /**
   * What came of asking: the computer scrolls, the history is on screen, there is nothing to scroll
   * through, or it could not be had, and then the computer scrolls as it did before all this.
   */
  answered(who: 'computer' | 'history' | 'nothing' | 'failed') {
    if (this.by !== 'asked') return
    if (who === 'history') this.by = 'unknown'
    else if (who === 'computer' || (who === 'failed' && this.wanted)) this.by = 'computer'
    else {
      // Turned back up while asking about going down: ask again, for the history this time.
      this.by = !this.wanted && this.pixels < 0 ? 'unknown' : 'nobody'
      if (this.by === 'nobody') this.pixels = 0
    }
  }

  /** Whole rows of what was moved; the rest counts towards the next. */
  private row = () => this.target.rowHeight() || 17
  private take(): number {
    const height = this.row()
    const rows = Math.trunc(this.pixels / height)
    this.pixels -= rows * height
    return rows
  }
}

/** How far a finger's flick still glides, frame by frame, in pixels. */
export function glide(speed: number, ms: number): { pixels: number; speed: number } | null {
  const next = speed * 0.996 ** ms
  return Math.abs(next) < 0.03 ? null : { pixels: ((speed + next) / 2) * ms, speed: next }
}

/** The history as the computer sent it, ready to write: the last line is the screen's last. */
export async function unpackHistory(data: string): Promise<string> {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
  return (await new Response(plain).text()).replace(/\n$/, '').replaceAll('\n', '\r\n')
}

/** What xterm sends by itself, in answer to the program: not the person typing. */
export const isReply = (data: string): boolean =>
  // eslint-disable-next-line no-control-regex
  /^\u001b(\[[IO]$|\[[?>]?[\d;]*[cRnyt]$|\[\?[\d;]*\$y$|[\]P])/.test(data)

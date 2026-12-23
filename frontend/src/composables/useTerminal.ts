import { TERMINAL_CLOSE, TERMINAL_HISTORY_LINES, terminalHistoryAnswer } from '@hangar/shared'
import type { TerminalFeature, TerminalHistoryAnswer, TerminalMessage } from '@hangar/shared'
import type { FitAddon } from '@xterm/addon-fit'
import type { Terminal } from '@xterm/xterm'
import { onBeforeUnmount, type Ref, ref, shallowRef } from 'vue'
import { sendFile } from '../lib/terminal-files.ts'
import { glide, isReply, Scroller, unpackHistory } from '../lib/terminal-scroll.ts'
import {
  closedBecause,
  ctrlOf,
  osc52Text,
  retryDelay,
  screenText,
  terminalKey,
  terminalUrl,
  wheelPixels,
} from '../lib/terminal.ts'
import { terminal as colors } from '../theme/tokens.ts'

/** What the history has to share with the live terminal for its text to sit in the same places. */
const lookOf = ({ options: o }: Terminal) => ({
  fontFamily: o.fontFamily,
  fontSize: o.fontSize,
  theme: o.theme,
  macOptionClickForcesSelection: true,
})

export type TerminalState = 'loading' | 'connecting' | 'open' | 'closed'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

/**
 * One terminal on the page: xterm.js, and the WebSocket to the session it shows (D91, D99). The
 * session lives in tmux on the computer, so connecting to another one, or closing, stops nothing.
 */
export function useTerminal(options: {
  box: Ref<HTMLElement | null>
  target: () => { computer: string; session: string }
  can: (feature: TerminalFeature) => boolean
  /** The session itself ended, as after `exit`. */
  onEnded: (session: string) => void
  /** Keys the page answers rather than the program. */
  onKey: (key: 'copy' | 'paste-image' | 'new-tab') => void
}) {
  const state = ref<TerminalState>('loading')
  const notice = ref<string | null>(null)
  const canRetry = ref(true)
  /** The on-screen Ctrl key: the next character is sent as Ctrl and it. */
  const ctrl = ref(false)
  /** A program's copy, when the browser wants a tap before it writes to the clipboard. */
  const waiting = ref<string | null>(null)

  const term = shallowRef<Terminal | null>(null)
  let fitter: FitAddon | null = null
  let socket: WebSocket | null = null
  let attempt = 0
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let resizeObserver: ResizeObserver | null = null
  let leaving = false
  const encoder = new TextEncoder()

  const isOpen = () => socket?.readyState === WebSocket.OPEN
  function send(data: string) {
    if (isOpen()) socket!.send(encoder.encode(data))
  }
  function say(message: TerminalMessage) {
    if (isOpen()) socket!.send(JSON.stringify(message))
  }

  async function start() {
    const [{ Terminal }, { FitAddon }] = await Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/xterm/css/xterm.css'),
    ])
    const box = options.box.value
    if (leaving || !box) return
    const style = getComputedStyle(document.documentElement)
    const made = new Terminal({
      cursorBlink: true,
      fontFamily: style.getPropertyValue('--hg-mono').trim() || 'monospace',
      fontSize: window.innerWidth < 600 ? 12 : 14,
      scrollback: 5000,
      allowProposedApi: false,
      // Claude Code and other full-screen programs take the mouse; Option-drag on a Mac (Shift-drag
      // elsewhere) still selects text in the browser.
      macOptionClickForcesSelection: true,
      theme: {
        background: style.getPropertyValue('--hg-console').trim() || '#0b1220',
        foreground: style.getPropertyValue('--hg-console-ink').trim() || colors.white,
        cursor: colors.accent,
        selectionBackground: `${colors.accent}55`,
        black: colors.black,
        red: colors.red,
        green: colors.green,
        yellow: colors.yellow,
        blue: colors.blue,
        magenta: colors.magenta,
        cyan: colors.cyan,
        white: colors.white,
      },
    })
    fitter = new FitAddon()
    made.loadAddon(fitter)
    made.open(box)
    fitter.fit()

    // Copies made inside the session (tmux copy mode, Claude Code's /copy) arrive as OSC 52.
    made.parser.registerOscHandler(52, (data) => {
      const text = osc52Text(data)
      if (text) void fromProgram(text)
      return true
    })
    made.attachCustomKeyEventHandler((event) => onKey(made, event))
    made.onData((data) => {
      if (isReply(data)) send(data)
      else type(data)
    })
    // Mouse reports in the oldest encoding, which are bytes and not text.
    made.onBinary((data) => {
      if (isOpen()) socket!.send(Uint8Array.from(data, (c) => c.charCodeAt(0)))
    })
    made.onResize(({ cols, rows }) => {
      past?.view.resize(cols, rows)
      say({ type: 'resize', cols, rows })
    })
    scrolling(made, box)
    resizeObserver = new ResizeObserver(() => fitter?.fit())
    resizeObserver.observe(box)
    term.value = made
    connect()
  }

  /** Keys the page or the terminal window handles; true leaves the key to xterm. */
  function onKey(on: Terminal, event: KeyboardEvent): boolean {
    const key = terminalKey(event, { mac: isMac, selected: on.hasSelection() })
    if (!key) return true
    // The browser then pastes by itself, which needs no permission.
    if (key === 'paste') return false
    event.preventDefault()
    if (key === 'newline') {
      if (event.type === 'keydown') type('\u001b\r')
    } else options.onKey(key)
    return false
  }

  /** The person typed: back to the bottom, and on to the program. */
  function type(data: string) {
    closePast()
    if (ctrl.value && data.length === 1) {
      ctrl.value = false
      data = ctrlOf(data) ?? data
    }
    send(data)
  }

  // The session's history (D106): a second terminal over the live one, there only while the person
  // is scrolled up, so that moving through it is the browser's own work and never waits.
  let past: { view: Terminal; element: HTMLElement } | null = null
  function closePast() {
    if (!past) return
    const { view, element } = past
    past = null
    view.dispose()
    element.remove()
    term.value?.focus()
  }

  async function openPast(data: string) {
    const live = term.value
    const box = options.box.value
    if (!live || !box) return
    const from = socket
    const text = await unpackHistory(data)
    const { Terminal } = await import('@xterm/xterm')
    // Another session, or a program took over meanwhile.
    if (leaving || past || socket !== from) return
    const element = document.createElement('div')
    Object.assign(element.style, {
      position: 'absolute',
      inset: '0',
      zIndex: '1',
      background: live.options.theme?.background ?? '',
    })
    const view = new Terminal({
      ...lookOf(live),
      cols: live.cols,
      rows: live.rows,
      scrollback: TERMINAL_HISTORY_LINES,
      cursorInactiveStyle: 'none',
    })
    // Opened before it is written: xterm shows what was there already from its top.
    element.style.visibility = 'hidden'
    box.append(element)
    view.open(element)
    await new Promise<void>((done) => view.write(`${text}\u001b[?25l`, done))
    const empty = view.buffer.active.baseY === 0
    if (empty) scroller?.answered('nothing')
    if (empty || leaving || past || socket !== from) {
      view.dispose()
      return element.remove()
    }
    element.style.visibility = ''
    past = { view, element }
    // Typing goes to the program, so back to it first, as in any terminal.
    view.attachCustomKeyEventHandler((event) => onKey(view, event))
    view.onData((typed) => type(typed))
    element.addEventListener(
      'paste',
      (event) => {
        const pasted = event.clipboardData?.getData('text/plain')
        event.preventDefault()
        event.stopPropagation()
        closePast()
        if (pasted) live.paste(pasted)
      },
      { capture: true },
    )
    element.addEventListener('mouseup', () => {
      if (!view.hasSelection()) live.focus()
    })
    scroller?.answered('history')
  }

  let scroller: Scroller | null = null
  let frame = 0
  /** Moves once a frame, however many events the movement came in. */
  function moveSoon() {
    frame ||= requestAnimationFrame((now) => {
      frame = 0
      if (scroller?.flush(now)) moveSoon()
    })
  }

  /** The wheel, a trackpad or a finger moves through what the session printed before. */
  function scrolling(made: Terminal, box: HTMLElement) {
    const rowHeight = () =>
      (box.querySelector('.xterm-screen')?.clientHeight ?? 0) / made.rows || 17
    let at = { clientX: 0, clientY: 0 }
    let turning = false
    scroller = new Scroller({
      rowHeight,
      takesMouse: () => made.modes.mouseTrackingMode !== 'none',
      hasHistory: () => options.can('history'),
      turnWheel(rows) {
        // xterm turns a trackpad's small movements into almost nothing, and gives a program one
        // step an event however far it went. An event a row, in lines, comes through as it is.
        const screen = box.querySelector('.xterm-screen')
        turning = true
        for (let i = 0; i < Math.abs(rows); i++) {
          screen?.dispatchEvent(
            new WheelEvent('wheel', {
              ...at,
              deltaY: Math.sign(rows),
              deltaMode: WheelEvent.DOM_DELTA_LINE,
              bubbles: true,
              cancelable: true,
            }),
          )
        }
        turning = false
      },
      scrollThere: (lines) => say({ type: 'scroll', lines }),
      ask: (wanted) => say({ type: 'history', lines: wanted ? TERMINAL_HISTORY_LINES : 0 }),
      history: {
        isOpen: () => past !== null,
        move(rows) {
          past?.view.scrollLines(rows)
          const buffer = past?.view.buffer.active
          return !buffer || buffer.viewportY >= buffer.baseY
        },
        close: closePast,
      },
    })
    const moved = (pixels: number, where: { clientX: number; clientY: number }) => {
      at = { clientX: where.clientX, clientY: where.clientY }
      scroller!.move(pixels, performance.now())
      moveSoon()
    }

    box.addEventListener(
      'wheel',
      (event) => {
        // Ctrl is the browser's zoom, a pinch included, and sideways is nobody's.
        if (turning || event.ctrlKey || event.metaKey || !event.deltaY) return
        if (made.modes.mouseTrackingMode === 'none' && !options.can('scroll')) return
        event.preventDefault()
        event.stopPropagation()
        moved(wheelPixels(event, rowHeight(), made.rows), event)
      },
      { capture: true, passive: false },
    )

    let last: { y: number; time: number } | null = null
    let moving = false
    let speed = 0
    let gliding = 0
    box.addEventListener(
      'touchstart',
      (event) => {
        cancelAnimationFrame(gliding)
        const touch = event.touches.length === 1 ? event.touches[0]! : null
        last = touch && { y: touch.clientY, time: event.timeStamp }
        moving = false
        speed = 0
      },
      { passive: true },
    )
    box.addEventListener(
      'touchmove',
      (event) => {
        const touch = event.touches[0]
        if (!last || !touch) return
        const pixels = last.y - touch.clientY
        if (!moving && Math.abs(pixels) < 8) return
        moving = true
        event.preventDefault()
        const ms = Math.max(1, event.timeStamp - last.time)
        speed = speed * 0.4 + (pixels / ms) * 0.6
        moved(pixels, touch)
        last = { y: touch.clientY, time: event.timeStamp }
      },
      { passive: false },
    )
    // A flick glides on, as everywhere else on a phone.
    box.addEventListener(
      'touchend',
      (event) => {
        if (!moving || !last || event.timeStamp - last.time > 60) return
        let before = performance.now()
        const step = (now: number) => {
          const next = glide(speed, Math.max(0, now - before))
          before = now
          if (!next || leaving) return
          speed = next.speed
          moved(next.pixels, at)
          gliding = requestAnimationFrame(step)
        }
        gliding = requestAnimationFrame(step)
      },
      { passive: true },
    )
  }

  async function onHistory(answer: TerminalHistoryAnswer) {
    if (answer.own) scroller?.answered('computer')
    else if (!answer.data) scroller?.answered('failed')
    else await openPast(answer.data).catch(() => scroller?.answered('failed'))
    moveSoon()
  }

  function connect() {
    if (!term.value || leaving) return
    if (retryTimer) clearTimeout(retryTimer)
    retryTimer = null
    closePast()
    socket?.close()
    state.value = 'connecting'
    notice.value = null
    const { computer, session } = options.target()
    const { cols, rows } = term.value
    const opened = new WebSocket(terminalUrl(location, computer, session, cols, rows))
    opened.binaryType = 'arraybuffer'
    socket = opened
    opened.onopen = () => {
      if (socket !== opened) return
      state.value = 'open'
      attempt = 0
      term.value?.focus()
    }
    opened.onmessage = (event) => {
      if (socket !== opened) return
      if (event.data instanceof ArrayBuffer) {
        term.value?.write(new Uint8Array(event.data))
        return
      }
      const answer = terminalHistoryAnswer.safeParse(JSON.parse(String(event.data)))
      if (answer.success) void onHistory(answer.data)
    }
    opened.onclose = (event) => {
      if (socket !== opened || leaving) return
      socket = null
      const why = closedBecause(event.code, event.reason)
      state.value = 'closed'
      canRetry.value = why.retry
      notice.value = why.message
      if (why.auto) retryTimer = setTimeout(connect, retryDelay(attempt++))
      else if (event.code === TERMINAL_CLOSE.ended) options.onEnded(session)
    }
  }

  /** Shows the session `target` names now, from a clean screen. */
  function reconnect() {
    attempt = 0
    waiting.value = null
    term.value?.reset()
    connect()
  }

  async function fromProgram(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      waiting.value = null
    } catch {
      waiting.value = text
    }
  }

  /** Sends a file to the computer and gives its path there. */
  function upload(file: File, onProgress: (part: number) => void): Promise<string> {
    if (!isOpen()) return Promise.reject(new Error('The terminal is not connected right now.'))
    return sendFile(socket!, file, onProgress)
  }

  /** The screen as plain text. */
  function text(): string {
    const buffer = (past?.view ?? term.value)?.buffer.active
    const rows: string[] = []
    for (let i = 0; i < (buffer?.length ?? 0); i++) {
      rows.push(buffer!.getLine(i)?.translateToString(true) ?? '')
    }
    return screenText(rows)
  }

  onBeforeUnmount(() => {
    leaving = true
    cancelAnimationFrame(frame)
    closePast()
    if (retryTimer) clearTimeout(retryTimer)
    resizeObserver?.disconnect()
    socket?.close(1000)
    term.value?.dispose()
  })

  return {
    state,
    notice,
    canRetry,
    ctrl,
    waiting,
    start,
    reconnect,
    send: type,
    upload,
    text,
    // The terminal's own paste lets the shell hold several lines instead of running them at once.
    paste(value: string) {
      closePast()
      term.value?.paste(value)
    },
    selection: () => past?.view.getSelection() || term.value?.getSelection() || '',
    clearSelection() {
      past?.view.clearSelection()
      term.value?.clearSelection()
    },
    focus: () => (past?.view ?? term.value)?.focus(),
  }
}

import { TERMINAL_CLOSE } from '@hangar/shared'
import type { TerminalFeature, TerminalMessage } from '@hangar/shared'
import type { FitAddon } from '@xterm/addon-fit'
import type { Terminal } from '@xterm/xterm'
import { onBeforeUnmount, type Ref, ref, shallowRef } from 'vue'
import { sendFile } from '../lib/terminal-files.ts'
import {
  closedBecause,
  ctrlOf,
  osc52Text,
  retryDelay,
  screenText,
  terminalKey,
  terminalUrl,
  wheelLines,
} from '../lib/terminal.ts'
import { terminal as colors } from '../theme/tokens.ts'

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
    made.attachCustomKeyEventHandler((event) => {
      const key = terminalKey(event, { mac: isMac, selected: made.hasSelection() })
      if (!key) return true
      // The browser then pastes by itself, which needs no permission.
      if (key === 'paste') return false
      event.preventDefault()
      if (key === 'newline') {
        if (event.type === 'keydown') send('\u001b\r')
      } else options.onKey(key)
      return false
    })
    made.onData((data) => {
      if (ctrl.value && data.length === 1) {
        ctrl.value = false
        data = ctrlOf(data) ?? data
      }
      send(data)
    })
    made.onResize(({ cols, rows }) => say({ type: 'resize', cols, rows }))
    scrolling(made, box)
    resizeObserver = new ResizeObserver(() => fitter?.fit())
    resizeObserver.observe(box)
    term.value = made
    connect()
  }

  /**
   * The wheel, a trackpad or a finger moves through what the session printed before. That history is
   * tmux's, on the computer, so the movement goes there. A program that takes the mouse gets it.
   */
  function scrolling(made: Terminal, box: HTMLElement) {
    let lines = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    made.attachCustomWheelEventHandler((event) => {
      if (made.modes.mouseTrackingMode !== 'none' || !options.can('scroll')) return true
      event.preventDefault()
      const height = box.querySelector('.xterm-screen')?.clientHeight ?? 0
      lines += wheelLines(event, height / made.rows, made.rows)
      timer ??= setTimeout(() => {
        timer = null
        const whole = Math.trunc(lines)
        lines -= whole
        if (whole) say({ type: 'scroll', lines: Math.max(-200, Math.min(200, whole)) })
      }, 30)
      return false
    })

    let last: number | null = null
    let moving = false
    box.addEventListener(
      'touchstart',
      (event) => {
        last = event.touches.length === 1 ? event.touches[0]!.clientY : null
        moving = false
      },
      { passive: true },
    )
    box.addEventListener(
      'touchmove',
      (event) => {
        const touch = event.touches[0]
        if (last === null || !touch) return
        if (!moving && Math.abs(touch.clientY - last) < 8) return
        moving = true
        event.preventDefault()
        made.element?.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: last - touch.clientY,
            clientX: touch.clientX,
            clientY: touch.clientY,
            bubbles: true,
            cancelable: true,
          }),
        )
        last = touch.clientY
      },
      { passive: false },
    )
  }

  function connect() {
    if (!term.value || leaving) return
    if (retryTimer) clearTimeout(retryTimer)
    retryTimer = null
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
      if (event.data instanceof ArrayBuffer) term.value?.write(new Uint8Array(event.data))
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
    const buffer = term.value?.buffer.active
    const rows: string[] = []
    for (let i = 0; i < (buffer?.length ?? 0); i++) {
      rows.push(buffer!.getLine(i)?.translateToString(true) ?? '')
    }
    return screenText(rows)
  }

  onBeforeUnmount(() => {
    leaving = true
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
    send,
    upload,
    text,
    // The terminal's own paste lets the shell hold several lines instead of running them at once.
    paste: (value: string) => term.value?.paste(value),
    selection: () => term.value?.getSelection() ?? '',
    clearSelection: () => term.value?.clearSelection(),
    focus: () => term.value?.focus(),
  }
}

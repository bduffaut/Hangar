import { TERMINAL_CLOSE } from '@hangar/shared'

// The browser end of a terminal on an added computer (D91). Hangar relays the bytes to the
// computer's terminal agent, which runs each session in tmux there.

/** Where the terminal's WebSocket opens, on the page's own host so the session cookie goes along. */
export function terminalUrl(
  location: Pick<Location, 'protocol' | 'host'>,
  id: string,
  session: string,
  cols: number,
  rows: number,
): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  const query = new URLSearchParams({ session, cols: String(cols), rows: String(rows) })
  return `${scheme}://${location.host}/api/m/cluster/computers/${encodeURIComponent(id)}/terminal?${query}`
}

export interface TerminalClosed {
  /** What to tell the person. */
  message: string
  /** Opening it again could work without anything changing first. */
  retry: boolean
  /** Try again by itself, as after a phone loses signal for a moment. */
  auto: boolean
}

/** What a closed terminal means, from its close code. Hangar's own reasons are already plain. */
export function closedBecause(code: number, reason: string): TerminalClosed {
  switch (code) {
    case TERMINAL_CLOSE.ended:
      return {
        message: reason || 'The session ended. Open it again to start a new one.',
        retry: true,
        auto: false,
      }
    case TERMINAL_CLOSE.forbidden:
      return { message: reason || 'Sign in again to use the terminal.', retry: false, auto: false }
    case TERMINAL_CLOSE.notPrivate:
    case TERMINAL_CLOSE.notFound:
    case TERMINAL_CLOSE.off:
      return { message: reason || 'The terminal is not available here.', retry: false, auto: false }
    case TERMINAL_CLOSE.offline:
      return {
        message:
          reason ||
          'That computer is not connected to Hangar right now. Hangar tries again every few seconds.',
        retry: true,
        auto: true,
      }
    case TERMINAL_CLOSE.lost:
      return {
        message: 'The computer reconnected to Hangar. Reconnecting…',
        retry: true,
        auto: true,
      }
    case 1000:
      return { message: 'The terminal closed.', retry: true, auto: false }
    default:
      return {
        message: 'The connection dropped. Your session keeps running on the computer.',
        retry: true,
        auto: true,
      }
  }
}

/** The byte Ctrl and a key send, like Ctrl+C. Null for a key that has none. */
export function ctrlOf(key: string): string | null {
  if (key.length !== 1) return null
  const code = key.toUpperCase().charCodeAt(0)
  if (code >= 64 && code <= 95) return String.fromCharCode(code - 64)
  if (key === ' ') return '\u0000'
  if (key === '?') return '\u007f'
  return null
}

/** The keys a phone keyboard lacks, as the bytes a terminal expects. */
export const EXTRA_KEYS = [
  { label: 'Esc', send: '\u001b' },
  { label: 'Tab', send: '\t' },
  { label: '↑', send: '\u001b[A' },
  { label: '↓', send: '\u001b[B' },
  { label: '←', send: '\u001b[D' },
  { label: '→', send: '\u001b[C' },
  { label: '~', send: '~' },
  { label: '|', send: '|' },
  { label: '/', send: '/' },
  { label: '-', send: '-' },
] as const

/** Waits between tries after a dropped connection: 1, 2, 4, 8 and then 10 seconds. */
export const retryDelay = (attempt: number) => Math.min(10_000, 1000 * 2 ** attempt)

/**
 * The text a program asked to put on the clipboard with OSC 52 (`ESC ] 52 ; c ; base64 BEL`), as
 * tmux sends after a copy in copy mode, or Claude Code after `/copy`. xterm hands over what follows
 * `52;`. Null for a query (`?`) or anything that is not base64 text.
 */
export function osc52Text(data: string): string | null {
  const at = data.indexOf(';')
  if (at < 0) return null
  const payload = data.slice(at + 1)
  if (!payload || payload === '?' || !/^[A-Za-z0-9+/=\s]*$/.test(payload)) return null
  try {
    const bytes = Uint8Array.from(atob(payload.replace(/\s/g, '')), (c) => c.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** A name for one more session: `shell-2`, `shell-3` and so on, the first that is free. */
export function nextSessionName(taken: readonly string[]): string {
  if (!taken.length) return 'main'
  const used = new Set(taken)
  for (let n = 2; ; n++) {
    const name = `shell-${n}`
    if (!used.has(name)) return name
  }
}

/** The session one click opens: `main`, or else the first there is, so it is what was running. */
export const homeSession = (names: readonly string[]): string =>
  names.includes('main') ? 'main' : (names[0] ?? 'main')

/** The tab to show once `closing` is gone: the one to its right, or else to its left. */
export function tabAfter(names: readonly string[], closing: string): string | null {
  const at = names.indexOf(closing)
  const left = names.filter((n) => n !== closing)
  return left[Math.min(Math.max(at, 0), left.length - 1)] ?? null
}

export type TerminalKey = 'copy' | 'paste' | 'paste-image' | 'newline' | 'new-tab'

/**
 * The keys a terminal window handles itself, as native ones do; everything else is for the program.
 * On a Mac ⌘C and ⌘V are the browser's own copy and paste, so only what differs is here.
 */
export function terminalKey(
  event: Pick<
    KeyboardEvent,
    'type' | 'ctrlKey' | 'shiftKey' | 'metaKey' | 'altKey' | 'key' | 'code'
  >,
  { mac, selected }: { mac: boolean; selected: boolean },
): TerminalKey | null {
  if (event.metaKey || event.altKey) return null
  // Claude Code and other prompts take a new line from Shift+Enter; a plain terminal cannot tell it
  // from Enter. The keypress that follows counts too, or the browser would still send Enter.
  if (event.key === 'Enter' && event.shiftKey && !event.ctrlKey) return 'newline'
  if (event.type !== 'keydown' || !event.ctrlKey) return null
  const key = event.key.toLowerCase()
  if (event.shiftKey) {
    if (event.code === 'Backquote') return 'new-tab'
    return key === 'c' ? 'copy' : key === 'v' ? 'paste' : null
  }
  // Claude Code pastes a picture with Ctrl+V on a Mac, where ⌘V is for text.
  if (key === 'v') return mac ? 'paste-image' : 'paste'
  // As in Windows Terminal: Ctrl+C copies what is selected, and stops the program otherwise.
  return key === 'c' && !mac && selected ? 'copy' : null
}

/** Lines a wheel or trackpad movement is worth, with a fraction kept for the next one. */
export function wheelLines(
  event: Pick<WheelEvent, 'deltaY' | 'deltaMode'>,
  rowHeight: number,
  rows: number,
): number {
  if (event.deltaMode === 1) return event.deltaY
  if (event.deltaMode === 2) return event.deltaY * rows
  return event.deltaY / (rowHeight || 17)
}

/** A terminal screen as plain text, one row a line, without the blank rows at the end. */
export function screenText(rows: readonly string[]): string {
  const lines = rows.map((r) => r.replace(/\s+$/, ''))
  while (lines.length && !lines[lines.length - 1]) lines.pop()
  return lines.join('\n')
}

/**
 * Puts the newest terminal agent on the computer, from the computer. The tmux sessions are not the
 * agent's to stop (`KillMode=process`), so whatever runs in them keeps running. The file is whole
 * before it replaces the old one.
 */
export const updateAgentCommand = (origin: string) =>
  `f=$(mktemp) && curl -fsSL ${origin}/api/m/cluster/files/terminal.py -o "$f" && ` +
  'sudo install -m 644 "$f" /opt/hangar-charter/terminal.py && sudo systemctl restart hangar-terminal'

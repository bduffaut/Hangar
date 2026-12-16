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

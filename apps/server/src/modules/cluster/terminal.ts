// Terminals on added computers (D91). A computer's terminal agent (installer/charter/terminal.py)
// keeps one WebSocket open to core; each browser terminal is a WebSocket to core, and core passes
// bytes between the two. Sessions are tmux sessions of the person who set the computer up, so a
// closed tab or a dropped phone connection leaves the work running, and the next tab picks it up.
import {
  type ComputerView,
  KEPT_STATES,
  type KeptSession,
  TERMINAL_CLOSE,
  TERMINAL_FEATURES,
  type TerminalFeature,
  terminalFileAnswer,
  terminalMessage,
} from '@hangar/shared'
import type { WebSocketConnection } from '../../http/websocket.ts'

type TerminalView = ComputerView['terminal']
type SessionView = TerminalView['sessions'][number]
type KeptStatus = {
  name: string
  state: (typeof KEPT_STATES)[number]
  restarts: number
  startedAt: string | null
}

/** A slow browser pauses the computer's output above this, and resumes it below the low mark. */
const HIGH_WATER = 1024 * 1024
const LOW_WATER = 256 * 1024
/** Each computer's agent holds at most this many open terminals. */
export const MAX_CHANNELS = 16

interface Channel {
  id: number
  session: string
  browser: WebSocketConnection
  paused: boolean
}

interface Link {
  agent: WebSocketConnection
  channels: Map<number, Channel>
  sessions: SessionView[]
  kept: KeptStatus[]
  features: TerminalFeature[]
  nextChannel: number
}

/** The two-byte channel number that starts every data message between core and an agent. */
export function withChannel(channel: number, data: Buffer): Buffer {
  const header = Buffer.alloc(2)
  header.writeUInt16BE(channel, 0)
  return Buffer.concat([header, data])
}

const SESSION = /^[a-z0-9][a-z0-9-]{0,30}$/

/** What an agent says about its sessions, kept only when it is the shape expected. */
function readSessions(value: unknown): Pick<Link, 'sessions' | 'kept' | 'features'> | null {
  if (!value || typeof value !== 'object') return null
  const { sessions, kept, features } = value as Record<string, unknown>
  if (!Array.isArray(sessions) || !Array.isArray(kept)) return null
  const text = (v: unknown) => (typeof v === 'string' && v.length <= 40 ? v : null)
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
  return {
    // An agent from before these existed says nothing about them.
    features: TERMINAL_FEATURES.filter((f) => Array.isArray(features) && features.includes(f)),
    sessions: sessions.slice(0, 50).flatMap((s: Record<string, unknown>) => {
      const name = text(s?.name)
      return name && SESSION.test(name)
        ? [
            {
              name,
              attached: count(s.attached),
              createdAt: text(s.createdAt),
              running: text(s.running),
            },
          ]
        : []
    }),
    kept: kept.slice(0, 8).flatMap((k: Record<string, unknown>) => {
      const name = text(k?.name)
      const state = (KEPT_STATES as readonly unknown[]).includes(k?.state)
        ? (k.state as KeptStatus['state'])
        : 'unknown'
      return name
        ? [{ name, state, restarts: count(k.restarts), startedAt: text(k.startedAt) }]
        : []
    }),
  }
}

export interface TerminalLog {
  info(details: object, message: string): void
  warn(details: object, message: string): void
}

export class Terminals {
  private links = new Map<string, Link>()

  constructor(private log: TerminalLog) {}

  useLog(log: TerminalLog) {
    this.log = log
  }

  connected(computerId: string): boolean {
    return this.links.has(computerId)
  }

  /** What the Computers page shows about a computer's terminal. */
  view(computerId: string, enabled: boolean, kept: KeptSession[]): TerminalView {
    const link = this.links.get(computerId)
    return {
      enabled,
      connected: !!link,
      features: link?.features ?? [],
      sessions: link?.sessions ?? [],
      kept: kept.map((k) => {
        const status = link?.kept.find((s) => s.name === k.name)
        return {
          ...k,
          state: status?.state ?? 'unknown',
          restarts: status?.restarts ?? 0,
          startedAt: status?.startedAt ?? null,
        }
      }),
    }
  }

  /** A computer's agent connected. A newer connection replaces an older one. */
  attachAgent(computerId: string, agent: WebSocketConnection, kept: KeptSession[]) {
    this.detach(
      computerId,
      TERMINAL_CLOSE.lost,
      'The computer reconnected. Open the terminal again.',
    )
    const link: Link = {
      agent,
      channels: new Map(),
      sessions: [],
      kept: [],
      features: [],
      nextChannel: 1,
    }
    this.links.set(computerId, link)
    this.log.info({ computerId }, 'A computer’s terminal agent connected')
    agent.send(JSON.stringify({ type: 'kept', kept }))

    agent.onMessage((data, binary) => {
      if (binary) {
        if (data.length < 2) return
        const channel = link.channels.get(data.readUInt16BE(0))
        if (!channel) return
        channel.browser.send(data.subarray(2))
        this.throttle(link, channel)
        return
      }
      let message: { type?: unknown; channel?: unknown; reason?: unknown }
      try {
        message = JSON.parse(data.toString()) as typeof message
      } catch {
        return
      }
      if (message.type === 'sessions') {
        const read = readSessions(message)
        if (read) Object.assign(link, read)
      } else if (message.type === 'closed' && typeof message.channel === 'number') {
        const channel = link.channels.get(message.channel)
        if (!channel) return
        link.channels.delete(channel.id)
        const reason =
          typeof message.reason === 'string' && message.reason
            ? message.reason.slice(0, 100)
            : 'The session ended.'
        channel.browser.close(TERMINAL_CLOSE.ended, reason)
      } else if (message.type === 'file' && typeof message.channel === 'number') {
        const answer = terminalFileAnswer.safeParse(message)
        if (answer.success) {
          link.channels.get(message.channel)?.browser.send(JSON.stringify(answer.data))
        }
      }
    })
    agent.onClose(() => {
      // Only the link this connection made: a newer one may have replaced it already.
      if (this.links.get(computerId) === link) {
        this.detach(computerId, TERMINAL_CLOSE.lost, 'The computer went offline.')
      }
    })
  }

  /** Opens a terminal in a browser. Returns why not when it cannot. */
  open(
    computerId: string,
    browser: WebSocketConnection,
    request: { session: string; cols: number; rows: number },
  ): boolean {
    const link = this.links.get(computerId)
    if (!link) {
      browser.close(
        TERMINAL_CLOSE.offline,
        'The computer is not connected. Check that it is on and online.',
      )
      return false
    }
    if (link.channels.size >= MAX_CHANNELS) {
      browser.close(TERMINAL_CLOSE.offline, 'Too many terminals are open. Close one first.')
      return false
    }
    let id = link.nextChannel
    while (link.channels.has(id)) id = (id % 65535) + 1
    link.nextChannel = (id % 65535) + 1
    const channel: Channel = { id, session: request.session, browser, paused: false }
    link.channels.set(id, channel)
    link.agent.send(JSON.stringify({ type: 'open', channel: id, ...request }))

    browser.onMessage((data, binary) => {
      if (link.channels.get(id) !== channel) return
      if (binary) {
        link.agent.send(withChannel(id, data))
        return
      }
      let read: unknown
      try {
        read = JSON.parse(data.toString())
      } catch {
        return
      }
      // Only the messages this knows, and only their own fields, reach the computer.
      const message = terminalMessage.safeParse(read)
      if (message.success) link.agent.send(JSON.stringify({ ...message.data, channel: id }))
    })
    browser.onClose(() => {
      if (link.channels.get(id) !== channel) return
      link.channels.delete(id)
      link.agent.send(JSON.stringify({ type: 'close', channel: id }))
    })
    return true
  }

  /** Tells the computer how many programs to keep running, after a change in the dashboard. */
  setKept(computerId: string, kept: KeptSession[], stop: KeptSession[] = []) {
    const names = stop.map((k) => k.name)
    this.links.get(computerId)?.agent.send(JSON.stringify({ type: 'kept', kept, stop: names }))
  }

  /** Ends a tmux session on the computer, with everything running in it. */
  endSession(computerId: string, session: string): boolean {
    const link = this.links.get(computerId)
    if (!link) return false
    link.agent.send(JSON.stringify({ type: 'end', session }))
    link.sessions = link.sessions.filter((s) => s.name !== session)
    return true
  }

  /** Closes every open terminal of a computer, as when its terminal is switched off. */
  closeBrowsers(computerId: string, code: number, reason: string) {
    const link = this.links.get(computerId)
    if (!link) return
    for (const channel of [...link.channels.values()]) {
      link.channels.delete(channel.id)
      link.agent.send(JSON.stringify({ type: 'close', channel: channel.id }))
      channel.browser.close(code, reason)
    }
  }

  /** Forgets a computer and closes its connections, as when it is removed. */
  detach(computerId: string, code: number, reason: string) {
    const link = this.links.get(computerId)
    if (!link) return
    this.links.delete(computerId)
    for (const channel of link.channels.values()) channel.browser.close(code, reason)
    link.channels.clear()
    link.agent.close(1000, 'Replaced')
  }

  /** Every connection, as on shutdown. */
  closeAll() {
    for (const id of [...this.links.keys()]) {
      this.detach(id, TERMINAL_CLOSE.lost, 'Hangar is restarting. Open the terminal again shortly.')
    }
  }

  /** Pauses the computer's output while the browser falls behind, and resumes it after. */
  private throttle(link: Link, channel: Channel) {
    if (channel.paused || channel.browser.buffered < HIGH_WATER) return
    channel.paused = true
    link.agent.send(JSON.stringify({ type: 'pause', channel: channel.id }))
    const check = setInterval(() => {
      if (channel.browser.closed || link.channels.get(channel.id) !== channel) {
        clearInterval(check)
        return
      }
      if (channel.browser.buffered > LOW_WATER) return
      clearInterval(check)
      channel.paused = false
      link.agent.send(JSON.stringify({ type: 'resume', channel: channel.id }))
    }, 100)
    check.unref()
  }
}

/** The one set of connections in core. */
export const terminals = new Terminals({ info: () => {}, warn: () => {} })

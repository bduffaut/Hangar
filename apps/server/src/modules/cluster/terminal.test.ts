import { TERMINAL_CLOSE } from '@hangar/shared'
import type { FastifyRequest } from 'fastify'
import { describe, expect, it } from 'vitest'
import { isTailscaleAddress, isTailscaleRequest } from '../../http/server.ts'
import type { WebSocketConnection } from '../../http/websocket.ts'
import { Terminals, withChannel } from './terminal.ts'

/** A connection that records what is sent to it and lets a test play the other end. */
function fake() {
  const sent: (string | Buffer)[] = []
  const onMessage: ((data: Buffer, binary: boolean) => void)[] = []
  const onClose: ((code: number, reason: string) => void)[] = []
  let closedWith: { code: number; reason: string } | null = null
  const ws: WebSocketConnection & { buffer: number } = {
    buffer: 0,
    send: (data) => void sent.push(data),
    close(code = 1000, reason = '') {
      if (closedWith) return
      closedWith = { code, reason }
      for (const listener of onClose) listener(code, reason)
    },
    get closed() {
      return closedWith !== null
    },
    get buffered() {
      return this.buffer
    },
    onMessage: (listener) => void onMessage.push(listener),
    onClose: (listener) => void onClose.push(listener),
  }
  return {
    ws,
    sent,
    json: () =>
      sent
        .filter((m) => typeof m === 'string')
        .map((m) => JSON.parse(m) as Record<string, unknown>),
    say: (data: string | Buffer) =>
      onMessage.forEach((l) =>
        l(typeof data === 'string' ? Buffer.from(data) : data, typeof data !== 'string'),
      ),
    hangUp: () => ws.close(1006),
    closedWith: () => closedWith,
  }
}

const quiet = { info: () => {}, warn: () => {} }
const kept = [{ name: 'claude', folder: '~', command: 'claude remote-control' }]

describe('terminals on a computer', () => {
  it('passes keystrokes and output between a browser and the computer', () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, kept)
    expect(agent.json()[0]).toEqual({ type: 'kept', kept })

    const browser = fake()
    expect(terminals.open('pc', browser.ws, { session: 'main', cols: 120, rows: 40 })).toBe(true)
    const open = agent.json().find((m) => m.type === 'open')!
    expect(open).toMatchObject({ session: 'main', cols: 120, rows: 40 })
    const channel = open.channel as number

    browser.say(Buffer.from('ls\r'))
    expect(agent.sent.at(-1)).toEqual(withChannel(channel, Buffer.from('ls\r')))

    agent.say(withChannel(channel, Buffer.from('hello\r\n')))
    expect(browser.sent.at(-1)).toEqual(Buffer.from('hello\r\n'))

    browser.say(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }))
    expect(agent.json().at(-1)).toEqual({ type: 'resize', channel, cols: 80, rows: 24 })

    browser.hangUp()
    expect(agent.json().at(-1)).toEqual({ type: 'close', channel })
  })

  it('passes scrolling and files on, and nothing it does not know', () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, [])
    const browser = fake()
    const other = fake()
    terminals.open('pc', browser.ws, { session: 'main', cols: 80, rows: 24 })
    terminals.open('pc', other.ws, { session: 'main', cols: 80, rows: 24 })
    const channel = agent.json().find((m) => m.type === 'open')!.channel

    browser.say(JSON.stringify({ type: 'scroll', lines: -3, channel: 9, extra: 1 }))
    expect(agent.json().at(-1)).toEqual({ type: 'scroll', lines: -3, channel })
    browser.say(JSON.stringify({ type: 'file-start', id: 1, name: 'a.png', size: 3 }))
    browser.say(JSON.stringify({ type: 'file-data', id: 1, data: 'AAAA' }))
    expect(agent.json().at(-1)).toEqual({ type: 'file-data', id: 1, data: 'AAAA', channel })

    const before = agent.sent.length
    browser.say(JSON.stringify({ type: 'end', session: 'main' }))
    browser.say(JSON.stringify({ type: 'kept', kept: [] }))
    browser.say(JSON.stringify({ type: 'scroll', lines: 1e9 }))
    browser.say(JSON.stringify({ type: 'file-start', id: 2, name: 'a', size: 1e12 }))
    browser.say('not json')
    expect(agent.sent).toHaveLength(before)

    agent.say(JSON.stringify({ type: 'file', channel, id: 1, received: 3, path: '/home/b/a.png' }))
    expect(browser.json()).toEqual([{ type: 'file', id: 1, received: 3, path: '/home/b/a.png' }])
    expect(other.sent).toEqual([])
  })

  it('knows what the computer’s agent can do, and what runs in a session', () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, [])
    const sessions = [{ name: 'main', attached: 0, createdAt: null, running: 'claude' }]
    // One from before there was anything to say.
    agent.say(JSON.stringify({ type: 'sessions', sessions: [{ name: 'main' }], kept: [] }))
    expect(terminals.view('pc', true, [])).toMatchObject({
      features: [],
      sessions: [{ running: null }],
    })
    agent.say(
      JSON.stringify({
        type: 'sessions',
        sessions,
        kept: [],
        features: ['files', 'fly', 'scroll'],
      }),
    )
    expect(terminals.view('pc', true, [])).toMatchObject({
      features: ['files', 'scroll'],
      sessions,
    })
  })

  it('hands the history only to the browser that asked, and nothing misshapen', () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, [])
    const [browser, other] = [fake(), fake()]
    terminals.open('pc', browser.ws, { session: 'main', cols: 80, rows: 24 })
    const channel = agent.json().at(-1)!.channel as number
    terminals.open('pc', other.ws, { session: 'main', cols: 80, rows: 24 })
    browser.say(JSON.stringify({ type: 'history', lines: 5000 }))
    expect(agent.json().at(-1)).toMatchObject({ type: 'history', channel, lines: 5000 })
    agent.say(JSON.stringify({ type: 'history', channel, own: 'yes' }))
    agent.say(JSON.stringify({ type: 'history', channel, own: false, data: 'eJw=' }))
    expect(browser.json()).toEqual([{ type: 'history', own: false, data: 'eJw=' }])
    expect(other.sent).toEqual([])
  })

  it('keeps two terminals apart', () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, [])
    const one = fake()
    const two = fake()
    terminals.open('pc', one.ws, { session: 'main', cols: 80, rows: 24 })
    terminals.open('pc', two.ws, { session: 'build', cols: 80, rows: 24 })
    const [a, b] = agent
      .json()
      .filter((m) => m.type === 'open')
      .map((m) => m.channel as number)
    expect(a).not.toBe(b)
    agent.say(withChannel(b!, Buffer.from('two')))
    expect(one.sent).toEqual([])
    expect(two.sent).toEqual([Buffer.from('two')])
  })

  it('says why when the computer is not connected', () => {
    const terminals = new Terminals(quiet)
    const browser = fake()
    expect(terminals.open('pc', browser.ws, { session: 'main', cols: 80, rows: 24 })).toBe(false)
    expect(browser.closedWith()?.code).toBe(TERMINAL_CLOSE.offline)
  })

  it('closes the browser when the session ends on the computer', () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, [])
    const browser = fake()
    terminals.open('pc', browser.ws, { session: 'main', cols: 80, rows: 24 })
    const channel = agent.json().find((m) => m.type === 'open')!.channel
    agent.say(JSON.stringify({ type: 'closed', channel, reason: 'exited' }))
    expect(browser.closedWith()).toEqual({ code: TERMINAL_CLOSE.ended, reason: 'exited' })
  })

  it('closes open terminals when the computer reconnects or goes away', () => {
    const terminals = new Terminals(quiet)
    const first = fake()
    terminals.attachAgent('pc', first.ws, [])
    const browser = fake()
    terminals.open('pc', browser.ws, { session: 'main', cols: 80, rows: 24 })
    const second = fake()
    terminals.attachAgent('pc', second.ws, [])
    expect(browser.closedWith()?.code).toBe(TERMINAL_CLOSE.lost)
    expect(first.closedWith()).not.toBeNull()
    // The old connection closing later does not take the new one down.
    expect(terminals.connected('pc')).toBe(true)
    second.hangUp()
    expect(terminals.connected('pc')).toBe(false)
  })

  it('shows what the computer reports about its sessions, and ignores the rest', () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, kept)
    agent.say(
      JSON.stringify({
        type: 'sessions',
        sessions: [
          { name: 'main', attached: 1, createdAt: '2026-12-16T20:00:00Z' },
          { name: 'Bad Name; rm', attached: 0 },
        ],
        kept: [
          { name: 'claude', state: 'running', restarts: 2, startedAt: '2026-12-16T20:01:00Z' },
        ],
      }),
    )
    const view = terminals.view('pc', true, kept)
    expect(view.sessions.map((s) => s.name)).toEqual(['main'])
    expect(view.kept[0]).toMatchObject({ name: 'claude', state: 'running', restarts: 2 })
    expect(terminals.view('other', true, kept).kept[0]!.state).toBe('unknown')
  })

  it('takes a step in a session, and matches each answer to its question', async () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, [])
    const read = () => terminals.control('pc', 'PC', { do: 'read', session: 'main', lines: 5 })
    await expect(terminals.control('mac', 'Mac', { do: 'open', session: 'a' })).rejects.toThrow(
      'Mac is not connected',
    )
    // From before it could: nothing is sent.
    const sent = agent.sent.length
    await expect(read()).rejects.toThrow('too old')
    expect(agent.sent).toHaveLength(sent)

    agent.say(JSON.stringify({ type: 'sessions', sessions: [], kept: [], features: ['control'] }))
    const [one, two] = [read(), read()]
    const ids = agent
      .json()
      .filter((m) => m.type === 'control')
      .map((m) => m.id)
    expect(agent.json().at(-1)).toMatchObject({ do: 'read', session: 'main', lines: 5 })
    agent.say(JSON.stringify({ type: 'control', id: ids[1], text: 'second', prompt: true }))
    agent.say(JSON.stringify({ type: 'control', id: ids[0], error: 'There is no session.' }))
    agent.say(JSON.stringify({ type: 'control', id: 999, text: 'nobody asked' }))
    await expect(one).rejects.toThrow('There is no session.')
    expect(await two).toMatchObject({ text: 'second', prompt: true })

    const cutOff = read()
    agent.hangUp()
    await expect(cutOff).rejects.toThrow('did not answer')
  })

  it('pauses the computer while a browser falls behind', async () => {
    const terminals = new Terminals(quiet)
    const agent = fake()
    terminals.attachAgent('pc', agent.ws, [])
    const browser = fake()
    terminals.open('pc', browser.ws, { session: 'main', cols: 80, rows: 24 })
    const channel = agent.json().find((m) => m.type === 'open')!.channel as number
    browser.ws.buffer = 2 * 1024 * 1024
    agent.say(withChannel(channel, Buffer.alloc(10)))
    expect(agent.json().at(-1)).toEqual({ type: 'pause', channel })
    browser.ws.buffer = 0
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(agent.json().at(-1)).toEqual({ type: 'resume', channel })
  })
})

describe('the Tailscale-only rule', () => {
  const request = (entrypoint: string | undefined, ip: string) =>
    ({
      headers: entrypoint ? { 'x-hangar-entrypoint': entrypoint } : {},
      ip,
    }) as unknown as FastifyRequest

  it('knows Tailscale addresses', () => {
    expect(isTailscaleAddress('100.101.102.103')).toBe(true)
    expect(isTailscaleAddress('::ffff:100.64.0.1')).toBe(true)
    expect(isTailscaleAddress('fd7a:115c:a1e0::1')).toBe(true)
    expect(isTailscaleAddress('100.128.0.1')).toBe(false)
    expect(isTailscaleAddress('192.168.1.10')).toBe(false)
  })

  it('lets in the Tailscale name and Tailscale addresses, never the public address', () => {
    const plain = { isProduction: true, tailscaleHttps: false }
    const https = { isProduction: true, tailscaleHttps: true }
    expect(isTailscaleRequest(request('private', '127.0.0.1'), https)).toBe(true)
    // With HTTPS on the Tailscale name, a look-alike address on plain HTTP is not enough.
    expect(isTailscaleRequest(request('web', '100.70.1.2'), https)).toBe(false)
    expect(isTailscaleRequest(request('web', '100.70.1.2'), plain)).toBe(true)
    expect(isTailscaleRequest(request('web', '192.168.1.10'), plain)).toBe(false)
    expect(isTailscaleRequest(request('public', '100.70.1.2'), plain)).toBe(false)
    expect(isTailscaleRequest(request(undefined, '100.70.1.2'), plain)).toBe(false)
  })
})

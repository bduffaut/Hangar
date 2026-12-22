import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, readFile, writeFile, appendFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { changeWords, newSignIns } from './activity.ts'
import { connectionFindings, parseNetwork, splitProbe } from './connections.ts'
import { leaksAt } from './exposure.ts'
import { drainLog } from './service.ts'

const hex = (ip: string) =>
  ip
    .split('.')
    .reverse()
    .map((n) => Number(n).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
const port = (n: number) => n.toString(16).padStart(4, '0').toUpperCase()
const socket = (local: [string, number], remote: [string, number], state: string, i = 0) =>
  `   ${i}: ${hex(local[0])}:${port(local[1])} ${hex(remote[0])}:${port(remote[1])} ${state} 00000000:00000000 00:00000000 00000000     0        0 1 1 0000 100 0 0 10 0`
const me = '172.20.0.5'
const table = (...rows: string[]) =>
  [
    '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid',
    ...rows,
    'Inter-|   Receive                                                |  Transmit',
    ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed',
    '    lo:  999 1 0 0 0 0 0 0 999 1 0 0 0 0 0 0',
    '  eth0: 5000 10 0 0 0 0 0 0 7000 12 0 0 0 0 0 0',
  ].join('\n')

describe('what an app talks to', () => {
  it('tells its own connections from its visitors, and outside from inside', () => {
    const look = parseNetwork(
      table(
        socket(['0.0.0.0', 3000], ['0.0.0.0', 0], '0A'),
        socket([me, 3000], ['203.0.113.50', 40000], '01'),
        socket([me, 41000], ['203.0.113.9', 443], '01'),
        socket([me, 41001], ['203.0.113.9', 443], '01'),
        socket([me, 41002], ['172.20.0.6', 5432], '01'),
        socket([me, 41003], ['203.0.113.10', 443], '06'),
      ),
    )
    expect(look.outside).toEqual([{ address: '203.0.113.9', port: 443, connections: 2 }])
    expect(look.inside).toBe(1)
    expect(look.bytes).toEqual({ received: 5000, sent: 7000 })
  })

  it('reads several containers from one look, and survives one that went away', () => {
    const texts = splitProbe(`#@pid 12\n${table()}\n#@pid 13\n#@pid 14\nx`)
    expect([...texts.keys()]).toEqual([12, 14])
    expect(texts.has(13)).toBe(false)
  })

  it('treats a container it could not see as unseen, not as quiet (Docker Desktop)', () => {
    expect(splitProbe('#@pid 12\n#@pid 13\n').size).toBe(0)
  })

  it('reports miners and worms, not ordinary mail or web traffic', () => {
    const app = (rows: string[]) => [
      { projectId: 'p', name: 'blog', look: parseNetwork(table(...rows)) },
    ]
    const to = (n: number, p: number) =>
      Array.from({ length: n }, (_, i) => socket([me, 42000 + i], [`203.0.113.${i + 1}`, p], '01'))
    expect(connectionFindings(app(to(30, 443)))).toEqual([])
    expect(connectionFindings(app(to(2, 25)))).toEqual([])
    expect(connectionFindings(app(to(1, 3333)))[0]).toMatchObject({
      check: 'odd-connection',
      severity: 'high',
      projectId: 'p',
    })
    expect(connectionFindings(app(to(12, 22)))[0]!.detail).toContain('worm')
  })
})

describe('sign-ins from a new address', () => {
  const now = new Date('2026-12-22T12:00:00Z')
  const on = (day: number, ip: string, subject = 'ben') => ({
    at: new Date(Date.UTC(2026, 11, day, 11)),
    ip,
    subject,
  })
  it('compares with what the account used before', () => {
    expect(newSignIns([on(22, '100.64.0.1')], now)).toEqual([])
    expect(newSignIns([on(1, '100.64.0.1'), on(22, '100.64.0.1')], now)).toEqual([])
    expect(newSignIns([on(1, '100.64.0.1'), on(22, '100.64.0.2')], now)).toHaveLength(1)
    // Seen as new long ago, and a different account's address is still new to this one.
    expect(newSignIns([on(1, '100.64.0.1'), on(10, '100.64.0.2')], now)).toEqual([])
    expect(
      newSignIns([on(1, '100.64.0.1'), on(1, '100.64.0.2', 'ann'), on(22, '100.64.0.2')], now),
    ).toHaveLength(1)
  })
  it('names changes in words', () => {
    expect(changeWords('deleteProject')).toBe('Delete app')
    expect(changeWords('blockAddress')).toBe('Block address')
  })
})

describe('reading the log', () => {
  it('uses whole lines once, and empties the file', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'hangar-watch-')), 'access.log')
    const got: string[] = []
    const use = async (lines: string[]) => void got.push(...lines.filter(Boolean))
    await writeFile(file, 'one\ntwo\nthr')
    let offset = await drainLog(file, 0, use)
    expect(got).toEqual(['one', 'two'])
    await appendFile(file, 'ee\n')
    offset = await drainLog(file, offset, use)
    expect(got).toEqual(['one', 'two', 'three'])
    expect(offset).toBe(0)
    expect(await readFile(file, 'utf8')).toBe('')
  })
  it('keeps lines it could not save for the next time', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'hangar-watch-')), 'access.log')
    await writeFile(file, 'one\n')
    await expect(
      drainLog(file, 0, async () => {
        throw new Error('the database is away')
      }),
    ).rejects.toThrow()
    expect(await readFile(file, 'utf8')).toBe('one\n')
  })
})

describe('apps that hand out private files', () => {
  const pages: Record<string, Record<string, string>> = {
    leaky: {
      '/.env': 'APP_ENV=production\nDB_PASSWORD=x\n',
      '/.git/HEAD': 'ref: refs/heads/main\n',
    },
    spa: { '*': '<!doctype html><html><script>const API_URL = "x"</script></html>' },
    api: { '*': '{"error":"NOT_FOUND = true"}' },
  }
  const server = createServer((req, res) => {
    const [, site = '', ...rest] = req.url!.split('/')
    const text = pages[site]?.[`/${rest.join('/')}`] ?? pages[site]?.['*']
    res.statusCode = text ? 200 : 404
    res.end(text ?? 'no')
  })
  let origin = ''
  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => void server.close())
  it('finds real ones, and is not fooled by apps that answer everything', async () => {
    expect(await leaksAt(`${origin}/leaky`, 'x')).toEqual(['/.env', '/.git/HEAD'])
    expect(await leaksAt(`${origin}/spa`, 'x')).toEqual([])
    expect(await leaksAt(`${origin}/api`, 'x')).toEqual([])
    expect(await leaksAt(`${origin}/none`, 'x')).toEqual([])
    expect(await leaksAt('http://127.0.0.1:1', 'x')).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { isProbe, parseAccessLog, type ProxyRequest, threatFindings } from './threat.ts'

const now = Date.parse('2026-12-12T10:00:00Z')
const line = (o: Record<string, unknown>) =>
  JSON.stringify({
    StartUTC: '2026-12-12T09:50:00Z',
    entryPointName: 'public',
    ClientHost: '172.18.0.4',
    RequestHost: 'wiki.example.com',
    RequestPath: '/',
    DownstreamStatus: 404,
    ...o,
  })
const req = (ip: string, path: string, status: number): ProxyRequest => ({
  at: now,
  ip,
  host: 'wiki.example.com',
  path,
  status,
})

describe('threat detection', () => {
  it("reads the proxy's log, by the visitor's own address", () => {
    const text = [
      line({ 'request_Cf-Connecting-Ip': '203.0.113.9', RequestPath: '/.env?x=1' }),
      line({ entryPointName: 'web', ClientHost: '192.168.1.20', DownstreamStatus: 401 }),
      line({ entryPointName: 'private' }), // Tailscale: the owner's own devices
      line({ StartUTC: '2026-12-12T08:00:00Z' }), // too old
      '{"StartUTC": "2026-12-12T09:5', // cut off
    ].join('\n')
    expect(parseAccessLog(text, now - 3_600_000)).toEqual([
      {
        at: Date.parse('2026-12-12T09:50:00Z'),
        ip: '203.0.113.9',
        host: 'wiki.example.com',
        path: '/.env',
        status: 404,
      },
      {
        at: Date.parse('2026-12-12T09:50:00Z'),
        ip: '192.168.1.20',
        host: 'wiki.example.com',
        path: '/',
        status: 401,
      },
    ])
  })

  it('knows what scripts probe for', () => {
    expect(isProbe('/.env')).toBe(true)
    expect(isProbe('/WP-LOGIN.PHP')).toBe(true)
    expect(isProbe('/.git/config')).toBe(true)
    expect(isProbe('/environment')).toBe(false)
    expect(isProbe('/blog/wp-tips')).toBe(false)
  })

  it('finds password guessing at the Control Tower and the apps', () => {
    const signIns = Array.from({ length: 12 }, (_, i) => ({
      at: now,
      ip: '198.51.100.7',
      subject: i % 2 ? 'admin' : 'root',
    }))
    const requests = Array.from({ length: 45 }, () => req('198.51.100.7', '/login', 401))
    const found = threatFindings({ signIns, requests })
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({
      check: 'sign-in-guessing',
      subject: 'ip:198.51.100.7',
      severity: 'high',
    })
    expect(found[0]!.detail).toContain('12 failed sign-ins to the Control Tower (as root, admin)')
    expect(threatFindings({ signIns: signIns.slice(0, 9), requests: [] })).toEqual([])
  })

  it('finds scanners and refused bursts', () => {
    const requests = [
      ...['/.env', '/wp-login.php', '/.git/config'].map((p) => req('203.0.113.9', p, 404)),
      ...Array.from({ length: 60 }, () => req('203.0.113.10', '/api', 403)),
      req('203.0.113.11', '/.env', 404),
    ]
    expect(threatFindings({ signIns: [], requests }).map((f) => [f.check, f.subject])).toEqual([
      ['refused-burst', 'ip:203.0.113.10'],
      ['scanning', 'ip:203.0.113.9'],
    ])
  })
})

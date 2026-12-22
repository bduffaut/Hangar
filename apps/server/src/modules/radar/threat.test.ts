import { describe, expect, it } from 'vitest'
import { type ProxyRequest, threatFindings } from './threat.ts'
import { classify } from './watch/classify.ts'

const now = Date.parse('2026-12-12T10:00:00Z')
const req = (ip: string, path: string, status: number): ProxyRequest => ({
  at: now,
  ip,
  host: 'wiki.example.com',
  path,
  status,
  kind: classify({ target: path, status, agent: null }),
})

describe('threat detection', () => {
  it('finds password guessing at the dashboard and the apps', () => {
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
    expect(found[0]!.detail).toContain('12 failed sign-ins to the dashboard (as root, admin)')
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

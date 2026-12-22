import { describe, expect, it } from 'vitest'
import {
  addressPattern,
  blockedRules,
  canonicalAddress,
  isBlockable,
  isInternet,
  overlaps,
  parseBlock,
  visitorKey,
} from './net.ts'

const matches = (block: string, address: string) =>
  new RegExp(`^(?:${addressPattern(block)})$`, 'i').test(address)

describe('addresses', () => {
  it('counts an IPv6 visitor as its /64 and an IPv4 one as itself', () => {
    expect(visitorKey('203.0.113.7')).toBe('203.0.113.7')
    expect(visitorKey('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(visitorKey('2001:DB8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64')
    expect(visitorKey('2001:db8::1')).toBe('2001:db8::/64')
    expect(visitorKey('not an address')).toBeNull()
    expect(canonicalAddress('fe80::1%eth0')).toBeNull()
  })

  it('knows what is out on the internet, and never blocks home, Tailscale or Cloudflare', () => {
    for (const own of ['192.168.1.4', '10.0.0.1', '172.18.0.3', '100.100.1.2', '127.0.0.1']) {
      expect(isInternet(own), own).toBe(false)
      expect(isBlockable(own), own).toBe(false)
    }
    for (const own of ['fd7a:115c:a1e0::/64', 'fe80::/64', '::/64']) {
      expect(isBlockable(own), own).toBe(false)
    }
    expect(isInternet('104.16.1.1')).toBe(true)
    expect(isBlockable('104.16.1.1')).toBe(false)
    expect(isBlockable('2606:4700:1:2::/64')).toBe(false)
    expect(isBlockable('203.0.113.7')).toBe(true)
    expect(isBlockable('2a02:1234:5:6::/64')).toBe(true)
  })

  it('reads what someone types to block', () => {
    expect(parseBlock(' 203.0.113.7 ')).toBe('203.0.113.7')
    expect(parseBlock('203.0.113.7/24')).toBe('203.0.113.0/24')
    expect(parseBlock('203.0.113.7/16')).toBe('203.0.0.0/16')
    expect(parseBlock('2a02:1:2:3::9')).toBe('2a02:1:2:3::/64')
    for (const bad of ['0.0.0.0/0', '203.0.113.7/8', '2a02::/32', 'x', '1.2.3.4`) || Path(`/']) {
      expect(parseBlock(bad), bad).toBeNull()
    }
  })

  it('sees when two blocks share addresses', () => {
    expect(overlaps('203.0.113.0/24', '203.0.113.9')).toBe(true)
    expect(overlaps('203.0.113.9', '203.0.0.0/16')).toBe(true)
    expect(overlaps('203.0.113.9', '203.0.114.0/24')).toBe(false)
    expect(overlaps('203.0.113.9', '2a02:1:2:3::/64')).toBe(false)
  })
})

describe('the proxy rule', () => {
  it('matches only the block in IPv4', () => {
    expect(matches('203.0.113.9', '203.0.113.9')).toBe(true)
    expect(matches('203.0.113.9', '203.0.113.90')).toBe(false)
    expect(matches('203.0.113.9', '203x0.113.9')).toBe(false)
    expect(matches('203.0.113.0/24', '203.0.113.200')).toBe(true)
    expect(matches('203.0.113.0/24', '203.0.11.200')).toBe(false)
    expect(matches('203.0.0.0/16', '203.0.9.200')).toBe(true)
  })

  it('matches every way an IPv6 address in the /64 is written, and no other', () => {
    // Lots of zeros, since where `::` falls is what makes this hard. Fixed seed.
    let seed = 7
    const random = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return (seed >>> 8) % n
    }
    const group = () => (random(2) ? '0' : (random(0xffff) + 1).toString(16))
    const eight = () => Array.from({ length: 8 }, group)
    let inside = 0
    for (let i = 0; i < 20_000; i++) {
      const a = eight()
      // Often the same /64, often one group off.
      const b = [...a.slice(0, 4), ...eight().slice(0, 4)]
      if (random(2)) b[random(4)] = group()
      const [first, second] = [a, b].map((g) => canonicalAddress(g.join(':'))!)
      const block = visitorKey(first!)!
      const same = visitorKey(second!) === block
      if (same) inside++
      expect(matches(block, second!), `${block} and ${second}`).toBe(same)
    }
    expect(inside).toBeGreaterThan(5000)
  })

  it('leaves out what must never be blocked, and anything that is not an address', () => {
    expect(blockedRules([])).toBeNull()
    expect(blockedRules(['192.168.1.1', '100.64.0.9', '104.16.0.1', '`) || Path(`/'])).toBeNull()
    expect(blockedRules(['203.0.113.9', '203.0.113.9', '10.0.0.1'])).toEqual({
      tunnel: 'HeaderRegexp(`Cf-Connecting-Ip`, `(?i)^(?:203\\.0\\.113\\.9)$`)',
      direct: 'ClientIP(`203.0.113.9`)',
    })
  })
})

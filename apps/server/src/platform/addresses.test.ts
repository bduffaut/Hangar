import { describe, expect, it } from 'vitest'
import { isInsideHangar, isPrivateAddress, plainAddress } from './addresses.ts'

describe('addresses a link may lead to', () => {
  it('sees through IPv4 written as IPv6', () => {
    expect(plainAddress('::ffff:7f00:1')).toBe('127.0.0.1')
    expect(plainAddress('::ffff:169.254.169.254')).toBe('169.254.169.254')
    for (const a of ['127.0.0.1', '::ffff:7f00:1', '::1', '::ffff:a9fe:a9fe', '0.0.0.0']) {
      expect([a, isInsideHangar(a, false)]).toEqual([a, true])
    }
    expect(isInsideHangar('192.168.1.20', false)).toBe(false)
  })

  it('knows the internet from home', () => {
    for (const a of ['10.1.2.3', '192.168.1.20', '100.100.1.1', 'fd00::1', '127.0.0.1']) {
      expect([a, isPrivateAddress(a)]).toEqual([a, true])
    }
    expect(isPrivateAddress('140.82.121.4')).toBe(false)
  })
})

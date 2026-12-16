import { TERMINAL_CLOSE } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { closedBecause, ctrlOf, retryDelay, terminalUrl } from './terminal.ts'

describe('terminal', () => {
  it('opens on the page’s own host, secure when the page is', () => {
    expect(
      terminalUrl({ protocol: 'https:', host: 'hangar.tail.ts.net' }, 'abc', 'main', 80, 24),
    ).toBe(
      'wss://hangar.tail.ts.net/api/m/cluster/computers/abc/terminal?session=main&cols=80&rows=24',
    )
    expect(terminalUrl({ protocol: 'http:', host: 'localhost:5173' }, 'abc', 'x', 1, 2)).toMatch(
      /^ws:\/\//,
    )
  })

  it('tries again by itself only when that could work', () => {
    expect(closedBecause(1006, '').auto).toBe(true)
    expect(closedBecause(TERMINAL_CLOSE.offline, '').auto).toBe(true)
    expect(closedBecause(TERMINAL_CLOSE.notPrivate, 'Use Tailscale.')).toEqual({
      message: 'Use Tailscale.',
      retry: false,
      auto: false,
    })
    expect(closedBecause(TERMINAL_CLOSE.ended, '').auto).toBe(false)
  })

  it('turns Ctrl and a key into its control byte', () => {
    expect(ctrlOf('c')).toBe('\u0003')
    expect(ctrlOf('D')).toBe('\u0004')
    expect(ctrlOf('[')).toBe('\u001b')
    expect(ctrlOf('1')).toBeNull()
    expect(ctrlOf('ab')).toBeNull()
  })

  it('waits longer each time, up to ten seconds', () => {
    expect([0, 1, 2, 3, 4, 9].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000])
  })
})

import { TERMINAL_CLOSE } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import {
  clipboardKey,
  closedBecause,
  ctrlOf,
  nextSessionName,
  osc52Text,
  retryDelay,
  screenText,
  terminalUrl,
} from './terminal.ts'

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

describe('copying and sessions', () => {
  it('reads what a program puts on the clipboard', () => {
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode('héllo\nworld')))
    expect(osc52Text(`c;${b64}`)).toBe('héllo\nworld')
    expect(osc52Text(`;${b64}`)).toBe('héllo\nworld')
    expect(osc52Text('c;?')).toBeNull()
    expect(osc52Text('c;not base64!')).toBeNull()
    expect(osc52Text('nothing')).toBeNull()
  })

  it('names one more session after those taken', () => {
    expect(nextSessionName(['main'])).toBe('shell-2')
    expect(nextSessionName(['main', 'shell-2', 'shell-3'])).toBe('shell-4')
  })

  it('knows the copy and paste keys', () => {
    const key = (k: string, more: Partial<KeyboardEvent> = {}) =>
      clipboardKey({
        type: 'keydown',
        ctrlKey: true,
        shiftKey: true,
        metaKey: false,
        altKey: false,
        key: k,
        ...more,
      })
    expect(key('C')).toBe('copy')
    expect(key('V')).toBe('paste')
    expect(key('c', { shiftKey: false })).toBeNull()
    expect(key('C', { type: 'keyup' })).toBeNull()
    expect(key('X')).toBeNull()
  })

  it('turns a screen into text', () => {
    expect(screenText(['$ ls   ', 'a  b', '', '   '])).toBe('$ ls\na  b')
  })
})

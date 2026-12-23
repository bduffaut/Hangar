import { TERMINAL_CLOSE } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import {
  closedBecause,
  ctrlOf,
  homeSession,
  nextSessionName,
  osc52Text,
  retryDelay,
  screenText,
  tabAfter,
  terminalKey,
  terminalUrl,
  updateAgentCommand,
  wheelPixels,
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

  it('names the first session main', () => {
    expect(nextSessionName([])).toBe('main')
  })

  it('opens what is already there', () => {
    expect(homeSession(['claude', 'main'])).toBe('main')
    expect(homeSession(['claude', 'shell-2'])).toBe('claude')
    expect(homeSession([])).toBe('main')
  })

  it('moves to a neighbour when a tab closes', () => {
    expect(tabAfter(['a', 'b', 'c'], 'b')).toBe('c')
    expect(tabAfter(['a', 'b', 'c'], 'c')).toBe('b')
    expect(tabAfter(['a'], 'a')).toBeNull()
  })

  describe('keys the terminal window handles', () => {
    const press = (key: string, more: Partial<KeyboardEvent> = {}) => ({
      type: 'keydown',
      ctrlKey: true,
      shiftKey: false,
      metaKey: false,
      altKey: false,
      key,
      code: '',
      ...more,
    })
    const pc = { mac: false, selected: false }
    const mac = { mac: true, selected: false }

    it('copies and pastes as Windows Terminal does', () => {
      expect(terminalKey(press('C', { shiftKey: true }), pc)).toBe('copy')
      expect(terminalKey(press('V', { shiftKey: true }), pc)).toBe('paste')
      expect(terminalKey(press('v'), pc)).toBe('paste')
      expect(terminalKey(press('c'), { mac: false, selected: true })).toBe('copy')
    })

    it('leaves Ctrl+C to stop a program', () => {
      expect(terminalKey(press('c'), pc)).toBeNull()
      expect(terminalKey(press('c'), { mac: true, selected: true })).toBeNull()
    })

    it('looks for a picture on Ctrl+V on a Mac, and leaves the Command keys to the browser', () => {
      expect(terminalKey(press('v'), mac)).toBe('paste-image')
      expect(terminalKey(press('v', { ctrlKey: false, metaKey: true }), mac)).toBeNull()
    })

    it('tells a new line from Enter, on the keypress too', () => {
      const enter = { ctrlKey: false, shiftKey: true }
      expect(terminalKey(press('Enter', enter), mac)).toBe('newline')
      expect(terminalKey(press('Enter', { ...enter, type: 'keypress' }), mac)).toBe('newline')
      expect(terminalKey(press('Enter', { ctrlKey: false }), mac)).toBeNull()
    })

    it('opens a tab with Ctrl+Shift+`', () => {
      expect(terminalKey(press('~', { shiftKey: true, code: 'Backquote' }), mac)).toBe('new-tab')
    })
  })

  it('counts a wheel movement in pixels, whatever the browser counts in', () => {
    expect(wheelPixels({ deltaY: -34, deltaMode: 0 }, 17, 24)).toBe(-34)
    expect(wheelPixels({ deltaY: 3, deltaMode: 1 }, 17, 24)).toBe(51)
    expect(wheelPixels({ deltaY: 1, deltaMode: 2 }, 17, 24)).toBe(408)
  })

  it('updates the agent only with a whole file, and restarts nothing else', () => {
    const command = updateAgentCommand('https://hangar.example.ts.net')
    expect(command).toContain('https://hangar.example.ts.net/api/m/cluster/files/terminal.py')
    expect(command.split(' && ').at(-1)).toBe('sudo systemctl restart hangar-terminal')
    expect(command).not.toContain('\n')
  })

  it('turns a screen into text', () => {
    expect(screenText(['$ ls   ', 'a  b', '', '   '])).toBe('$ ls\na  b')
  })
})

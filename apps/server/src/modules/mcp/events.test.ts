import { expect, it } from 'vitest'
import { RECORDED_TOOLS, stopWords } from './events.ts'
import { TOOLS } from './tools.ts'

it('the timeline has every tool that changes something, but for what is recorded elsewhere', () => {
  const changing = TOOLS.filter((t) => t.permission === 'manage' && t.changes).map((t) => t.name)
  // A settings change is on record line by line; looking again changes nothing by itself.
  const elsewhere = ['apply_hangar_yml', 'recheck_security']
  expect([...RECORDED_TOOLS, ...elsewhere].sort()).toEqual(changing.sort())
})

it('says how an app stopped', () => {
  const at = new Date('2026-12-22T03:00:00Z')
  const stop = {
    part: null,
    reason: 'exit' as const,
    exitCode: 1,
    times: 1,
    firstAt: at,
    lastAt: at,
  }
  expect(stopWords(stop)).toBe('It stopped by itself with exit code 1.')
  expect(stopWords({ ...stop, part: 'database', reason: 'memory', exitCode: null, times: 3 })).toBe(
    'Its part database ran out of memory and was stopped, 3 times since 2026-12-22T03:00:00.000Z.',
  )
})

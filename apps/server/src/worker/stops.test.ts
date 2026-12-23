import { describe, expect, it } from 'vitest'
import { type ContainerEvent, readContainerEvent } from '../platform/docker.ts'
import { createStopReader } from './stops.ts'

const event = (
  action: ContainerEvent['action'],
  second: number,
  more: Partial<ContainerEvent> = {},
): ContainerEvent => ({
  action,
  containerId: 'c1',
  kind: 'app',
  projectId: 'p1',
  service: null,
  exitCode: action === 'die' ? 1 : null,
  signal: action === 'kill' ? '15' : null,
  at: new Date(second * 1000),
  timeNano: `${second}000000000`,
  ...more,
})

describe('createStopReader', () => {
  const read = (...events: ContainerEvent[]) => {
    const next = createStopReader()
    return events.map((e) => next(e)?.reason ?? null)
  }

  it('records an app that ended by itself, but not one that was told to', () => {
    expect(read(event('die', 1))).toEqual(['exit'])
    expect(read(event('kill', 1), event('die', 5))).toEqual([null, null])
    // Restarted later, and then it crashed.
    expect(read(event('kill', 1), event('die', 5), event('die', 20))).toEqual([null, null, 'exit'])
  })

  it('does not take "read your settings again" for a stop', () => {
    expect(read(event('kill', 1, { signal: '1' }), event('die', 5))).toEqual([null, 'exit'])
  })

  it('counts running out of memory once', () => {
    expect(read(event('oom', 1), event('oom', 1), event('die', 2))).toEqual(['memory', null, null])
  })

  it('leaves alone what is not an app', () => {
    expect(read(event('die', 1, { kind: 'build' }), event('die', 1, { projectId: null }))).toEqual([
      null,
      null,
    ])
  })
})

it('readContainerEvent reads Docker’s line, with its time exactly', () => {
  const line =
    '{"Type":"container","Action":"die","Actor":{"ID":"abc","Attributes":{"hangar.kind":"service","hangar.project":"p1","hangar.service":"database","exitCode":"137"}},"scope":"local","time":1766400000,"timeNano":1766400000123456789}'
  expect(readContainerEvent(line)).toMatchObject({
    action: 'die',
    containerId: 'abc',
    exitCode: 137,
    timeNano: '1766400000123456789',
  })
  expect(readContainerEvent('{"Type":"network","Action":"die"}')).toBeNull()
  expect(readContainerEvent('half a li')).toBeNull()
})

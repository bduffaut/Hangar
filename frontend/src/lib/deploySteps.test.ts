import type { DeploymentView, LogLineView } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { deploySteps } from './deploySteps.ts'

const T = Date.parse('2026-12-09T12:00:00Z')
const iso = (s: number) => new Date(T + s * 1000).toISOString()

const base: DeploymentView = {
  id: '00000000-0000-4000-8000-000000000001',
  projectId: '00000000-0000-4000-8000-000000000002',
  number: 7,
  commitSha: 'abcdef1234567',
  commitMessage: 'Fix it',
  commitAuthor: 'you',
  branch: 'main',
  status: 'ready',
  failureCode: null,
  failureReason: null,
  trigger: 'push',
  sourceDeploymentId: null,
  port: 3000,
  isCurrent: true,
  createdAt: iso(0),
  startedAt: iso(2),
  deployingAt: iso(40),
  finishedAt: iso(50),
}

let seq = 0
const line = (s: number, text: string, stream: LogLineView['stream'] = 'system'): LogLineView => ({
  seq: seq++,
  stream,
  line: text,
  ts: iso(s),
})
const log = () => {
  seq = 0
  return [
    line(2, 'Cloning https://github.com/you/app at abcdef1'),
    line(4, 'Commit: Fix it (you)'),
    line(5, 'No Dockerfile found; detecting the framework with Railpack'),
    line(20, '#3 npm run build', 'stdout'),
    line(39, 'Built hangar/app:7-abcdef1'),
    line(40, 'Starting the app (port 3000, memory limit 512 MB)'),
    line(44, 'The app answered with HTTP 200 after 4 s'),
    line(45, 'Switching traffic to the new version'),
    line(49, 'Deployment #7 is live; stopping the previous version'),
  ]
}

describe('deploySteps', () => {
  it('times each step of a successful build from the log', () => {
    const steps = deploySteps(base, log(), { image: false, now: T + 99_000 })
    expect(steps.map((s) => [s.key, s.state, s.startedAt! - T, s.endedAt! - T])).toEqual([
      ['queue', 'done', 0, 2000],
      ['source', 'done', 2000, 5000],
      ['build', 'done', 5000, 40000],
      ['start', 'done', 40000, 45000],
      ['switch', 'done', 45000, 50000],
    ])
    expect(steps[2]!.seq).toBe(2)
  })

  it('marks the step a failure happened in, and the rest as skipped', () => {
    const failed = { ...base, status: 'failed' as const, deployingAt: null, finishedAt: iso(21) }
    const steps = deploySteps(failed, log().slice(0, 4), { image: false, now: T })
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'failed', 'skipped', 'skipped'])
    expect(steps[2]!.endedAt! - T).toBe(21_000)
    expect(steps[3]!.startedAt).toBeNull()
  })

  it('runs the active step up to now while a build is under way', () => {
    const building = { ...base, status: 'building' as const, deployingAt: null, finishedAt: null }
    const steps = deploySteps(building, log().slice(0, 4), { image: false, now: T + 30_000 })
    expect(steps[2]).toMatchObject({ state: 'active', endedAt: T + 30_000 })
    expect(steps[3]!.state).toBe('waiting')
  })

  it('has no build for an image or a rollback', () => {
    expect(deploySteps(base, [], { image: true, now: T }).map((s) => s.key)).toEqual([
      'queue',
      'source',
      'start',
      'switch',
    ])
    const rollback = { ...base, trigger: 'rollback' as const }
    expect(deploySteps(rollback, [], { image: false, now: T }).map((s) => s.key)).toEqual([
      'queue',
      'start',
      'switch',
    ])
  })

  it('waits in the queue until it starts', () => {
    const queued = {
      ...base,
      status: 'queued' as const,
      startedAt: null,
      deployingAt: null,
      finishedAt: null,
    }
    const steps = deploySteps(queued, [], { image: false, now: T + 5000 })
    expect(steps[0]).toMatchObject({ state: 'active', endedAt: T + 5000 })
    expect(steps.slice(1).every((s) => s.state === 'waiting')).toBe(true)
  })
})

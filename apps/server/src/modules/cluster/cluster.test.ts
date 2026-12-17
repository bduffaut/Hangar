import type { AgentReport } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { availability, cameHome, type ComputerRow, watcherMissing } from './availability.ts'
import { jobManifest } from './manifest.ts'
import { plan, type PlanComputer, type PlanJob } from './plan.ts'

const now = new Date('2026-12-16T12:00:00Z')
const report = {
  idleSeconds: 900,
  signedIn: true,
  fullScreen: false,
  signedInAt: '2026-12-16T08:00:00Z',
  cores: 32,
  memoryGb: 27,
  gpu: 'RTX 4080 SUPER',
  joined: true,
}
const row = (change: Partial<ComputerRow> = {}, seen: Partial<AgentReport> = {}): ComputerRow => ({
  report: { ...report, ...seen },
  reportedAt: now,
  awayUntil: null,
  awaySetAt: null,
  paused: false,
  idleMinutes: 10,
  ...change,
})

describe('whether a computer takes jobs', () => {
  it('waits until nobody has touched it for long enough', () => {
    expect(availability(row(), now)).toBe('idle')
    expect(availability(row({}, { idleSeconds: 1 }), now)).toBe('in_use')
    expect(availability(row({}, { fullScreen: true }), now)).toBe('in_use')
  })

  it('takes work after a restart with nobody signed in', () => {
    expect(availability(row({}, { signedIn: false, idleSeconds: null }), now)).toBe('idle')
  })

  it('says so when someone is signed in but the Windows watcher is silent', () => {
    const silent = row({}, { idleSeconds: null })
    expect(availability(silent, now)).toBe('in_use')
    expect(watcherMissing(silent)).toBe(true)
    expect(watcherMissing(row())).toBe(false)
    expect(watcherMissing(row({}, { signedIn: false, idleSeconds: null }))).toBe(false)
  })

  it('stops counting on a computer that went quiet, or one that was paused', () => {
    expect(availability(row({ reportedAt: new Date(now.getTime() - 60_000) }), now)).toBe('offline')
    expect(availability(row({ paused: true }), now)).toBe('paused')
  })

  it('ignores the mouse while away, until someone signs in', () => {
    const away = { awayUntil: new Date('2026-12-23'), awaySetAt: new Date('2026-12-16T09:00:00Z') }
    expect(availability(row(away, { idleSeconds: 1 }), now)).toBe('away')
    const back = row(away, { idleSeconds: 1, signedInAt: '2026-12-16T11:59:00Z' })
    expect(cameHome(back)).toBe(true)
    expect(availability(back, now)).toBe('in_use')
  })
})

const computer: PlanComputer = {
  id: 'pc',
  name: 'pc',
  node: 'pc-000000',
  state: 'idle',
  nodeReady: true,
  cores: 32,
  memoryGb: 27,
  gpu: true,
}
const job = (id: string, change: Partial<PlanJob> = {}): PlanJob => ({
  id,
  computerId: null,
  status: 'waiting',
  cores: 4,
  memoryGb: 4,
  gpu: false,
  ...change,
})
const running = job('a', { status: 'running', computerId: 'pc', seen: 'running' })

describe('the queue', () => {
  it('starts one job at a time, oldest first', () => {
    expect(plan([computer], [job('a'), job('b')])).toEqual([
      { do: 'start', jobId: 'a', computerId: 'pc' },
    ])
    expect(plan([computer], [running, job('b')])).toEqual([])
  })

  it('puts a job back when someone sits down, and starts nothing', () => {
    expect(plan([{ ...computer, state: 'in_use' }], [running, job('b')])).toEqual([
      { do: 'requeue', jobId: 'a', why: 'in_use' },
    ])
  })

  it('runs a job again when it was killed because someone came back', () => {
    expect(plan([{ ...computer, state: 'in_use' }], [{ ...running, seen: 'failed' }])).toEqual([
      { do: 'requeue', jobId: 'a', why: 'in_use' },
    ])
  })

  it('records a finished job and takes the next one', () => {
    expect(plan([computer], [{ ...running, seen: 'succeeded' }, job('b')])).toEqual([
      { do: 'finish', jobId: 'a', status: 'succeeded' },
      { do: 'start', jobId: 'b', computerId: 'pc' },
    ])
  })

  it('passes over a job that does not fit, and waits for the node', () => {
    expect(plan([computer], [job('big', { memoryGb: 64 }), job('b')])).toEqual([
      { do: 'start', jobId: 'b', computerId: 'pc' },
    ])
    expect(plan([{ ...computer, nodeReady: false }], [job('a')])).toEqual([])
  })
})

describe('a job in the cluster', () => {
  const base = { id: 'x-123456789012', attempts: 1, image: 'python:3.13', command: 'echo hi' }

  it('is never privileged and only lands on its computer', () => {
    const made = jobManifest({ ...base, cores: 2, memoryGb: 4, gpu: false }, 'pc-000000')
    const pod = made.spec.template.spec
    expect(pod.nodeSelector).toEqual({ 'kubernetes.io/hostname': 'pc-000000' })
    expect(pod.containers[0]!.securityContext).toMatchObject({
      privileged: false,
      allowPrivilegeEscalation: false,
    })
    expect(pod.automountServiceAccountToken).toBe(false)
    expect('runtimeClassName' in pod).toBe(false)
  })

  it('asks for the NVIDIA runtime only for a GPU job', () => {
    const made = jobManifest({ ...base, cores: 2, memoryGb: 4, gpu: true }, 'pc-000000')
    expect(made.spec.template.spec).toMatchObject({ runtimeClassName: 'nvidia' })
  })
})

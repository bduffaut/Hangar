// A runtime that keeps workloads in memory (D78), for tests of the services above it and as the
// reference the conformance suite holds every other runtime to.
import { PassThrough } from 'node:stream'
import {
  ReplicasUnsupportedError,
  type Runtime,
  type WorkloadSpec,
  type WorkloadStatus,
  type WorkloadSummary,
} from './types.ts'

interface Workload {
  id: string
  spec: WorkloadSpec
  running: boolean
  replicas: number
  startedAt: Date | null
  restartCount: number
  output: string[]
  /** How much of `output` is from before it last started. */
  before: number
}

export interface MemoryRuntime extends Runtime {
  /** What was deployed under a name, for assertions. */
  specOf(name: string): WorkloadSpec | null
  /** Adds lines to a workload's output, as if it printed them. */
  print(ref: string, ...lines: string[]): void
  /** What `exec` answers; by default exit 0 with no output. */
  onExec(handler: (name: string, command: string[]) => { exitCode: number; output: string }): void
}

export function createMemoryRuntime(): MemoryRuntime {
  const workloads = new Map<string, Workload>()
  let counter = 0
  let execHandler = (_name: string, _command: string[]) => ({ exitCode: 0, output: '' })
  const followers = new Map<string, Set<PassThrough>>()

  const find = (ref: string) =>
    workloads.get(ref) ?? [...workloads.values()].find((w) => w.id === ref) ?? null
  const must = (ref: string) => {
    const workload = find(ref)
    if (!workload) throw Object.assign(new Error(`No such workload: ${ref}`), { statusCode: 404 })
    return workload
  }

  return {
    kind: 'memory',
    async deploy(spec) {
      const leftover = workloads.get(spec.name)
      if (leftover) workloads.delete(spec.name)
      const id = `mem-${(++counter).toString(16).padStart(8, '0')}`
      workloads.set(spec.name, {
        id,
        spec: structuredClone(spec),
        running: true,
        replicas: 1,
        startedAt: new Date(),
        restartCount: 0,
        output: [],
        before: 0,
      })
      return id
    },
    async scale(ref, replicas) {
      if (replicas < 0 || !Number.isInteger(replicas)) {
        throw new ReplicasUnsupportedError('memory')
      }
      const workload = must(ref)
      workload.replicas = replicas
      workload.running = replicas > 0
    },
    async start(ref) {
      const workload = must(ref)
      workload.running = true
      workload.startedAt = new Date()
      workload.before = workload.output.length
    },
    async stop(ref) {
      const workload = find(ref)
      if (workload) workload.running = false
    },
    async restart(ref) {
      const workload = must(ref)
      workload.running = true
      workload.startedAt = new Date()
      workload.before = workload.output.length
    },
    async remove(ref) {
      const workload = find(ref)
      if (!workload) return
      workloads.delete(workload.spec.name)
      for (const stream of followers.get(workload.spec.name) ?? []) stream.end()
    },
    async inspect(ref): Promise<WorkloadStatus | null> {
      const workload = find(ref)
      if (!workload) return null
      return {
        running: workload.running,
        restarting: false,
        restartCount: workload.restartCount,
        exitCode: 0,
        startedAt: workload.startedAt,
        oomKilled: false,
        health: workload.spec.healthCheck ? 'healthy' : 'none',
        failingStreak: 0,
        fingerprint: workload.spec.fingerprint ?? null,
      }
    },
    async logs(ref, { tail, signal }) {
      const workload = must(ref)
      const stream = new PassThrough()
      for (const line of workload.output.slice(-tail)) stream.write(`${line}\n`)
      const name = workload.spec.name
      const set = followers.get(name) ?? new Set()
      set.add(stream)
      followers.set(name, set)
      const close = () => {
        set.delete(stream)
        stream.end()
      }
      signal.addEventListener('abort', close, { once: true })
      stream.on('close', () => set.delete(stream))
      return stream
    },
    // Lines have no times here, so `since` is left to the runtimes that keep them.
    async logTail(ref, lines, range = {}) {
      const workload = find(ref)
      if (!workload) return []
      const { output, before } = workload
      return (range.beforeStart ? output.slice(0, before) : output).slice(-lines)
    },
    async exec(ref, command) {
      const workload = must(ref)
      if (!workload.running) return { exitCode: 1, output: 'not running' }
      return execHandler(workload.spec.name, command)
    },
    async stats(ref) {
      const workload = find(ref)
      if (!workload?.running) return null
      return { cpuPercent: 0, memoryUsedBytes: 0 }
    },
    async list({ kind, projectId, module }) {
      return [...workloads.values()]
        .filter((w) => w.spec.kind === kind)
        .filter((w) => !projectId || w.spec.owner.projectId === projectId)
        .filter((w) => !module || w.spec.owner.module === module)
        .map((w): WorkloadSummary => ({
          id: w.id,
          name: w.spec.name,
          kind: w.spec.kind,
          projectId: w.spec.owner.projectId ?? null,
          deploymentId: w.spec.owner.deploymentId ?? null,
          service: w.spec.owner.service ?? null,
          module: w.spec.owner.module ?? null,
          running: w.running,
        }))
    },
    specOf: (name) => (workloads.has(name) ? structuredClone(workloads.get(name)!.spec) : null),
    print(ref, ...lines) {
      const workload = must(ref)
      workload.output.push(...lines)
      for (const stream of followers.get(workload.spec.name) ?? []) {
        for (const line of lines) stream.write(`${line}\n`)
      }
    },
    onExec(handler) {
      execHandler = handler
    },
  }
}

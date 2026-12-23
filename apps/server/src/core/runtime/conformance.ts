// What every runtime must do (D78). The in-memory runtime runs this in every test run; the Docker
// runtime runs it against a real Docker when HANGAR_DOCKER_TESTS=1 (CI's integration job); the
// Kubernetes runtime (D86) runs it against a fake API always, and against k3s when HANGAR_K8S_TESTS=1.
import { describe, expect, it } from 'vitest'
import { ReplicasUnsupportedError, type Runtime, type WorkloadSpec } from './types.ts'

export interface ConformanceOptions {
  /** An image with `sh`, `echo` and `sleep`. */
  image: string
  network: string
  /** Called after each deploy, for a fake runtime to act as the workload would. */
  afterDeploy?(runtime: Runtime, name: string): void | Promise<void>
  timeoutMs?: number
  /** A restart gives a new workload with an output of its own, as a new Kubernetes pod is. */
  restartStartsAfresh?: boolean
}

export function runtimeConformance(
  label: string,
  makeRuntime: () => Runtime,
  options: ConformanceOptions,
) {
  const timeout = options.timeoutMs ?? 5000
  const prefix = `hangar-conformance-${Math.random().toString(36).slice(2, 7)}`
  const spec = (name: string, extra: Partial<WorkloadSpec> = {}): WorkloadSpec => ({
    name: `${prefix}-${name}`,
    kind: 'app',
    image: options.image,
    command: ['sh', '-c', 'echo ready; sleep 600'],
    env: { GREETING: 'hello' },
    owner: { projectId: `${prefix}-project`, deploymentId: `${prefix}-${name}-1` },
    fingerprint: 'abc123',
    resources: { memoryMb: 64, cpus: 0.5 },
    restart: 'no',
    network: options.network,
    ...extra,
  })

  describe(`runtime conformance: ${label}`, () => {
    const runtime = makeRuntime()
    async function deploy(s: WorkloadSpec) {
      const id = await runtime.deploy(s)
      await options.afterDeploy?.(runtime, s.name)
      return id
    }
    const eventually = async (check: () => Promise<boolean>) => {
      const until = Date.now() + timeout
      while (Date.now() < until) {
        if (await check()) return true
        await new Promise((r) => setTimeout(r, 100))
      }
      return check()
    }

    it(
      'deploys a workload that runs, carries its fingerprint and is listed by owner',
      async () => {
        const s = spec('deploy')
        const id = await deploy(s)
        expect(id).toBeTruthy()
        const status = await runtime.inspect(s.name)
        expect(status).toMatchObject({ running: true, fingerprint: 'abc123', oomKilled: false })
        const listed = await runtime.list({ kind: 'app', projectId: s.owner.projectId })
        expect(listed.map((w) => [w.name, w.deploymentId, w.running])).toContainEqual([
          s.name,
          s.owner.deploymentId,
          true,
        ])
        expect(await runtime.list({ kind: 'service', projectId: s.owner.projectId })).toEqual([])
        await runtime.remove(s.name)
      },
      timeout * 3,
    )

    it(
      'replaces a workload deployed again under the same name',
      async () => {
        const s = spec('replace')
        const first = await deploy(s)
        const second = await deploy({ ...s, fingerprint: 'def456' })
        expect(second).not.toBe(first)
        expect((await runtime.inspect(s.name))?.fingerprint).toBe('def456')
        const named = (await runtime.list({ kind: 'app', projectId: s.owner.projectId })).filter(
          (w) => w.name === s.name,
        )
        expect(named).toHaveLength(1)
        await runtime.remove(s.name)
      },
      timeout * 3,
    )

    it(
      'stops and starts again, and stopping twice is fine',
      async () => {
        const s = spec('stop')
        await deploy(s)
        await runtime.stop(s.name, 0)
        await runtime.stop(s.name, 0)
        expect((await runtime.inspect(s.name))?.running).toBe(false)
        const stopped = await runtime.stats(s.name)
        expect(stopped === null || stopped.memoryUsedBytes === 0).toBe(true)
        await runtime.start(s.name)
        expect((await runtime.inspect(s.name))?.running).toBe(true)
        await runtime.remove(s.name)
      },
      timeout * 3,
    )

    it(
      'removes a workload, and removing a missing one is fine',
      async () => {
        const s = spec('remove')
        await deploy(s)
        await runtime.remove(s.name, 0)
        expect(await runtime.inspect(s.name)).toBeNull()
        await runtime.remove(s.name)
        expect(await runtime.logTail(s.name, 10)).toEqual([])
        expect(await runtime.stats(s.name)).toBeNull()
      },
      timeout * 3,
    )

    it(
      'keeps what a workload printed before it last started apart',
      async () => {
        const s = spec('before')
        await deploy(s)
        const printed = async (beforeStart: boolean) =>
          (await runtime.logTail(s.name, 50, { beforeStart })).filter((l) => l === 'ready').length
        expect(await eventually(async () => (await printed(false)) === 1)).toBe(true)
        expect(await printed(true)).toBe(0)
        if (!options.restartStartsAfresh) {
          await runtime.restart(s.name, 0)
          await options.afterDeploy?.(runtime, s.name)
          expect(await eventually(async () => (await printed(false)) === 2)).toBe(true)
          expect(await printed(true)).toBe(1)
        }
        await runtime.remove(s.name)
      },
      timeout * 3,
    )

    it(
      'shows what a workload printed and runs commands inside it',
      async () => {
        const s = spec('output')
        await deploy(s)
        expect(
          await eventually(async () => (await runtime.logTail(s.name, 5)).includes('ready')),
        ).toBe(true)
        const result = await runtime.exec(s.name, ['sh', '-c', 'echo hi; exit 3'], timeout)
        expect(result).toEqual({ exitCode: 3, output: 'hi' })
        const controller = new AbortController()
        const stream = await runtime.logs(s.name, { tail: 5, signal: controller.signal })
        const first = await new Promise<string>((resolve) =>
          stream.once('data', (chunk: Buffer) => resolve(chunk.toString())),
        )
        expect(first).toContain('ready')
        controller.abort()
        await runtime.remove(s.name)
      },
      timeout * 3,
    )

    it('runs one copy, and says so when asked for more than it can run', async () => {
      const s = spec('scale')
      await deploy(s)
      await runtime.scale(s.name, 1)
      expect((await runtime.inspect(s.name))?.running).toBe(true)
      await runtime.scale(s.name, 3).catch((error: unknown) => {
        expect(error).toBeInstanceOf(ReplicasUnsupportedError)
      })
      await runtime.remove(s.name)
    })

    it('answers null for a workload that does not exist', async () => {
      expect(await runtime.inspect(`${prefix}-missing`)).toBeNull()
    })
  })
}

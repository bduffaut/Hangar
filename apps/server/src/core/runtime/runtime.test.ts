import Dockerode from 'dockerode'
import { describe, expect, it } from 'vitest'
import { createDocker } from '../../platform/docker.ts'
import { runtimeConformance } from './conformance.ts'
import { createDockerRuntime } from './docker.ts'
import { createMemoryRuntime } from './memory.ts'
import { ReplicasUnsupportedError } from './types.ts'

runtimeConformance('memory', createMemoryRuntime, {
  image: 'busybox',
  network: 'test',
  afterDeploy(runtime, name) {
    const memory = runtime as ReturnType<typeof createMemoryRuntime>
    memory.print(name, 'ready')
    memory.onExec(() => ({ exitCode: 3, output: 'hi' }))
  },
})

// Against a real Docker: CI's integration job, or locally with HANGAR_DOCKER_TESTS=1.
if (process.env.HANGAR_DOCKER_TESTS === '1') {
  runtimeConformance('docker', () => createDockerRuntime(createDocker(new Dockerode())), {
    image: process.env.HANGAR_DOCKER_TEST_IMAGE ?? 'busybox:1.37',
    network: 'bridge',
    timeoutMs: 20_000,
  })
}

describe('docker runtime', () => {
  it('refuses more than one copy until replicas land', async () => {
    const runtime = createDockerRuntime(createDocker(new Dockerode()))
    await expect(runtime.scale('anything', 2)).rejects.toBeInstanceOf(ReplicasUnsupportedError)
  })
})

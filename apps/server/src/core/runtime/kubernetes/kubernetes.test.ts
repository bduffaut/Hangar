import { describe, expect, it } from 'vitest'
import { runtimeConformance } from '../conformance.ts'
import type { WorkloadSpec } from '../types.ts'
import {
  clientFrame,
  createHttpKubeApi,
  exitCodeOf,
  frameReader,
  kubeConnectionFromEnv,
} from './api.ts'
import { createFakeKube, type FakeKube } from './fake.ts'
import { createKubernetesRuntime } from './runtime.ts'
import {
  deploymentManifest,
  kubeName,
  labelValue,
  networkPolicyManifest,
  parseCpu,
  parseMemory,
  serviceManifests,
} from './spec.ts'

const fakes = new WeakMap<object, FakeKube>()
runtimeConformance(
  'kubernetes (fake cluster)',
  () => {
    const fake = createFakeKube()
    const runtime = createKubernetesRuntime(fake, { pollMs: 5, readyTimeoutMs: 200 })
    fakes.set(runtime, fake)
    return runtime
  },
  {
    restartStartsAfresh: true,
    image: 'busybox',
    network: 'test',
    afterDeploy(runtime, name) {
      const fake = fakes.get(runtime)!
      fake.print(name, 'ready')
      fake.onExec(() => ({ exitCode: 3, output: 'hi' }))
    },
  },
)

// Against a real cluster, such as k3s on the computer: HANGAR_K8S_TESTS=1 with HANGAR_KUBE_SERVER
// and HANGAR_KUBE_TOKEN, or inside a pod with its service account.
if (process.env.HANGAR_K8S_TESTS === '1') {
  const connection = kubeConnectionFromEnv()
  if (!connection) throw new Error('HANGAR_K8S_TESTS=1 needs a cluster to talk to.')
  runtimeConformance(
    'kubernetes',
    () =>
      createKubernetesRuntime(createHttpKubeApi(connection), {
        namespace: process.env.HANGAR_KUBE_NAMESPACE ?? 'hangar',
      }),
    {
      restartStartsAfresh: true,
      image: process.env.HANGAR_DOCKER_TEST_IMAGE ?? 'busybox:1.37',
      network: 'conformance',
      timeoutMs: 60_000,
    },
  )
}

const base: WorkloadSpec = {
  name: 'hangar-app-jellyfin',
  kind: 'app',
  image: 'jellyfin/jellyfin:10.10',
  env: { TZ: 'Europe/Paris' },
  owner: { projectId: '0d3c5b1e-6a59-4c8e-9a1a-5d3b2a1c0f00', deploymentId: 'dep-1' },
  fingerprint: 'f1',
  resources: { memoryMb: 1024, cpus: 1.5, shmMb: 256 },
  network: 'hangar-apps-ben',
  extraNetworks: ['hangar-proxy'],
  aliases: ['jellyfin'],
  mounts: [
    { type: 'volume', source: 'hangar-data-jellyfin', target: '/config', readOnly: false },
    { type: 'bind', source: '/srv/media', target: '/media', readOnly: true },
  ],
  gpu: true,
  ports: [{ port: 8096, protocol: 'tcp', hostPort: 8096, hostIp: '192.168.1.10' }],
  healthCheck: {
    command: 'curl -f localhost:8096',
    intervalSeconds: 30,
    timeoutSeconds: 5,
    retries: 3,
    startSeconds: 20,
  },
}

describe('kubernetes names', () => {
  it('keeps a name Kubernetes takes and makes a safe, distinct one otherwise', () => {
    expect(kubeName('hangar-app-jellyfin')).toBe('hangar-app-jellyfin')
    const odd = kubeName('Hangar_App.Jellyfin')
    expect(odd).toMatch(/^[a-z][a-z0-9-]{0,62}$/)
    expect(odd).not.toBe(kubeName('hangar-app-jellyfin'))
    expect(kubeName('x'.repeat(100))).toHaveLength(63)
    expect(kubeName('1-starts-with-digit')).toMatch(/^[a-z]/)
  })

  it('cuts label values to what Kubernetes takes', () => {
    expect(labelValue('media')).toBe('media')
    const long = labelValue(`a${'b'.repeat(80)}`)
    expect(long.length).toBeLessThanOrEqual(63)
    expect(labelValue('needs space')).toMatch(/^[A-Za-z0-9._-]+$/)
  })

  it('reads cpu and memory quantities', () => {
    expect(parseCpu('250m')).toBe(0.25)
    expect(parseCpu('1500000n')).toBeCloseTo(0.0015)
    expect(parseCpu('2')).toBe(2)
    expect(parseMemory('512Mi')).toBe(512 * 1024 * 1024)
    expect(parseMemory('2048Ki')).toBe(2 * 1024 * 1024)
    expect(parseMemory('1000')).toBe(1000)
  })
})

describe('kubernetes manifests', () => {
  const manifest = deploymentManifest(base, 'gen1')
  const pod = manifest.spec.template.spec
  const container = pod.containers[0] as {
    securityContext: unknown
    resources: { limits: unknown }
    ports: unknown
    volumeMounts: unknown
    readinessProbe: unknown
  }

  it('runs one copy at a time, never privileged, with the app capabilities dropped', () => {
    expect(manifest.spec).toMatchObject({ replicas: 1, strategy: { type: 'Recreate' } })
    expect(container.securityContext).toEqual({
      privileged: false,
      allowPrivilegeEscalation: false,
      capabilities: { drop: ['NET_RAW', 'MKNOD', 'AUDIT_WRITE', 'SETFCAP'] },
    })
    expect(pod).toMatchObject({ enableServiceLinks: false, automountServiceAccountToken: false })
  })

  it('carries the owner, fingerprint and networks', () => {
    expect(manifest.metadata.labels).toMatchObject({
      'hangar.managed': 'true',
      'hangar.kind': 'app',
      'hangar.project': base.owner.projectId,
      'hangar.deployment': 'dep-1',
    })
    expect(manifest.metadata.annotations['hangar.fingerprint']).toBe('f1')
    expect(manifest.spec.template.metadata.labels).toMatchObject({
      'hangar.workload': 'hangar-app-jellyfin',
      'hangar.generation': 'gen1',
      'net.hangar/hangar-apps-ben': 'true',
      'net.hangar/hangar-proxy': 'true',
    })
  })

  it('maps resources, the graphics chip, ports, volumes and the health check', () => {
    expect(container.resources.limits).toEqual({
      memory: '1024Mi',
      cpu: '1500m',
      'nvidia.com/gpu': 1,
    })
    expect(container.ports).toEqual([
      { containerPort: 8096, protocol: 'TCP', hostPort: 8096, hostIP: '192.168.1.10' },
    ])
    expect(pod.volumes).toEqual([
      { name: 'v0', persistentVolumeClaim: { claimName: 'hangar-vol-hangar-data-jellyfin' } },
      { name: 'v1', hostPath: { path: '/srv/media' } },
      { name: 'shm', emptyDir: { medium: 'Memory', sizeLimit: '256Mi' } },
    ])
    expect(container.volumeMounts).toContainEqual({
      name: 'v1',
      mountPath: '/media',
      readOnly: true,
    })
    expect(container.readinessProbe).toEqual({
      exec: { command: ['sh', '-c', 'curl -f localhost:8096'] },
      periodSeconds: 30,
      timeoutSeconds: 5,
      failureThreshold: 3,
      initialDelaySeconds: 20,
    })
  })

  it('uses the entrypoint as the command and the command as its arguments', () => {
    const c = deploymentManifest({ ...base, entrypoint: ['sh', '-c'], command: ['echo hi'] }, 'g')
      .spec.template.spec.containers[0] as Record<string, unknown>
    expect(c.command).toEqual(['sh', '-c'])
    expect(c.args).toEqual(['echo hi'])
  })

  it('uses the computer network for host and gives it no Service', () => {
    const host = { ...base, network: 'host', extraNetworks: [] }
    expect(deploymentManifest(host, 'g').spec.template.spec).toMatchObject({
      hostNetwork: true,
      dnsPolicy: 'ClusterFirstWithHostNet',
    })
    expect(serviceManifests(host)).toEqual([])
  })

  it('answers to its name and aliases, and lets only its own networks in', () => {
    expect(serviceManifests(base).map((s) => s.metadata.name)).toEqual([
      'hangar-app-jellyfin',
      'jellyfin',
    ])
    expect(serviceManifests(base)[1]?.spec).toMatchObject({
      clusterIP: 'None',
      selector: { 'hangar.workload': 'hangar-app-jellyfin' },
    })
    expect(networkPolicyManifest('hangar-proxy').spec).toEqual({
      podSelector: { matchLabels: { 'net.hangar/hangar-proxy': 'true' } },
      policyTypes: ['Ingress'],
      ingress: [
        { from: [{ podSelector: { matchLabels: { 'net.hangar/hangar-proxy': 'true' } } }] },
      ],
    })
  })
})

describe('kubernetes runtime on the fake cluster', () => {
  const setup = () => {
    const fake = createFakeKube()
    return {
      fake,
      runtime: createKubernetesRuntime(fake, { pollMs: 1, readyTimeoutMs: 50, namespace: 'home' }),
    }
  }

  it('makes the networks, claims and Services a workload needs, and keeps the claim on removal', async () => {
    const { fake, runtime } = setup()
    await runtime.deploy(base)
    expect(
      fake
        .objects('networkpolicies')
        .map((p) => p.metadata.name)
        .sort(),
    ).toEqual(['hangar-net-hangar-apps-ben', 'hangar-net-hangar-proxy'])
    expect(fake.objects('persistentvolumeclaims').map((c) => c.metadata.name)).toEqual([
      'hangar-vol-hangar-data-jellyfin',
    ])
    expect(fake.objects('services')).toHaveLength(2)
    expect(
      fake.calls.every((c) => !c.includes('/namespaces/') || c.includes('/namespaces/home/')),
    ).toBe(true)
    await runtime.remove(base.name)
    expect(fake.objects('deployments')).toEqual([])
    expect(fake.objects('services')).toEqual([])
    expect(fake.objects('persistentvolumeclaims')).toHaveLength(1)
  })

  it('finds a workload by its id as well as its name', async () => {
    const { runtime } = setup()
    const id = await runtime.deploy(base)
    expect((await runtime.inspect(id))?.fingerprint).toBe('f1')
  })

  it('restarts into a new pod and reads usage from metrics-server', async () => {
    const { fake, runtime } = setup()
    await runtime.deploy(base)
    const before = fake.objects('pods')[0]?.metadata.name
    await runtime.restart(base.name, 0)
    const after = fake.objects('pods')
    expect(after).toHaveLength(1)
    expect(after[0]?.metadata.name).not.toBe(before)
    expect(await runtime.stats(base.name)).toEqual({ cpuPercent: 0, memoryUsedBytes: 0 })
    fake.setUsage(base.name, { cpu: '250m', memory: '128Mi' })
    expect(await runtime.stats(base.name)).toEqual({
      cpuPercent: 25,
      memoryUsedBytes: 128 * 1024 * 1024,
    })
  })

  it('runs more copies when asked, as a cluster can', async () => {
    const { fake, runtime } = setup()
    await runtime.deploy(base)
    await runtime.scale(base.name, 3)
    expect(fake.objects('pods')).toHaveLength(3)
    await runtime.scale(base.name, 0)
    expect((await runtime.inspect(base.name))?.running).toBe(false)
  })
})

describe('kubernetes exec stream', () => {
  it('reads frames split across chunks and of every length', () => {
    const seen: [number, string][] = []
    const read = frameReader((opcode, payload) => seen.push([opcode, payload.toString()]))
    const frame = (opcode: number, text: string) => {
      const payload = Buffer.from(text)
      const head =
        payload.length < 126
          ? Buffer.from([0x80 | opcode, payload.length])
          : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff])
      return Buffer.concat([head, payload])
    }
    const long = 'x'.repeat(300)
    const all = Buffer.concat([frame(2, '\u0001hi'), frame(2, long), frame(9, 'ping')])
    read(all.subarray(0, 3))
    read(all.subarray(3, 200))
    read(all.subarray(200))
    expect(seen).toEqual([
      [2, '\u0001hi'],
      [2, long],
      [9, 'ping'],
    ])
  })

  it('masks what it sends', () => {
    const frame = clientFrame(0xa, Buffer.from('ping'))
    expect(frame[0]).toBe(0x8a)
    expect(frame[1]).toBe(0x80 | 4)
    const mask = frame.subarray(2, 6)
    const body = Buffer.from(frame.subarray(6).map((b, i) => b ^ mask[i % 4]!))
    expect(body.toString()).toBe('ping')
  })

  it('reads the exit code from the status message', () => {
    expect(exitCodeOf({ status: 'Success' })).toBe(0)
    expect(
      exitCodeOf({
        status: 'Failure',
        details: { causes: [{ reason: 'ExitCode', message: '3' }] },
      }),
    ).toBe(3)
    expect(exitCodeOf(null)).toBe(1)
  })

  it('finds no cluster without settings or a service account', () => {
    expect(kubeConnectionFromEnv({})).toBeNull()
    expect(
      kubeConnectionFromEnv({ HANGAR_KUBE_SERVER: 'https://k3s:6443', HANGAR_KUBE_TOKEN: 't' }),
    ).toEqual({
      server: 'https://k3s:6443',
      token: 't',
    })
  })
})

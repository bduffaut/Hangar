// The runtime on a Kubernetes cluster such as k3s (D86). Each workload is a Deployment of one pod,
// found again by Hangar's labels. It meets the same conformance suite as the Docker runtime; the
// pieces that a cluster does differently (images, volumes' data, helper containers, nodes) are
// outside the runtime interface and stay on Docker until a cluster is there to build them on.
import { randomBytes } from 'node:crypto'
import { PassThrough } from 'node:stream'
import type {
  Runtime,
  WorkloadHealth,
  WorkloadKind,
  WorkloadRef,
  WorkloadSpec,
  WorkloadStatus,
  WorkloadSummary,
} from '../types.ts'
import type { KubeApi } from './api.ts'
import {
  KUBE_ANNOTATIONS,
  KUBE_LABELS,
  deploymentManifest,
  kubeName,
  labelValue,
  networkPolicyManifest,
  networksOf,
  parseCpu,
  parseMemory,
  selector,
  serviceManifests,
  volumeClaimManifest,
} from './spec.ts'

export interface KubernetesRuntimeOptions {
  namespace?: string
  /** How long deploy and start wait for the pod to run before answering anyway. */
  readyTimeoutMs?: number
  pollMs?: number
}

interface Meta {
  name: string
  uid?: string
  labels?: Record<string, string>
  annotations?: Record<string, string>
  creationTimestamp?: string
  deletionTimestamp?: string
}

interface KubeDeployment {
  metadata: Meta
  spec: {
    replicas?: number
    template: {
      metadata: { labels?: Record<string, string> }
      spec: {
        containers: {
          readinessProbe?: {
            initialDelaySeconds?: number
            periodSeconds?: number
            failureThreshold?: number
          }
        }[]
      }
    }
  }
}

interface ContainerState {
  running?: { startedAt?: string }
  waiting?: { reason?: string }
  terminated?: { exitCode?: number; reason?: string }
}

interface KubePod {
  metadata: Meta
  status?: {
    phase?: string
    containerStatuses?: {
      ready?: boolean
      restartCount?: number
      state?: ContainerState
      lastState?: ContainerState
    }[]
  }
}

class KubeError extends Error {
  constructor(
    readonly statusCode: number,
    what: string,
    body: unknown,
  ) {
    const message = (body as { message?: string } | null)?.message
    super(`Kubernetes could not ${what} (${statusCode})${message ? `: ${message}` : ''}`)
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function createKubernetesRuntime(
  api: KubeApi,
  options: KubernetesRuntimeOptions = {},
): Runtime {
  const ns = options.namespace ?? 'hangar'
  const readyTimeout = options.readyTimeoutMs ?? 120_000
  const poll = options.pollMs ?? 500
  const apps = `/apis/apps/v1/namespaces/${ns}/deployments`
  const core = `/api/v1/namespaces/${ns}`

  async function call(
    what: string,
    method: Parameters<KubeApi['request']>[0],
    path: string,
    body?: unknown,
    patch = false,
    allow: number[] = [],
  ) {
    const response = await api.request(method, path, body, { patch })
    if (response.status >= 400 && !allow.includes(response.status)) {
      throw new KubeError(response.status, what, response.body)
    }
    return response
  }

  async function findDeployment(ref: WorkloadRef): Promise<KubeDeployment | null> {
    const byName = await call(
      'read a workload',
      'GET',
      `${apps}/${kubeName(ref)}`,
      undefined,
      false,
      [404],
    )
    if (byName.status < 400) return byName.body as KubeDeployment
    // An id: the Deployment's uid.
    const all = await call(
      'list workloads',
      'GET',
      `${apps}?labelSelector=${KUBE_LABELS.managed}=true`,
    )
    const items = (all.body as { items?: KubeDeployment[] }).items ?? []
    return items.find((d) => d.metadata.uid === ref) ?? null
  }

  async function mustDeployment(ref: WorkloadRef) {
    const deployment = await findDeployment(ref)
    if (!deployment) {
      throw Object.assign(new Error(`No such workload: ${ref}`), { statusCode: 404 })
    }
    return deployment
  }

  /** The pod that stands for the workload now: of this deploy, not on its way out, newest. */
  async function currentPod(deployment: KubeDeployment): Promise<KubePod | null> {
    const labels = deployment.spec.template.metadata.labels ?? {}
    const match: Record<string, string> = { [KUBE_LABELS.workload]: deployment.metadata.name }
    const generation = labels[KUBE_LABELS.generation]
    if (generation) match[KUBE_LABELS.generation] = generation
    const response = await call('list pods', 'GET', `${core}/pods?labelSelector=${selector(match)}`)
    const pods = ((response.body as { items?: KubePod[] }).items ?? []).filter(
      (p) => !p.metadata.deletionTimestamp,
    )
    pods.sort((a, b) =>
      (b.metadata.creationTimestamp ?? '').localeCompare(a.metadata.creationTimestamp ?? ''),
    )
    return pods[0] ?? null
  }

  const isRunning = (pod: KubePod | null) =>
    pod?.status?.phase === 'Running' && !!pod.status.containerStatuses?.[0]?.state?.running

  async function waitFor(
    ref: string,
    check: (pod: KubePod | null, d: KubeDeployment | null) => boolean,
    ms: number,
  ) {
    const until = Date.now() + ms
    for (;;) {
      const deployment = await findDeployment(ref)
      const pod = deployment ? await currentPod(deployment) : null
      if (check(pod, deployment) || Date.now() >= until) return
      await sleep(poll)
    }
  }

  async function setReplicas(ref: WorkloadRef, replicas: number) {
    const deployment = await mustDeployment(ref)
    await call(
      'scale a workload',
      'PATCH',
      `${apps}/${deployment.metadata.name}`,
      { spec: { replicas } },
      true,
    )
    return deployment.metadata.name
  }

  async function removeDeployment(name: string, graceSeconds: number) {
    const query = `propagationPolicy=Foreground&gracePeriodSeconds=${Math.max(0, graceSeconds)}`
    await call('remove a workload', 'DELETE', `${apps}/${name}?${query}`, undefined, false, [404])
    const until = Date.now() + Math.max(0, graceSeconds) * 1000 + 60_000
    while (Date.now() < until) {
      const left = await call('read a workload', 'GET', `${apps}/${name}`, undefined, false, [404])
      if (left.status === 404) return
      await sleep(poll)
    }
  }

  async function removeServices(workload: string) {
    const response = await call(
      'list services',
      'GET',
      `${core}/services?labelSelector=${KUBE_LABELS.workload}=${workload}`,
    )
    for (const service of (response.body as { items?: { metadata: Meta }[] }).items ?? []) {
      await call(
        'remove a service',
        'DELETE',
        `${core}/services/${service.metadata.name}`,
        undefined,
        false,
        [404],
      )
    }
  }

  async function ensure(what: string, path: string, manifest: unknown) {
    await call(what, 'POST', path, manifest, false, [409])
  }

  function healthOf(
    deployment: KubeDeployment,
    pod: KubePod | null,
  ): { health: WorkloadHealth; failing: number } {
    const probe = deployment.spec.template.spec.containers[0]?.readinessProbe
    if (!probe) return { health: 'none', failing: 0 }
    const status = pod?.status?.containerStatuses?.[0]
    if (status?.ready) return { health: 'healthy', failing: 0 }
    const started = status?.state?.running?.startedAt
    const grace =
      ((probe.initialDelaySeconds ?? 0) +
        (probe.periodSeconds ?? 10) * (probe.failureThreshold ?? 3)) *
      1000
    if (!started || Date.now() - Date.parse(started) < grace)
      return { health: 'starting', failing: 0 }
    return { health: 'unhealthy', failing: probe.failureThreshold ?? 3 }
  }

  async function podFor(ref: WorkloadRef) {
    const deployment = await findDeployment(ref)
    return deployment ? currentPod(deployment) : null
  }

  return {
    kind: 'kubernetes',

    async deploy(spec: WorkloadSpec) {
      for (const network of networksOf(spec)) {
        await ensure(
          'make a network',
          `/apis/networking.k8s.io/v1/namespaces/${ns}/networkpolicies`,
          networkPolicyManifest(network),
        )
      }
      for (const mount of spec.mounts ?? []) {
        if (mount.type === 'volume') {
          await ensure(
            'make a volume',
            `${core}/persistentvolumeclaims`,
            volumeClaimManifest(mount.source),
          )
        }
      }
      const name = kubeName(spec.name)
      await removeDeployment(name, 0)
      await removeServices(name)
      const manifest = deploymentManifest(spec, randomBytes(4).toString('hex'))
      let created: { status: number; body: unknown } | null = null
      for (let attempt = 0; attempt < 20; attempt++) {
        created = await call('deploy a workload', 'POST', apps, manifest, false, [409])
        if (created.status !== 409) break
        await sleep(poll)
      }
      if (!created || created.status === 409) {
        throw new KubeError(409, 'deploy a workload', created?.body)
      }
      for (const service of serviceManifests(spec)) {
        await ensure('give a workload its name', `${core}/services`, service)
      }
      await waitFor(spec.name, isRunning, readyTimeout)
      return (created.body as KubeDeployment).metadata.uid ?? name
    },

    async scale(ref, replicas) {
      const name = await setReplicas(ref, Math.max(0, Math.floor(replicas)))
      if (replicas > 0) await waitFor(name, isRunning, readyTimeout)
    },

    async start(ref) {
      const name = await setReplicas(ref, 1)
      await waitFor(name, isRunning, readyTimeout)
    },

    async stop(ref, graceSeconds) {
      const deployment = await findDeployment(ref)
      if (!deployment) return
      const name = deployment.metadata.name
      if ((deployment.spec.replicas ?? 1) !== 0) {
        await call('stop a workload', 'PATCH', `${apps}/${name}`, { spec: { replicas: 0 } }, true)
      }
      await waitFor(name, (pod) => pod === null, Math.max(0, graceSeconds) * 1000 + 30_000)
    },

    async restart(ref, graceSeconds) {
      const deployment = await mustDeployment(ref)
      const name = deployment.metadata.name
      const before = (await currentPod(deployment))?.metadata.name
      await call(
        'restart a workload',
        'PATCH',
        `${apps}/${name}`,
        {
          spec: {
            replicas: Math.max(1, deployment.spec.replicas ?? 1),
            template: {
              metadata: {
                annotations: { [KUBE_ANNOTATIONS.restartedAt]: new Date().toISOString() },
              },
            },
          },
        },
        true,
      )
      await waitFor(
        name,
        (pod) => isRunning(pod) && pod?.metadata.name !== before,
        Math.max(0, graceSeconds) * 1000 + readyTimeout,
      )
    },

    async remove(ref, graceSeconds = 10) {
      const deployment = await findDeployment(ref)
      if (!deployment) return
      await removeDeployment(deployment.metadata.name, graceSeconds)
      await removeServices(deployment.metadata.name)
    },

    async inspect(ref): Promise<WorkloadStatus | null> {
      const deployment = await findDeployment(ref)
      if (!deployment) return null
      const pod = (deployment.spec.replicas ?? 1) > 0 ? await currentPod(deployment) : null
      const container = pod?.status?.containerStatuses?.[0]
      const state = container?.state
      const last = container?.lastState
      const { health, failing } = healthOf(deployment, pod)
      const started = state?.running?.startedAt
      return {
        running: isRunning(pod),
        restarting: state?.waiting?.reason === 'CrashLoopBackOff',
        restartCount: container?.restartCount ?? 0,
        exitCode: state?.terminated?.exitCode ?? last?.terminated?.exitCode ?? 0,
        startedAt: started ? new Date(started) : null,
        oomKilled: (state?.terminated ?? last?.terminated)?.reason === 'OOMKilled',
        health,
        failingStreak: failing,
        fingerprint: deployment.metadata.annotations?.[KUBE_ANNOTATIONS.fingerprint] || null,
      }
    },

    async logs(ref, { tail, signal }) {
      const deployment = await mustDeployment(ref)
      const pod = await currentPod(deployment)
      if (!pod) {
        const empty = new PassThrough()
        empty.end()
        return empty
      }
      return api.stream(
        `${core}/pods/${pod.metadata.name}/log?follow=true&tailLines=${Math.max(0, tail)}`,
        signal,
      )
    },

    async logTail(ref, lines, range = {}) {
      const pod = await podFor(ref)
      if (!pod) return []
      const response = await api.request(
        'GET',
        `${core}/pods/${pod.metadata.name}/log?tailLines=${Math.max(0, lines)}` +
          (range.since ? `&sinceTime=${encodeURIComponent(range.since.toISOString())}` : '') +
          (range.beforeStart ? '&previous=true' : ''),
      )
      if (response.status >= 400 || typeof response.body !== 'string') return []
      return response.body.split(/\r?\n/).filter((line) => line.length > 0)
    },

    async exec(ref, command, timeoutMs) {
      const deployment = await mustDeployment(ref)
      const pod = await currentPod(deployment)
      if (!isRunning(pod)) return { exitCode: 1, output: 'not running' }
      return api.exec(ns, pod!.metadata.name, command, timeoutMs)
    },

    async stats(ref) {
      const pod = await podFor(ref)
      if (!pod) return null
      if (!isRunning(pod)) return { cpuPercent: 0, memoryUsedBytes: 0 }
      // metrics-server, which k3s ships; without it the numbers are zero.
      const response = await api.request(
        'GET',
        `/apis/metrics.k8s.io/v1beta1/namespaces/${ns}/pods/${pod.metadata.name}`,
      )
      const usage = (
        response.body as { containers?: { usage?: { cpu?: string; memory?: string } }[] } | null
      )?.containers?.[0]?.usage
      if (response.status >= 400 || !usage) return { cpuPercent: 0, memoryUsedBytes: 0 }
      return {
        cpuPercent: Math.round(parseCpu(usage.cpu ?? '0') * 10_000) / 100,
        memoryUsedBytes: parseMemory(usage.memory ?? '0'),
      }
    },

    async list({ kind, projectId, module }) {
      const match: Record<string, string> = {
        [KUBE_LABELS.managed]: 'true',
        [KUBE_LABELS.kind]: kind,
      }
      if (projectId) match[KUBE_LABELS.project] = labelValue(projectId)
      if (module) match[KUBE_LABELS.module] = labelValue(module)
      const [deployments, pods] = await Promise.all([
        call('list workloads', 'GET', `${apps}?labelSelector=${selector(match)}`),
        call('list pods', 'GET', `${core}/pods?labelSelector=${selector(match)}`),
      ])
      const running = new Set<string>()
      for (const pod of (pods.body as { items?: KubePod[] }).items ?? []) {
        if (!pod.metadata.deletionTimestamp && isRunning(pod)) {
          running.add(
            `${pod.metadata.labels?.[KUBE_LABELS.workload]}/${pod.metadata.labels?.[KUBE_LABELS.generation]}`,
          )
        }
      }
      return ((deployments.body as { items?: KubeDeployment[] }).items ?? [])
        .filter((d) => !d.metadata.deletionTimestamp)
        .map((d): WorkloadSummary => {
          const annotations = d.metadata.annotations ?? {}
          let owner: WorkloadSpec['owner'] = {}
          try {
            owner = JSON.parse(annotations[KUBE_ANNOTATIONS.owner] ?? '{}') as WorkloadSpec['owner']
          } catch {
            // Labels still say who it belongs to.
          }
          const generation = d.spec.template.metadata.labels?.[KUBE_LABELS.generation]
          return {
            id: d.metadata.uid ?? d.metadata.name,
            name: annotations[KUBE_ANNOTATIONS.name] ?? d.metadata.name,
            kind: kind satisfies WorkloadKind,
            projectId: owner.projectId ?? null,
            deploymentId: owner.deploymentId ?? null,
            service: owner.service ?? null,
            module: owner.module ?? null,
            running: (d.spec.replicas ?? 1) > 0 && running.has(`${d.metadata.name}/${generation}`),
          }
        })
        .filter(
          (w) => (!projectId || w.projectId === projectId) && (!module || w.module === module),
        )
    },
  }
}

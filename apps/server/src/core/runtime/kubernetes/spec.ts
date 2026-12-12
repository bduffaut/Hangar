// How a workload becomes Kubernetes objects (D86): one Deployment with one container, a headless
// Service per name it answers to, a NetworkPolicy per Hangar network and a claim per named volume.
// Pure functions, so the mapping is tested without a cluster.
import { createHash } from 'node:crypto'
import type { WorkloadKind, WorkloadSpec } from '../types.ts'

/** The same keys the Docker runtime labels containers with, so both read alike. */
export const KUBE_LABELS = {
  managed: 'hangar.managed',
  kind: 'hangar.kind',
  project: 'hangar.project',
  deployment: 'hangar.deployment',
  service: 'hangar.service',
  module: 'hangar.module',
  /** On a pod and on the Services that point at it: the workload it belongs to. */
  workload: 'hangar.workload',
  /** On a pod: which deploy made it, so a replaced workload's leftover pods are never read. */
  generation: 'hangar.generation',
  /** On an alias Service: the alias it is for. */
  alias: 'hangar.alias',
} as const

export const KUBE_ANNOTATIONS = {
  /** The workload's own name, which a Kubernetes name may have had to shorten. */
  name: 'hangar.name',
  fingerprint: 'hangar.fingerprint',
  /** The owner as given, because label values are cut to 63 safe characters. */
  owner: 'hangar.owner',
  restartedAt: 'hangar.restarted-at',
} as const

/** A network's label on a pod: pods with the same one may reach each other. */
export const networkLabel = (network: string) => `net.hangar/${labelValue(network)}`

/** The capabilities the Docker runtime drops from apps, dropped here too. */
const APP_DROPPED_CAPABILITIES = ['NET_RAW', 'MKNOD', 'AUDIT_WRITE', 'SETFCAP']

const shortHash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 8)

/**
 * A name Kubernetes takes for a Deployment or a Service: lower case letters, digits and dashes,
 * starting with a letter, at most 63 long. A name that had to change gets a hash of the original,
 * so two names never become one.
 */
export function kubeName(name: string): string {
  let safe = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .replace(/-+$/, '')
  if (safe === name && safe.length <= 63) return safe
  safe = safe.slice(0, 54).replace(/-+$/, '')
  return `${safe || 'w'}-${shortHash(name)}`
}

/** A label value: at most 63 letters, digits, dots, dashes and underscores, alphanumeric at both ends. */
export function labelValue(value: string): string {
  const safe = value
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .slice(0, 63)
    .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')
  return safe === value
    ? safe
    : `${safe.slice(0, 54).replace(/[^A-Za-z0-9]+$/, '')}-${shortHash(value)}`
}

export const volumeClaimName = (source: string) => kubeName(`hangar-vol-${source}`)

/** `500` megabytes and `0.5` cores as Kubernetes writes them. */
export const quantities = {
  memory: (mb: number) => `${Math.max(1, Math.round(mb))}Mi`,
  cpu: (cores: number) => `${Math.max(1, Math.round(cores * 1000))}m`,
}

/** Reads `250m`, `1`, `1500000n` as cores. */
export function parseCpu(quantity: string): number {
  const match = /^([0-9.]+)([num]?)$/.exec(quantity)
  if (!match) return 0
  const value = Number(match[1])
  const unit = match[2]
  return unit === 'n'
    ? value / 1e9
    : unit === 'u'
      ? value / 1e6
      : unit === 'm'
        ? value / 1e3
        : value
}

/** Reads `512Mi`, `1Gi`, `2048Ki`, `1000000` as bytes. */
export function parseMemory(quantity: string): number {
  const match = /^([0-9.]+)([KMGT]i?|[kE]|)$/.exec(quantity)
  if (!match) return 0
  const powers: Record<string, number> = {
    '': 1,
    k: 1e3,
    K: 1e3,
    M: 1e6,
    G: 1e9,
    T: 1e12,
    Ki: 1024,
    Mi: 1024 ** 2,
    Gi: 1024 ** 3,
    Ti: 1024 ** 4,
  }
  return Math.round(Number(match[1]) * (powers[match[2] ?? ''] ?? 1))
}

export function ownerLabels(kind: WorkloadKind, owner: WorkloadSpec['owner']) {
  const labels: Record<string, string> = {
    [KUBE_LABELS.managed]: 'true',
    [KUBE_LABELS.kind]: kind,
  }
  if (owner.projectId) labels[KUBE_LABELS.project] = labelValue(owner.projectId)
  if (owner.deploymentId) labels[KUBE_LABELS.deployment] = labelValue(owner.deploymentId)
  if (owner.service) labels[KUBE_LABELS.service] = labelValue(owner.service)
  if (owner.module) labels[KUBE_LABELS.module] = labelValue(owner.module)
  return labels
}

/** Every network the workload joins; `host` is the computer's own and has no policy. */
export function networksOf(spec: WorkloadSpec): string[] {
  return [...new Set([spec.network, ...(spec.extraNetworks ?? [])])].filter((n) => n !== 'host')
}

/** The Deployment that runs a workload. `generation` marks the pods this deploy makes. */
export function deploymentManifest(spec: WorkloadSpec, generation: string) {
  const name = kubeName(spec.name)
  const host = spec.network === 'host'
  const owner = ownerLabels(spec.kind, spec.owner)
  const podLabels: Record<string, string> = {
    ...owner,
    [KUBE_LABELS.workload]: name,
    [KUBE_LABELS.generation]: generation,
  }
  for (const network of networksOf(spec)) podLabels[networkLabel(network)] = 'true'

  const volumes: Record<string, unknown>[] = []
  const volumeMounts: Record<string, unknown>[] = []
  const sources = new Map<string, string>()
  for (const mount of spec.mounts ?? []) {
    const key = `${mount.type}:${mount.source}`
    let volume = sources.get(key)
    if (!volume) {
      volume = `v${sources.size}`
      sources.set(key, volume)
      volumes.push(
        mount.type === 'volume'
          ? { name: volume, persistentVolumeClaim: { claimName: volumeClaimName(mount.source) } }
          : { name: volume, hostPath: { path: mount.source } },
      )
    }
    volumeMounts.push({ name: volume, mountPath: mount.target, readOnly: mount.readOnly })
  }
  for (const [i, device] of (spec.devices ?? []).entries()) {
    volumes.push({ name: `dev${i}`, hostPath: { path: device.path } })
    volumeMounts.push({ name: `dev${i}`, mountPath: device.mountPath })
  }
  if (spec.resources.shmMb) {
    volumes.push({
      name: 'shm',
      emptyDir: { medium: 'Memory', sizeLimit: quantities.memory(spec.resources.shmMb) },
    })
    volumeMounts.push({ name: 'shm', mountPath: '/dev/shm' })
  }

  const limits: Record<string, string | number> = {
    memory: quantities.memory(spec.resources.memoryMb),
  }
  if (spec.resources.cpus) limits.cpu = quantities.cpu(spec.resources.cpus)
  if (spec.gpu) limits['nvidia.com/gpu'] = 1

  const health = spec.healthCheck
  const container: Record<string, unknown> = {
    name: 'main',
    image: spec.image,
    ...(spec.entrypoint ? { command: spec.entrypoint } : {}),
    ...(spec.command ? { args: spec.command } : {}),
    env: Object.entries(spec.env).map(([key, value]) => ({ name: key, value })),
    resources: { limits },
    securityContext: {
      privileged: false,
      allowPrivilegeEscalation: false,
      ...(spec.kind === 'app' ? { capabilities: { drop: APP_DROPPED_CAPABILITIES } } : {}),
    },
    ...(volumeMounts.length ? { volumeMounts } : {}),
    ...(spec.ports?.length
      ? {
          ports: spec.ports.map((p) => ({
            containerPort: p.port,
            protocol: p.protocol.toUpperCase(),
            hostPort: p.hostPort,
            hostIP: p.hostIp,
          })),
        }
      : {}),
    ...(health
      ? {
          readinessProbe: {
            exec: { command: ['sh', '-c', health.command] },
            periodSeconds: Math.max(1, health.intervalSeconds),
            timeoutSeconds: Math.max(1, health.timeoutSeconds),
            failureThreshold: Math.max(1, health.retries),
            initialDelaySeconds: Math.max(0, health.startSeconds),
          },
        }
      : {}),
  }

  return {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: {
      name,
      labels: owner,
      annotations: {
        [KUBE_ANNOTATIONS.name]: spec.name,
        [KUBE_ANNOTATIONS.fingerprint]: spec.fingerprint ?? '',
        [KUBE_ANNOTATIONS.owner]: JSON.stringify(spec.owner),
      },
    },
    spec: {
      replicas: 1,
      // Never two at once: a volume is written by one, and a port is held by one.
      strategy: { type: 'Recreate' },
      selector: { matchLabels: { [KUBE_LABELS.workload]: name } },
      template: {
        metadata: { labels: podLabels, annotations: {} },
        spec: {
          // A Deployment's pods always restart; the restart policy is the cluster's own.
          restartPolicy: 'Always',
          enableServiceLinks: false,
          automountServiceAccountToken: false,
          terminationGracePeriodSeconds: 10,
          ...(host ? { hostNetwork: true, dnsPolicy: 'ClusterFirstWithHostNet' } : {}),
          containers: [container],
          ...(volumes.length ? { volumes } : {}),
        },
      },
    },
  }
}

/** Headless Services, so other pods find the workload by its name and its aliases as on Docker. */
export function serviceManifests(spec: WorkloadSpec) {
  if (spec.network === 'host') return []
  const workload = kubeName(spec.name)
  const names = [...new Set([workload, ...(spec.aliases ?? []).map(kubeName)])]
  return names.map((name) => ({
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name,
      labels: {
        ...ownerLabels(spec.kind, spec.owner),
        [KUBE_LABELS.workload]: workload,
        [KUBE_LABELS.alias]: name,
      },
    },
    spec: {
      clusterIP: 'None',
      publishNotReadyAddresses: true,
      selector: { [KUBE_LABELS.workload]: workload },
    },
  }))
}

/** Pods on a network take traffic only from pods on the same network, as a Docker network does. */
export function networkPolicyManifest(network: string) {
  const label = networkLabel(network)
  return {
    apiVersion: 'networking.k8s.io/v1',
    kind: 'NetworkPolicy',
    metadata: {
      name: kubeName(`hangar-net-${network}`),
      labels: { [KUBE_LABELS.managed]: 'true' },
    },
    spec: {
      podSelector: { matchLabels: { [label]: 'true' } },
      policyTypes: ['Ingress'],
      ingress: [{ from: [{ podSelector: { matchLabels: { [label]: 'true' } } }] }],
    },
  }
}

/** A claim for a named volume, kept when the workload goes, as Docker keeps named volumes. */
export function volumeClaimManifest(source: string, sizeGb = 1) {
  return {
    apiVersion: 'v1',
    kind: 'PersistentVolumeClaim',
    metadata: {
      name: volumeClaimName(source),
      labels: { [KUBE_LABELS.managed]: 'true' },
      annotations: { [KUBE_ANNOTATIONS.name]: source },
    },
    spec: {
      accessModes: ['ReadWriteOnce'],
      resources: { requests: { storage: `${sizeGb}Gi` } },
    },
  }
}

export const selector = (labels: Record<string, string>) =>
  Object.entries(labels)
    .map(([key, value]) => `${key}=${value}`)
    .join(',')

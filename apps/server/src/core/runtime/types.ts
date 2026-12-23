// The runtime (D78): how Hangar runs workloads, in words that do not depend on Docker. Docker
// implements it, and so does a Kubernetes runtime for k3s (D86), without the services that
// deploy, stop, watch and inspect apps changing.
//
// What stays outside on purpose: building images, Docker's volumes, pulling images and short-lived
// helper containers (backups, probes, moves). A cluster does each of those differently (a
// registry, PersistentVolumes, Jobs) and each gets its own interface when the cluster module comes.
import type { RestartPolicy } from '@hangar/shared'
import type { Readable } from 'node:stream'

/** What a workload is to Hangar: an app's container, a stack's service, or a module's service. */
export type WorkloadKind = 'app' | 'service' | 'module'

export interface WorkloadMount {
  /** A named volume kept by the runtime, or a folder on the computer. */
  type: 'volume' | 'bind'
  source: string
  target: string
  readOnly: boolean
}

export interface WorkloadHealthCheck {
  /** Run by a shell inside the workload; healthy when it exits 0. */
  command: string
  intervalSeconds: number
  timeoutSeconds: number
  retries: number
  startSeconds: number
}

export interface WorkloadSpec {
  /** Unique per runtime. Deploying a name that exists replaces it. */
  name: string
  kind: WorkloadKind
  image: string
  /** Instead of the image's own entrypoint, such as a shell that writes a config file first. */
  entrypoint?: string[]
  /** Instead of the image's own command. */
  command?: string[]
  env: Record<string, string>
  /** Who it belongs to, so it can be found again. */
  owner: { projectId?: string; deploymentId?: string; service?: string; module?: string }
  /**
   * A hash of what the workload was made from, read back by `inspect`, so a caller can tell
   * whether it must be replaced.
   */
  fingerprint?: string
  resources: {
    memoryMb: number
    /** A hard limit in cores, such as 0.5. Without it the workload shares the CPU by weight. */
    cpus?: number
    /** Shared memory, for databases that want more than the default. */
    shmMb?: number
  }
  restart?: RestartPolicy
  /** A network name, or 'host' for the computer's own network (Home Assistant). */
  network: string
  extraNetworks?: string[]
  /** Other names it answers to on `network`. */
  aliases?: string[]
  mounts?: WorkloadMount[]
  /** The graphics chip. */
  gpu?: boolean
  devices?: { path: string; mountPath: string }[]
  /** Published on one address of the computer only, never on all of them. */
  ports?: { port: number; protocol: 'tcp' | 'udp'; hostPort: number; hostIp: string }[]
  healthCheck?: WorkloadHealthCheck
}

/** A workload by its id or its name. */
export type WorkloadRef = string

export type WorkloadHealth = 'starting' | 'healthy' | 'unhealthy' | 'none'

export interface WorkloadStatus {
  running: boolean
  restarting: boolean
  /** Restarts by the restart policy: above zero means it crashed at least once. */
  restartCount: number
  exitCode: number
  startedAt: Date | null
  /** It last stopped because it ran out of memory. */
  oomKilled: boolean
  health: WorkloadHealth
  /** Health checks failed in a row. */
  failingStreak: number
  /** As deployed, or null. */
  fingerprint: string | null
}

export interface WorkloadSummary {
  id: string
  name: string
  kind: WorkloadKind
  projectId: string | null
  deploymentId: string | null
  service: string | null
  module: string | null
  running: boolean
}

export interface WorkloadStats {
  cpuPercent: number
  memoryUsedBytes: number
}

/** Which part of a workload's output to read (D104). */
export interface LogRange {
  /** Only what it printed after this. */
  since?: Date
  /** Only what it printed before it last started, such as why it crashed. */
  beforeStart?: boolean
}

export interface ExecResult {
  exitCode: number
  /** The end of what it printed. */
  output: string
}

export interface Runtime {
  readonly kind: 'docker' | 'memory' | 'kubernetes'
  /** Creates and starts it, replacing one with the same name. Returns its id. */
  deploy(spec: WorkloadSpec): Promise<string>
  /** How many copies run. Docker runs one per workload; an app's copies (D84) are workloads of their own. */
  scale(ref: WorkloadRef, replicas: number): Promise<void>
  start(ref: WorkloadRef): Promise<void>
  /** Already stopped or missing is fine. */
  stop(ref: WorkloadRef, graceSeconds: number): Promise<void>
  restart(ref: WorkloadRef, graceSeconds: number): Promise<void>
  /** Stops it (after `graceSeconds`) and removes it with its anonymous volumes. Missing is fine. */
  remove(ref: WorkloadRef, graceSeconds?: number): Promise<void>
  /** Null when it does not exist. */
  inspect(ref: WorkloadRef): Promise<WorkloadStatus | null>
  /** Follows its output from the last `tail` lines. Destroy the stream or abort to stop. */
  logs(ref: WorkloadRef, options: { tail: number; signal: AbortSignal }): Promise<Readable>
  /** The last `lines` lines of its output; none when it does not exist. */
  logTail(ref: WorkloadRef, lines: number, range?: LogRange): Promise<string[]>
  /** Runs a command inside it once. Still running after `timeoutMs` is exit code 124. */
  exec(ref: WorkloadRef, command: string[], timeoutMs: number): Promise<ExecResult>
  /** Null when it does not exist; nothing used (or null) while it is stopped. */
  stats(ref: WorkloadRef): Promise<WorkloadStats | null>
  list(selector: {
    kind: WorkloadKind
    projectId?: string
    module?: string
  }): Promise<WorkloadSummary[]>
}

export class ReplicasUnsupportedError extends Error {
  constructor(readonly runtime: string) {
    super(`The ${runtime} runtime runs one copy of each workload for now.`)
  }
}

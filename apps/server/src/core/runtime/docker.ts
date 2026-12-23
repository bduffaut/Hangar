// The runtime on one computer with Docker (D78). Each workload is one container, carrying
// Hangar's labels so it is found again by owner, never by name.
import type { Docker } from '../../platform/docker.ts'
import { LABELS } from '../../platform/docker.ts'
import {
  ReplicasUnsupportedError,
  type Runtime,
  type WorkloadKind,
  type WorkloadSummary,
} from './types.ts'

export function createDockerRuntime(docker: Docker): Runtime {
  return {
    kind: 'docker',
    deploy: (spec) => docker.runWorkload(spec),
    async scale(ref, replicas) {
      if (replicas === 1) return
      if (replicas === 0) return docker.stopContainer(ref, 10)
      throw new ReplicasUnsupportedError('docker')
    },
    start: (ref) => docker.startContainer(ref),
    stop: (ref, grace) => docker.stopContainer(ref, grace),
    restart: (ref, grace) => docker.restartContainer(ref, grace),
    remove: (ref, grace) => docker.removeContainer(ref, grace),
    inspect: (ref) => docker.containerState(ref),
    logs: (ref, { tail, signal }) => docker.followLogs(ref, tail, signal),
    logTail: (ref, lines, range) => docker.containerLogTail(ref, lines, range),
    exec: (ref, command, timeoutMs) => docker.execOnce(ref, command, timeoutMs),
    stats: (ref) => docker.containerStats(ref),
    async list({ kind, projectId, module }) {
      const containers =
        kind === 'app'
          ? await docker.listManagedApps(projectId)
          : kind === 'service'
            ? await docker.listManagedServices(projectId)
            : await docker.listManagedModules(module)
      return containers
        .filter((c) => !module || c.labels[LABELS.module] === module)
        .filter((c) => !projectId || c.projectId === projectId)
        .map((c): WorkloadSummary => ({
          id: c.id,
          name: c.name,
          kind: kind satisfies WorkloadKind,
          projectId: c.projectId,
          deploymentId: c.deploymentId,
          service: c.labels[LABELS.service] ?? null,
          module: c.labels[LABELS.module] ?? null,
          running: c.running,
        }))
    },
  }
}

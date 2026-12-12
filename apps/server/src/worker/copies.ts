// Several copies of one app behind its address, on one computer (D84). Each copy is a workload of
// its own, named after the deployment with `-r2`, `-r3`, so each is started, health-checked and
// routed by name like the first. Traefik spreads visits across the copies that run, and other
// apps of the account reach them all by the app's name.
import {
  effectiveReplicas,
  replicasProblem,
  type AppAdvancedSettings,
  type ReplicaFacts,
} from '@hangar/shared'
import type { Ctx } from '../context.ts'
import type { WorkloadStats, WorkloadSummary } from '../core/runtime/types.ts'
import { listAppDevices } from '../modules/devices/repo.ts'
import { listAppPorts } from '../modules/ports/repo.ts'
import { listAppVolumes } from '../modules/storage/repo.ts'

/** What decides whether a project can run as several copies, read from the database. */
export async function replicaFacts(
  ctx: Ctx,
  project: { id: string; web: boolean; hostNetwork: boolean },
): Promise<ReplicaFacts> {
  const [volumes, ports, devices] = await Promise.all([
    listAppVolumes(ctx.db, [project.id]),
    listAppPorts(ctx.db, [project.id]),
    listAppDevices(ctx.db, [project.id]),
  ])
  return {
    web: project.web,
    hostNetwork: project.hostNetwork,
    keptStorage: volumes.some((v) => !v.service),
    ports: ports.length,
    devices: devices.length,
  }
}

/** How many copies of the project run, and why only one when copies were asked for but cannot. */
export async function copiesOf(
  ctx: Ctx,
  project: { id: string; web: boolean; hostNetwork: boolean; advanced: AppAdvancedSettings },
): Promise<{ count: number; problem: string | null }> {
  const advanced = project.advanced ?? {}
  if ((advanced.replicas ?? 1) <= 1) return { count: 1, problem: null }
  const facts = await replicaFacts(ctx, project)
  return { count: effectiveReplicas(advanced, facts), problem: replicasProblem(facts) }
}

/**
 * One reading per app, for the dashboard and Instruments: the copies of its current deployment
 * added together. During a rolling deploy the old version runs for a moment too; when the current
 * deployment is known, only its copies count, otherwise every container of the app does.
 */
export function readingsByApp(
  workloads: Pick<WorkloadSummary, 'projectId' | 'deploymentId'>[],
  stats: (WorkloadStats | null)[],
  currentDeployment?: Map<string, string | null>,
): Map<string, WorkloadStats> {
  const current = (projectId: string) => currentDeployment?.get(projectId) ?? null
  const hasCurrent = new Set(
    workloads
      .filter((w, i) => w.projectId && stats[i] && w.deploymentId === current(w.projectId))
      .map((w) => w.projectId!),
  )
  const byApp = new Map<string, WorkloadStats>()
  workloads.forEach((w, i) => {
    const reading = stats[i]
    if (!reading || !w.projectId) return
    if (hasCurrent.has(w.projectId) && w.deploymentId !== current(w.projectId)) return
    const sum = byApp.get(w.projectId) ?? { cpuPercent: 0, memoryUsedBytes: 0 }
    byApp.set(w.projectId, {
      cpuPercent: sum.cpuPercent + reading.cpuPercent,
      memoryUsedBytes: sum.memoryUsedBytes + reading.memoryUsedBytes,
    })
  })
  return byApp
}

// What to do next with the queue (D90), worked out from what is true now. Nothing here touches the
// cluster or the database, so every rule can be tested on its own.
import type { ComputerState } from '@hangar/shared'
import { takesJobs } from './availability.ts'

export interface PlanComputer {
  id: string
  name: string
  node: string
  state: ComputerState
  /** Its node has joined the cluster and answers. */
  nodeReady: boolean
  cores: number
  memoryGb: number
  gpu: boolean
}

export interface PlanJob {
  id: string
  computerId: string | null
  status: 'waiting' | 'running'
  cores: number
  memoryGb: number
  gpu: boolean
  /** What the cluster says about a running job. */
  seen?: 'running' | 'succeeded' | 'failed' | 'missing'
}

export type Action =
  | { do: 'finish'; jobId: string; status: 'succeeded' | 'failed' }
  | { do: 'requeue'; jobId: string; why: 'in_use' | 'paused' | 'offline' | 'lost' }
  | { do: 'start'; jobId: string; computerId: string }

/** Memory and cores the computer keeps for itself and for k3s. */
export const RESERVED_GB = 1.5
export const RESERVED_CORES = 0.5

export const fits = (
  job: { cores: number; memoryGb: number; gpu: boolean },
  computer: { cores: number; memoryGb: number; gpu: boolean },
) =>
  job.cores <= computer.cores - RESERVED_CORES &&
  job.memoryGb <= computer.memoryGb - RESERVED_GB &&
  (!job.gpu || computer.gpu)

/** One job at a time on each computer, oldest first. `jobs` must be oldest first. */
export function plan(computers: PlanComputer[], jobs: PlanJob[]): Action[] {
  const actions: Action[] = []
  const byId = new Map(computers.map((c) => [c.id, c]))
  const busy = new Set<string>()
  for (const job of jobs) {
    if (job.status !== 'running') continue
    const computer = job.computerId ? byId.get(job.computerId) : undefined
    // A job that died on a computer someone came back to was stopped, whatever it looked like.
    const stopped = job.seen === 'failed' && computer && !takesJobs(computer.state)
    if ((job.seen === 'succeeded' || job.seen === 'failed') && !stopped) {
      actions.push({ do: 'finish', jobId: job.id, status: job.seen })
    } else if (!computer) {
      actions.push({ do: 'requeue', jobId: job.id, why: 'lost' })
    } else if (!takesJobs(computer.state)) {
      const why =
        computer.state === 'in_use' || computer.state === 'paused' ? computer.state : 'offline'
      actions.push({ do: 'requeue', jobId: job.id, why })
    } else if (job.seen === 'missing') {
      actions.push({ do: 'requeue', jobId: job.id, why: 'lost' })
    } else {
      busy.add(computer.id)
    }
  }
  for (const job of jobs) {
    if (job.status !== 'waiting') continue
    const computer = computers.find(
      (c) => takesJobs(c.state) && c.nodeReady && !busy.has(c.id) && fits(job, c),
    )
    if (!computer) continue
    busy.add(computer.id)
    actions.push({ do: 'start', jobId: job.id, computerId: computer.id })
  }
  return actions
}

// Whether a computer may run jobs right now (D90). Its script only reports what it sees; the
// decision is made here, so one rule covers every computer and it can be tested.
import type { AgentReport, ComputerState } from '@hangar/shared'

/** Without a report for this long, a computer counts as gone and its job goes back to the queue. */
export const STALE_AFTER_MS = 30_000

export interface ComputerRow {
  report: AgentReport | null
  reportedAt: Date | null
  awayUntil: Date | null
  awaySetAt: Date | null
  paused: boolean
  idleMinutes: number
}

/** Signed in to Windows, but its watcher says nothing about the mouse and keyboard. */
export const watcherMissing = (computer: ComputerRow): boolean =>
  !!computer.report?.signedIn && computer.report.idleSeconds === null

/** Someone signed in or unlocked after away mode was switched on: they are home. */
export function cameHome(computer: ComputerRow): boolean {
  const at = computer.report?.signedInAt
  if (!computer.awayUntil || !computer.awaySetAt || !at) return false
  return new Date(at).getTime() > computer.awaySetAt.getTime()
}

export function isAway(computer: ComputerRow, now: Date): boolean {
  return !!computer.awayUntil && computer.awayUntil > now && !cameHome(computer)
}

/** `idle` and `away` are the two states in which a computer takes jobs. */
export function availability(computer: ComputerRow, now: Date): ComputerState {
  const { report, reportedAt } = computer
  if (!report || !reportedAt) return 'never'
  if (now.getTime() - reportedAt.getTime() > STALE_AFTER_MS) return 'offline'
  if (computer.paused) return 'paused'
  if (!report.joined) return 'joining'
  if (isAway(computer, now)) return 'away'
  if (!report.signedIn) return 'idle'
  if (report.fullScreen || report.idleSeconds === null) return 'in_use'
  return report.idleSeconds >= computer.idleMinutes * 60 ? 'idle' : 'in_use'
}

export const takesJobs = (state: ComputerState) => state === 'idle' || state === 'away'

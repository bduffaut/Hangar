import type { RadarCheck, RadarSeverity } from '@hangar/shared'

/** What a sweep found this time, before the store gives it dates (D82). */
export interface Draft {
  check: RadarCheck
  /** What it is about, so the same thing found again is the same finding: a port, an app, an address. */
  subject: string
  severity: RadarSeverity
  title: string
  detail: string
  steps: string[]
  projectId: string | null
  /** A change Hangar can make; `id` names the code in module.ts that makes it. */
  fix: { id: string; label: string; effect: string } | null
}

export const findingKey = (d: Pick<Draft, 'check' | 'subject'>) => `${d.check}:${d.subject}`

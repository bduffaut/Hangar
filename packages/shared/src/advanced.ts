// Advanced overrides of an app's defaults (progressive disclosure): each is optional, and an app
// without any runs exactly as it did before they existed. Kept in projects.advanced and in the
// app's `advanced:` section of hangar.yml.
import { z } from 'zod'

/** What Docker does when the app's process exits. */
export const RESTART_POLICIES = ['unless-stopped', 'always', 'on-failure', 'no'] as const
export type RestartPolicy = (typeof RESTART_POLICIES)[number]

export interface AppAdvancedSettings {
  /** CPU limit in cores, like 1.5. */
  cpus?: number
  restart?: RestartPolicy
  /** The path the health check requests. */
  healthPath?: string
  /** How long a new version has to answer, in seconds. */
  healthTimeoutSeconds?: number
  /** Replaces the build step Railpack detected. */
  buildCommand?: string
  /** Replaces the start command Railpack detected. */
  startCommand?: string
  /** How many copies of the app run behind its address (D84). One when left out. */
  replicas?: number
}

/** The limits on each override, the same in the dashboard, the API and hangar.yml. */
export const HEALTH_TIMEOUT_SECONDS = { min: 5, max: 1800 } as const
export const HEALTH_PATH_PATTERN = /^\/[^\s?#]*$/
/** Copies of one app on one computer (D84). */
export const REPLICAS = { min: 1, max: 8 } as const

/** The overrides as the dashboard sends them: the whole set, replacing what was there. */
export const appAdvancedInput = z
  .object({
    cpus: z.number().positive().max(256).optional(),
    restart: z.enum(RESTART_POLICIES).optional(),
    healthPath: z
      .string()
      .max(200)
      .regex(HEALTH_PATH_PATTERN, { error: 'Enter a path like /healthz.' })
      .optional(),
    healthTimeoutSeconds: z
      .number()
      .int()
      .min(HEALTH_TIMEOUT_SECONDS.min, { error: 'Give it at least 5 seconds.' })
      .max(HEALTH_TIMEOUT_SECONDS.max, { error: 'At most 30 minutes.' })
      .optional(),
    buildCommand: z.string().trim().min(1).max(500).optional(),
    startCommand: z.string().trim().min(1).max(500).optional(),
    replicas: z
      .number()
      .int()
      .min(REPLICAS.min, { error: 'Run at least one copy.' })
      .max(REPLICAS.max, { error: 'At most 8 copies on one computer.' })
      .optional(),
  })
  .strict()

/** Drops overrides that say nothing, so an app with none stores `{}`. One copy is the default. */
export function cleanAdvanced(input: AppAdvancedSettings): AppAdvancedSettings {
  return Object.fromEntries(
    Object.entries(input).filter(
      ([key, value]) => value !== undefined && value !== '' && !(key === 'replicas' && value === 1),
    ),
  ) as AppAdvancedSettings
}

/** What decides whether an app can run as several copies (D84). */
export interface ReplicaFacts {
  web: boolean
  hostNetwork: boolean
  /** Storage of its own that it keeps, not a stack part's and not a library. */
  keptStorage: boolean
  /** Ports it opens on the computer (D51). */
  ports: number
  /** USB devices (D55). */
  devices: number
}

/**
 * Why an app must run as one copy, or null when several are fine. Copies share one address and
 * the account's network; they cannot share storage, a port on the computer or a USB stick.
 */
export function replicasProblem(facts: ReplicaFacts): string | null {
  if (!facts.web) return 'Only a web app can run as several copies, since they share its address.'
  if (facts.hostNetwork) return 'An app on the computer’s own network runs as one copy.'
  if (facts.ports) {
    return 'An app that opens ports on the computer runs as one copy, since two cannot open the same port.'
  }
  if (facts.devices) return 'An app with a USB device runs as one copy.'
  if (facts.keptStorage) {
    return 'An app that keeps its own storage runs as one copy, so two never write the same files at once. Keep the data in a database part or add-on instead.'
  }
  return null
}

/** How many copies actually run: what was asked for, or one when something rules copies out. */
export function effectiveReplicas(advanced: AppAdvancedSettings, facts: ReplicaFacts): number {
  const asked = advanced.replicas ?? 1
  return asked > 1 && replicasProblem(facts) ? 1 : asked
}

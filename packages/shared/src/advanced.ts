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
}

/** The limits on each override, the same in the dashboard, the API and hangar.yml. */
export const HEALTH_TIMEOUT_SECONDS = { min: 5, max: 1800 } as const
export const HEALTH_PATH_PATTERN = /^\/[^\s?#]*$/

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
  })
  .strict()

/** Drops overrides that say nothing, so an app with none stores `{}`. */
export function cleanAdvanced(input: AppAdvancedSettings): AppAdvancedSettings {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined && value !== ''),
  ) as AppAdvancedSettings
}

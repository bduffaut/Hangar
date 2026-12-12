// Advanced overrides of an app's defaults (progressive disclosure): each is optional, and an app
// without any runs exactly as it did before they existed. Kept in projects.advanced and in the
// app's `advanced:` section of hangar.yml.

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

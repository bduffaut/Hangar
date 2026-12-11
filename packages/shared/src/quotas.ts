import { z } from 'zod'

// Quotas per account (D64): how much of the computer one account's apps may take. Admins have no
// limits. `null` means no limit for that one.

export const quotaShape = z.object({
  /** The memory all its apps and their add-ons may reserve together. */
  memoryMb: z.int().min(128).max(1_048_576).nullable(),
  /** How many apps and projects it may have. */
  apps: z.int().min(0).max(1000).nullable(),
  /** How much its kept folders may hold. Measured, not enforced on disk: new installs stop. */
  storageGb: z.int().min(1).max(100_000).nullable(),
})
export type Quota = z.infer<typeof quotaShape>

/** A sensible start for an invited member on a small home server. */
export const DEFAULT_MEMBER_QUOTA: Quota = { memoryMb: 4096, apps: 10, storageGb: 50 }
export const NO_QUOTA: Quota = { memoryMb: null, apps: null, storageGb: null }

export interface QuotaUsage {
  memoryMb: number
  apps: number
  storageBytes: number
}

export type QuotaProblem = 'memory' | 'apps' | 'storage'

/** Which limit a change would cross, or null when it fits. */
export function quotaProblem(
  quota: Quota,
  usage: QuotaUsage,
  change: { addMemoryMb?: number; addApps?: number },
): QuotaProblem | null {
  const addApps = change.addApps ?? 0
  const addMemory = change.addMemoryMb ?? 0
  if (quota.apps !== null && addApps > 0 && usage.apps + addApps > quota.apps) return 'apps'
  if (quota.memoryMb !== null && addMemory > 0 && usage.memoryMb + addMemory > quota.memoryMb)
    return 'memory'
  // Storage cannot be capped on disk; once over, nothing new may be added until some is freed.
  if (
    quota.storageGb !== null &&
    (addApps > 0 || addMemory > 0) &&
    usage.storageBytes >= quota.storageGb * 1024 ** 3
  )
    return 'storage'
  return null
}

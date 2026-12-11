import {
  type PeopleAppsView,
  NO_QUOTA,
  type Quota,
  type QuotaProblem,
  quotaProblem,
  type QuotaUsage,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import { getUser, listUsersWithCounts } from '../users/repo.ts'
import { listProjects, listProjectsOf } from '../projects/repo.ts'
import { listLatestDeployments } from '../deployments/repo.ts'
import { getSettings } from '../settings/repo.ts'
import { listAppVolumes } from '../storage/repo.ts'
import { keptVolumeName, volumeSizes } from '../storage/service.ts'
import { stackServices } from '../../worker/stack.ts'

// Quotas per account (D64): checked on the server whenever something would take more of the
// computer (a new app, more memory, an add-on). Admins have none.

/** The limits that apply to an account: its own, the default for members, or none for admins. */
export async function quotaOf(ctx: Ctx, userId: string): Promise<Quota> {
  const user = await getUser(ctx.db, userId)
  if (!user || user.role === 'admin') return NO_QUOTA
  return user.quota ?? (await getSettings(ctx.db)).memberQuota
}

/** What an account's apps reserve now: memory (with their services), how many, and storage. */
export async function quotaUsage(ctx: Ctx, userId: string): Promise<QuotaUsage> {
  const projects = await listProjectsOf(ctx.db, userId)
  const memoryMb = projects.reduce(
    (sum, p) =>
      sum +
      p.memoryLimitMb +
      stackServices(ctx, p).reduce((total, service) => total + service.memoryLimitMb, 0),
    0,
  )
  const [volumes, sizes] = await Promise.all([
    listAppVolumes(
      ctx.db,
      projects.map((p) => p.id),
    ),
    volumeSizes(ctx),
  ])
  const names = new Map(projects.map((p) => [p.id, p.name]))
  const storageBytes = volumes.reduce(
    (sum, v) => sum + (sizes.get(keptVolumeName(names.get(v.projectId)!, v)) ?? 0),
    0,
  )
  return { memoryMb, apps: projects.length, storageBytes }
}

const PROBLEMS: Record<QuotaProblem, (quota: Quota) => [string, string]> = {
  apps: (q) => [
    `Your account can have ${q.apps} apps, and it has that many already.`,
    'Delete an app you no longer use, or ask an admin for a bigger quota.',
  ],
  memory: (q) => [
    `That would reserve more than the ${q.memoryMb} MB of memory your account may use.`,
    'Give an app less memory under its Settings, stop using one, or ask an admin for more.',
  ],
  storage: (q) => [
    `Your apps' kept folders hold more than the ${q.storageGb} GB your account may use.`,
    'Delete data you no longer need, or ask an admin for more room.',
  ],
}

/** Refuses a change that would take an account past its quota. */
export async function checkQuota(
  ctx: Ctx,
  userId: string,
  change: { addMemoryMb?: number; addApps?: number },
): Promise<void> {
  const quota = await quotaOf(ctx, userId)
  if (quota.apps === null && quota.memoryMb === null && quota.storageGb === null) return
  const problem = quotaProblem(quota, await quotaUsage(ctx, userId), change)
  if (!problem) return
  const [message, hint] = PROBLEMS[problem](quota)
  throw new UserError(409, 'over_quota', message, hint)
}

/**
 * Every account with its apps' names and states, for a teacher or the owner of a shared computer
 * (D64). Nothing inside an app (logs, env vars, addresses) is shown, as D30 keeps those private.
 */
export async function peopleApps(ctx: Ctx): Promise<PeopleAppsView> {
  const people = await listUsersWithCounts(ctx.db)
  const projects = await listProjects(ctx.db)
  const latest = await listLatestDeployments(
    ctx.db,
    projects.map((p) => p.id),
  )
  return Promise.all(
    people.map(async (person) => ({
      userId: person.id,
      username: person.username,
      role: person.role,
      limits: await quotaOf(ctx, person.id),
      usage: await quotaUsage(ctx, person.id),
      apps: projects
        .filter((p) => p.ownerId === person.id)
        .map((p) => {
          const last = latest.find((d) => d.projectId === p.id)
          const state =
            p.desiredState === 'stopped'
              ? ('stopped' as const)
              : !last
                ? ('new' as const)
                : last.status === 'failed' && !p.currentDeploymentId
                  ? ('failed' as const)
                  : ['queued', 'building', 'deploying'].includes(last.status)
                    ? ('deploying' as const)
                    : p.currentDeploymentId
                      ? ('running' as const)
                      : ('failed' as const)
          return {
            name: p.name,
            kind: p.kind,
            catalogId: p.catalogId,
            state,
            memoryLimitMb: p.memoryLimitMb,
          }
        }),
    })),
  )
}

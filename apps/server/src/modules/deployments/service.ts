import {
  ACTIVE_DEPLOYMENT_STATUSES,
  canTransition,
  type DeploymentStatus,
  type DeploymentTrigger,
  isTerminal,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { configSync } from '../../core/config/sync.ts'
import { notFound, UserError } from '../../errors.ts'
import { getProject, type Project, updateProject } from '../projects/repo.ts'
import { canUse } from '../teams/service.ts'
import { getGithubToken } from '../settings/secrets.ts'
import {
  type Deployment,
  type DeploymentPatch,
  getDeployment,
  insertQueuedDeployment,
  listDeployments,
  listLogs,
  listOwnerDeploymentsByStatus,
  markDeploymentLive,
  type NewDeployment,
  updateDeploymentStatus,
} from './repo.ts'
import { deploymentView } from './views.ts'

export class DeploymentError extends UserError {
  constructor(message: string) {
    super(409, 'deployment_conflict', message)
  }
}

async function publishStatus(
  ctx: Ctx,
  deployment: Pick<Deployment, 'id' | 'projectId' | 'status'>,
) {
  await ctx.events.publish('deployment_status', {
    deploymentId: deployment.id,
    projectId: deployment.projectId,
    status: deployment.status,
  })
}

/** Every status change goes through here so it is checked, conditional, and announced. */
export async function transition(
  ctx: Ctx,
  id: string,
  from: DeploymentStatus,
  to: DeploymentStatus,
  patch: DeploymentPatch = {},
): Promise<Deployment | null> {
  if (!canTransition(from, to)) throw new Error(`Invalid deployment transition ${from} → ${to}`)
  const row = await updateDeploymentStatus(ctx.db, id, from, to, patch)
  if (row) await publishStatus(ctx, row)
  return row
}

/**
 * deploying → ready, and the deployment becomes the project's live one, atomically. A deploy or
 * rollback by hand also marks the app as running, which `hangar.yml` holds as `state` (D76). That
 * happens here in the worker, after the API request that queued it has already written the file,
 * so the file is written again; otherwise it would still say `state: stopped`, and a full
 * `hangar config apply` would stop the app.
 */
export async function goLive(ctx: Ctx, deployment: Deployment) {
  const outcome = await markDeploymentLive(ctx.db, deployment)
  if (outcome === 'live') {
    await publishStatus(ctx, { ...deployment, status: 'ready' })
    if (deployment.trigger === 'manual' || deployment.trigger === 'rollback') {
      configSync(ctx).scheduleExport()
    }
  }
  return outcome
}

/**
 * Sends the worker job for a queued deployment. Sending twice is harmless: the worker only runs a
 * deployment it can move out of `queued`, which happens once.
 */
export async function sendJob(ctx: Ctx, deployment: Pick<Deployment, 'id' | 'trigger'>) {
  const queue = deployment.trigger === 'rollback' ? 'deploy' : 'build'
  await ctx.queue.send(queue, { deploymentId: deployment.id })
}

/** Inserts a queued deployment (superseding any still waiting), announces it, and sends its job. */
async function enqueue(ctx: Ctx, values: NewDeployment): Promise<Deployment> {
  const { deployment, superseded } = await insertQueuedDeployment(ctx.db, values)
  // The poller compares the branch head with this, so a manual or webhook deploy is not repeated.
  if (values.trigger !== 'rollback') {
    await updateProject(ctx.db, values.projectId, { lastSeenSha: values.commitSha })
  }
  for (const id of superseded) {
    await publishStatus(ctx, { id, projectId: values.projectId, status: 'cancelled' })
  }
  await publishStatus(ctx, deployment)
  await sendJob(ctx, deployment)
  return deployment
}

/** Queues a build of `commitSha`. A deployment still waiting for the same project is superseded. */
export async function queueDeployment(
  ctx: Ctx,
  project: Project,
  options: { commitSha: string; trigger: Exclude<DeploymentTrigger, 'rollback'> },
): Promise<Deployment> {
  return enqueue(ctx, {
    projectId: project.id,
    commitSha: options.commitSha,
    branch: project.branch,
    trigger: options.trigger,
  })
}

/**
 * Queues a deploy of what the project follows: the tip of its branch, or for an image app the
 * image as it is now (pulled when the deployment runs, so its digest is recorded then).
 */
export async function queueBranchHead(
  ctx: Ctx,
  project: Project,
  trigger: Exclude<DeploymentTrigger, 'rollback'>,
): Promise<Deployment> {
  if (project.kind === 'image') {
    return enqueue(ctx, {
      projectId: project.id,
      commitSha: '',
      commitMessage: project.image,
      branch: '',
      trigger,
    })
  }
  const token = await getGithubToken(ctx, project.ownerId)
  const sha = await ctx.git.headOf(project.repoUrl, project.branch, token)
  if (!sha)
    throw new DeploymentError(`Branch "${project.branch}" was not found in ${project.repoUrl}`)
  return queueDeployment(ctx, project, { commitSha: sha, trigger })
}

/** Queues a redeploy of an earlier ready deployment's image, without rebuilding. */
export async function queueRollback(ctx: Ctx, source: Deployment): Promise<Deployment> {
  if (source.status !== 'ready' || !source.imageTag) {
    throw new DeploymentError('Only a deployment that went live can be rolled back to')
  }
  if (!(await ctx.docker.imageExists(source.imageTag))) {
    throw new UserError(
      409,
      'image_missing',
      'The image for this deployment has been cleaned up, so it cannot be rolled back to.',
      'Hangar keeps the five most recent successful images per project.',
    )
  }
  return enqueue(ctx, {
    projectId: source.projectId,
    commitSha: source.commitSha,
    commitMessage: source.commitMessage,
    commitAuthor: source.commitAuthor,
    branch: source.branch,
    imageTag: source.imageTag,
    trigger: 'rollback',
    sourceDeploymentId: source.id,
  })
}

/**
 * A queued deployment is cancelled directly. A building one is cancelled by the worker running it,
 * which kills the build. Once a deployment is deploying it can no longer be cancelled.
 */
export async function requestCancel(ctx: Ctx, deploymentId: string): Promise<void> {
  const deployment = await getDeployment(ctx.db, deploymentId)
  if (!deployment) throw notFound('Deployment')
  if (deployment.status === 'queued') {
    const row = await transition(ctx, deploymentId, 'queued', 'cancelled', {
      failureCode: 'cancelled_by_user',
      finishedAt: new Date(),
    })
    if (row) return
  }
  if (deployment.status === 'queued' || deployment.status === 'building') {
    await ctx.events.publish('deployment_cancel', { deploymentId })
    return
  }
  throw new DeploymentError(`A ${deployment.status} deployment cannot be cancelled`)
}

/** Cancels the project's deployment that is waiting or building. Returns it. */
export async function cancelActive(ctx: Ctx, project: Project): Promise<Deployment> {
  // At most one deployment per project is queued and one in progress, so the newest few suffice.
  const active = (await listDeployments(ctx.db, project.id, 5)).find((d) => !isTerminal(d.status))
  if (!active) throw new DeploymentError(`${project.name} has nothing to cancel`)
  await requestCancel(ctx, active.id)
  return active
}

/** Cancels every deployment of the project still waiting or building (before deleting it). */
export async function cancelAllActive(ctx: Ctx, project: Project): Promise<void> {
  for (const deployment of await listDeployments(ctx.db, project.id, 5)) {
    if (isTerminal(deployment.status) || deployment.status === 'deploying') continue
    await requestCancel(ctx, deployment.id).catch((error: unknown) => {
      ctx.log.warn({ err: error, deployment: deployment.id }, 'Could not cancel a deployment')
    })
  }
}

// Reads for the API.

export const findDeployment = (ctx: Ctx, id: string) => getDeployment(ctx.db, id)

/**
 * The deployment, if `userId` can use its project (D85). Anyone else gets the same as for a
 * missing one.
 */
export async function ownedDeployment(ctx: Ctx, userId: string, id: string): Promise<Deployment> {
  const deployment = await getDeployment(ctx.db, id)
  const project = deployment && (await getProject(ctx.db, deployment.projectId))
  if (!deployment || !project || !(await canUse(ctx, userId, project))) {
    throw notFound('Deployment')
  }
  return deployment
}

export const listProjectDeployments = (ctx: Ctx, projectId: string, limit: number) =>
  listDeployments(ctx.db, projectId, limit)

/** The account's deployments still in progress. */
export const listActiveDeployments = (ctx: Ctx, ownerId: string) =>
  listOwnerDeploymentsByStatus(ctx.db, ownerId, [...ACTIVE_DEPLOYMENT_STATUSES])

export const logsAfter = (ctx: Ctx, deploymentId: string, afterSeq: number) =>
  listLogs(ctx.db, deploymentId, afterSeq)

export async function deploymentViewOf(ctx: Ctx, deployment: Deployment) {
  const project = await getProject(ctx.db, deployment.projectId)
  return deploymentView(deployment, project?.currentDeploymentId ?? null)
}

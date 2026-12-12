import {
  appHostname,
  defaultDomain,
  isValidBranchName,
  PROJECT_NAME_MAX_LENGTH,
} from '@hangar/shared'
import { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { queueDeployment } from '../deployments/service.ts'
import { getEnv, setEnv } from '../env-vars/service.ts'
import { insertProject, listProjects, type Project, updateProject } from '../projects/repo.ts'
import { deleteProject, usableHostnames } from '../projects/service.ts'
import { checkQuota } from '../quotas/service.ts'
import { getSettings } from '../settings/repo.ts'
import { insertServiceVolumes, listAppVolumes, replaceAppStorage } from '../storage/repo.ts'

// Preview deploys (D73). With previews on, each pull request opened from a branch of the app's own
// repository gets an app of its own: the same settings and env vars, fresh storage, the pull
// request's branch, and an address of its own. A new push to the branch deploys it again, and
// closing the pull request removes it with its data. Pull requests from forks never get one: their
// code would run with the app's env vars.

const SHA = /^[0-9a-f]{40}$/

export const pullRequestEvent = z.object({
  action: z.string(),
  number: z.number().int().positive(),
  pull_request: z.object({
    head: z.object({
      ref: z.string().min(1).max(255),
      sha: z.string(),
      repo: z.object({ full_name: z.string() }).nullable(),
    }),
  }),
  repository: z.object({ full_name: z.string() }),
})
export type PullRequestEvent = z.infer<typeof pullRequestEvent>

/** blog-pr-12, shortened to fit a name, always ending with the pull request's number. */
export function previewName(app: string, number: number): string {
  const suffix = `-pr-${number}`
  return `${app.slice(0, PROJECT_NAME_MAX_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`
}

export type PreviewOutcome =
  | { kind: 'ignored'; reason: string }
  | { kind: 'deployed'; preview: string; deployment: number }
  | { kind: 'removed'; preview: string }

async function findPreview(ctx: Ctx, parent: Project, number: number) {
  return (
    (await listProjects(ctx.db)).find(
      (p) => p.previewOf === parent.id && p.previewNumber === number,
    ) ?? null
  )
}

/** Makes the preview app for pull request `number`: the parent's settings, without its data. */
async function createPreview(ctx: Ctx, parent: Project, number: number, branch: string) {
  await checkQuota(ctx, parent.ownerId, { addApps: 1, addMemoryMb: parent.memoryLimitMb })
  const name = previewName(parent.name, number)
  const domain = parent.hostnames.length ? defaultDomain(await getSettings(ctx.db)) : null
  const hostnames = domain ? await usableHostnames(ctx, 'member', [appHostname(name, domain)]) : []
  const preview = await insertProject(ctx.db, {
    ownerId: parent.ownerId,
    // A shared app's previews are shared with the same team (D85).
    teamId: parent.teamId,
    name,
    kind: 'source',
    repoUrl: parent.repoUrl,
    branch,
    rootDir: parent.rootDir,
    port: parent.port,
    memoryLimitMb: parent.memoryLimitMb,
    buildTimeoutMinutes: parent.buildTimeoutMinutes,
    strategy: parent.strategy,
    web: parent.web,
    trackVisitors: false,
    // The parent's webhook deploys it; it never polls or has a webhook of its own.
    triggerMode: 'manual',
    hostnames,
    addons: parent.addons,
    services: parent.services,
    previewOf: parent.id,
    previewNumber: number,
  })
  const volumes = await listAppVolumes(ctx.db, [parent.id])
  await replaceAppStorage(ctx.db, preview.id, {
    volumes: volumes
      .filter((v) => !v.service)
      .map((v) => ({ name: v.name, mountPath: v.mountPath, libraryId: null })),
  })
  await insertServiceVolumes(
    ctx.db,
    preview.id,
    volumes
      .filter((v) => v.service)
      .map((v) => ({ service: v.service!, name: v.name, mountPath: v.mountPath })),
  )
  const env = await getEnv(ctx, parent.id)
  if (Object.keys(env).length) await setEnv(ctx, preview.id, env)
  return preview
}

/** What a pull request event from the parent's webhook does to its previews. */
export async function handlePullRequest(
  ctx: Ctx,
  parent: Project,
  event: PullRequestEvent,
): Promise<PreviewOutcome> {
  const existing = await findPreview(ctx, parent, event.number)
  if (event.action === 'closed') {
    if (!existing) return { kind: 'ignored', reason: 'no preview for this pull request' }
    await deleteProject(ctx, existing, 'delete')
    return { kind: 'removed', preview: existing.name }
  }
  if (!['opened', 'reopened', 'synchronize'].includes(event.action)) {
    return { kind: 'ignored', reason: `action ${event.action}` }
  }
  if (!parent.previews) return { kind: 'ignored', reason: 'previews are off for this app' }
  const head = event.pull_request.head
  if (head.repo?.full_name.toLowerCase() !== event.repository.full_name.toLowerCase()) {
    return { kind: 'ignored', reason: 'pull requests from forks get no preview' }
  }
  if (!SHA.test(head.sha)) return { kind: 'ignored', reason: 'not a commit' }
  if (!isValidBranchName(head.ref)) return { kind: 'ignored', reason: 'not a branch Hangar uses' }
  let preview = existing
  if (!preview) {
    try {
      preview = await createPreview(ctx, parent, event.number, head.ref)
    } catch (error) {
      ctx.log.warn({ err: error, app: parent.name, pr: event.number }, 'No preview made')
      return { kind: 'ignored', reason: error instanceof Error ? error.message : 'not made' }
    }
  } else if (preview.branch !== head.ref) {
    await updateProject(ctx.db, preview.id, { branch: head.ref })
    preview = { ...preview, branch: head.ref }
  }
  const deployment = await queueDeployment(ctx, preview, { commitSha: head.sha, trigger: 'push' })
  return { kind: 'deployed', preview: preview.name, deployment: deployment.number }
}

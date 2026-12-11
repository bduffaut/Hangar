import {
  type CreateStarterInput,
  PROJECT_NAME_MAX_LENGTH,
  STARTERS,
  checkProjectName,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import { GithubError } from '../../platform/github.ts'
import { queueDeployment } from '../deployments/service.ts'
import { getProjectByName } from '../projects/repo.ts'
import { createProject, type ProjectOwner } from '../projects/service.ts'
import { getGithubToken } from '../settings/secrets.ts'
import { starterFiles } from './files.ts'

// Starter templates (D72): a new repository in the person's own GitHub with a small working app
// in it, made with their own connection, then an app on Hangar that follows it.

/** An app name from a repository's name: lower case, dashes, unique on this Hangar. */
export async function appNameFor(ctx: Ctx, repoName: string): Promise<string> {
  const base =
    repoName
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, PROJECT_NAME_MAX_LENGTH - 3)
      .replace(/-$/, '') || 'app'
  for (let n = 1; n < 100; n++) {
    const name = n === 1 ? base : `${base}-${n}`
    if (!checkProjectName(name) && !(await getProjectByName(ctx.db, name))) return name
  }
  throw new UserError(409, 'name_taken', 'Choose another repository name.')
}

function starterFailure(error: unknown, repoName: string): never {
  if (error instanceof GithubError) {
    if (error.status === 422) {
      throw new UserError(
        409,
        'repo_exists',
        `You already have a repository named ${repoName} on GitHub.`,
        'Choose another name.',
      )
    }
    if (error.status === 401 || error.status === 403 || error.status === 404) {
      throw new UserError(
        400,
        'github_cannot_create',
        'Your GitHub connection is not allowed to make repositories.',
        'Make an empty repository on GitHub yourself and publish it from this page, or connect GitHub again with permission to create repositories.',
      )
    }
  }
  throw new UserError(
    502,
    'github_unavailable',
    'GitHub did not answer as expected. Try again in a minute.',
  )
}

export async function createStarter(ctx: Ctx, owner: ProjectOwner, input: CreateStarterInput) {
  const starter = STARTERS.find((s) => s.id === input.starter)!
  const token = await getGithubToken(ctx, owner.id)
  if (!token) {
    throw new UserError(
      409,
      'github_not_connected',
      'Connect GitHub under Account to start from a template.',
    )
  }
  const name = await appNameFor(ctx, input.repoName)
  const repo = await ctx.github
    .createRepoWithFiles(token, {
      name: input.repoName,
      private: input.private,
      description: `${starter.name} app, deployed with Hangar`,
      files: starterFiles(starter.id, input.repoName),
    })
    .catch((error: unknown) => starterFailure(error, input.repoName))
  const { project } = await createProject(ctx, owner, {
    name,
    repoUrl: repo.url,
    branch: repo.defaultBranch,
  })
  await queueDeployment(ctx, project, { commitSha: repo.headSha, trigger: 'manual' })
  return project
}

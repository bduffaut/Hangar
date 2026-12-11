// Preview deploys (D73): a pull request from a branch of the app's repository gets an app of its
// own, deployed from its branch with the app's env vars and fresh storage, removed when it closes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getEnv, setEnv } from '../../src/modules/env-vars/service.ts'
import { handlePullRequest } from '../../src/modules/previews/service.ts'
import { getProject, getProjectByName } from '../../src/modules/projects/repo.ts'
import { createFixtureRepo, createHarness } from './harness.ts'
import { getDeploymentByNumber } from '../../src/modules/deployments/repo.ts'

const h = createHarness()
const repo = createFixtureRepo(h.runId)
let v1: string

beforeAll(async () => {
  await h.start()
  v1 = repo.commit('Fixtures v1')
})

afterAll(async () => {
  await h.close()
  repo.remove()
})

const event = (action: string, fork = false) => ({
  action,
  number: 4,
  pull_request: {
    head: {
      ref: 'main',
      sha: v1,
      repo: { full_name: fork ? 'someone/fork' : 'you/site' },
    },
  },
  repository: { full_name: 'you/site' },
})

describe('preview deploys (D73)', () => {
  it('builds a preview of a pull request, ignores forks, and removes it when closed', async () => {
    const parent = await h.createProject('site', {
      repoUrl: repo.url,
      rootDir: 'dockerfile-app',
      triggerMode: 'webhook',
    })
    await setEnv(h.ctx, parent.id, { SECRET: 'kept for previews' })

    // Off by default.
    expect((await handlePullRequest(h.ctx, parent, event('opened'))).kind).toBe('ignored')

    const on = { ...(await getProject(h.ctx.db, parent.id))!, previews: true }
    expect((await handlePullRequest(h.ctx, on, event('opened', true))).kind).toBe('ignored')

    const outcome = await handlePullRequest(h.ctx, on, event('opened'))
    expect(outcome.kind).toBe('deployed')
    const preview = (await getProjectByName(h.ctx.db, `${parent.name}-pr-4`))!
    expect(preview.previewOf).toBe(parent.id)
    expect(await getEnv(h.ctx, preview.id)).toEqual({ SECRET: 'kept for previews' })
    const deployment = await getDeploymentByNumber(
      h.ctx.db,
      preview.id,
      (outcome as { deployment: number }).deployment,
    )
    expect((await h.waitForEnd(deployment!)).status).toBe('ready')

    expect((await handlePullRequest(h.ctx, on, event('closed'))).kind).toBe('removed')
    expect(await getProjectByName(h.ctx.db, preview.name)).toBeNull()
  })
})

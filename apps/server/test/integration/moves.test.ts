// Moving an app to another Hangar (D71): export writes its settings, env vars and kept folders
// into one encrypted file, and import makes the app again from it, data and all.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { queueDeployment } from '../../src/modules/deployments/service.ts'
import { getEnv, setEnv } from '../../src/modules/env-vars/service.ts'
import { exportApp, importApp, takeDownload } from '../../src/modules/moves/service.ts'
import { getProject, getProjectByName } from '../../src/modules/projects/repo.ts'
import { deleteProject } from '../../src/modules/projects/service.ts'
import { replaceAppStorage } from '../../src/modules/storage/repo.ts'
import { createFixtureRepo, createHarness, eventually } from './harness.ts'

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

describe('moving an app (D71)', () => {
  it('carries its env vars and its kept folder to a new app, and refuses a wrong passphrase', async () => {
    const owner = { id: await h.ownerId(), role: 'admin' as const }
    const project = await h.createProject('mover', {
      repoUrl: repo.url,
      rootDir: 'stateful-app',
      strategy: 'recreate',
    })
    await replaceAppStorage(h.ctx.db, project.id, {
      volumes: [{ name: 'data', mountPath: '/data' }],
    })
    await setEnv(h.ctx, project.id, { GREETING: 'hello from the first Hangar' })
    const first = await h.waitForEnd(
      await queueDeployment(h.ctx, project, { commitSha: v1, trigger: 'manual' }),
    )
    expect(first.failureReason).toBeNull()
    expect((await h.fetchApp(project.name)).body).toContain('starts=1')

    const passphrase = 'a long passphrase for moving'
    const exported = await exportApp(
      h.ctx,
      owner.id,
      (await getProject(h.ctx.db, project.id))!,
      passphrase,
    )
    expect(exported.bytes).toBeGreaterThan(0)
    const download = await takeDownload(h.ctx, owner.id, exported.downloadId)
    expect(download).not.toBeNull()
    // Once only.
    expect(await takeDownload(h.ctx, owner.id, exported.downloadId)).toBeNull()

    await expect(
      importApp(h.ctx, owner, download!.file, 'not the passphrase at all', 'mover-two'),
    ).rejects.toThrow('could not be opened')
    expect(await getProjectByName(h.ctx.db, 'mover-two')).toBeNull()

    const moved = await importApp(h.ctx, owner, download!.file, passphrase, 'mover-two')
    await download!.done()
    const copy = (await getProject(h.ctx.db, moved.projectId))!
    expect(await getEnv(h.ctx, copy.id)).toEqual({ GREETING: 'hello from the first Hangar' })
    // The copy starts with the first app's kept folder: its second start, not its first.
    await eventually(async () => {
      expect((await h.fetchApp(copy.name)).body).toContain('starts=2')
    }, 600_000)

    await deleteProject(h.ctx, (await getProject(h.ctx.db, copy.id))!, 'delete')
  })
})

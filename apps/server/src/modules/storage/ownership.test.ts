import { describe, expect, it, vi } from 'vitest'
import type { Ctx } from '../../context.ts'
import type { Project } from '../projects/repo.ts'
import { cleanStorage, dataVolumeName, deleteAppVolumes, volumeOwnership } from './service.ts'

const rows = vi.hoisted(() => ({ volumes: [] as unknown[], libraries: [] as unknown[] }))
vi.mock('./repo.ts', async (original) => ({
  ...(await original<object>()),
  listAppVolumes: async () => rows.volumes,
  listLibraries: async () => rows.libraries,
}))

const removed: string[] = []
const ctx = {
  docker: {
    inspectDataVolume: async (name: string) =>
      name === 'hangar-data-blog-a-data' ? { ownerId: 'victim', device: null } : null,
    removeVolume: async (name: string) => void removed.push(name),
  },
} as unknown as Ctx

describe('volumes whose names collide', () => {
  // App "blog" with folder "a-data" and app "blog-a" with folder "data" share one name.
  const attacker = { id: 'p', name: 'blog', ownerId: 'attacker' } as Project

  it('belong to the account that made them', async () => {
    const name = dataVolumeName('blog', 'a-data')
    expect(name).toBe(dataVolumeName('blog-a', 'data'))
    expect(await volumeOwnership(ctx, attacker, name)).toBe('others')
    expect(await volumeOwnership(ctx, { ownerId: 'victim' }, name)).toBe('ours')
  })

  it('are not deleted with another account’s app', async () => {
    rows.volumes = [{ name: 'a-data', libraryId: null, service: null }]
    await deleteAppVolumes(ctx, attacker)
    expect(removed).toEqual([])
  })
})

describe('a library an admin shared read-only', () => {
  const library = { libraryId: 'lib', mountPath: '/photos', writable: false }
  const current = { libraries: [library], gpu: false }
  rows.libraries = [{ id: 'lib', name: 'Photos', writable: true, storage: false }]

  it('stays as it is for members', async () => {
    const clean = (change: object) =>
      cleanStorage(ctx, 'member', { libraries: [{ ...library, ...change }] }, current)
    await expect(clean({})).resolves.toBeTruthy()
    await expect(clean({ writable: true })).rejects.toThrow('Only an admin')
    await expect(clean({ mountPath: '/etc/app' })).rejects.toThrow('Only an admin')
  })
})

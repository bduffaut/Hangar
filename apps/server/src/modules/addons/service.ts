import { randomBytes } from 'node:crypto'
import {
  type AddonKind,
  addonEnvToAdd,
  addonEnvToRemove,
  CONTAINER_STOP_GRACE_SECONDS,
  findAddon,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { projectLockKey, withAdvisoryLock } from '../../db/lock.ts'
import { conflict, notFound, UserError } from '../../errors.ts'
import { serviceContainerName } from '../../platform/names.ts'
import { getEnv, setEnv } from '../env-vars/service.ts'
import { getProject, type Project, updateProject } from '../projects/repo.ts'
import { deleteAppVolumeRow, insertServiceVolumes, listAppVolumes } from '../storage/repo.ts'
import { deleteAppVolume } from '../storage/service.ts'
import { checkQuota } from '../quotas/service.ts'

// Add-ons (D63): a database or cache a project gets in one click. It runs as a service of the
// project's stack (D44), so it lives on the project's private network, is reachable by its name
// (`postgres`), keeps its files in a kept folder, and is never routed. Its connection details go
// into the project's env vars, so the next deploy can use them.

export interface AddonResult {
  project: Project
  /** Env var names the project already had, kept as they were instead of the add-on's values. */
  kept: string[]
}

/** Catalog apps arrive with what they need; add-ons are for what people deploy themselves. */
function checkCanHaveAddons(project: Project): void {
  if (project.catalogId) {
    throw new UserError(
      400,
      'addons_not_here',
      'Apps from the catalog come with the databases they need.',
      'Add-ons are for projects you deploy from your code or from an image.',
    )
  }
}

export async function addAddon(ctx: Ctx, project: Project, kind: AddonKind): Promise<AddonResult> {
  checkCanHaveAddons(project)
  const addon = findAddon(kind)
  if (!addon) throw notFound('Add-on')
  return withAdvisoryLock(ctx.db, projectLockKey(project.id), async () => {
    const fresh = (await getProject(ctx.db, project.id)) ?? project
    if (fresh.addons.includes(kind)) {
      throw conflict('addon_exists', `${fresh.name} already has ${addon.name}.`)
    }
    await checkQuota(ctx, fresh.ownerId, { addMemoryMb: addon.service.memoryLimitMb })
    const volumes = await listAppVolumes(ctx.db, [fresh.id])
    for (const volume of addon.service.volumes) {
      if (volumes.some((v) => v.name === volume.name)) {
        throw conflict(
          'volume_taken',
          `${fresh.name} already has a kept folder named "${volume.name}".`,
          `Rename or remove that folder under Storage, then add ${addon.name} again.`,
        )
      }
    }
    const env = await getEnv(ctx, fresh.id)
    // A password the project already holds under the add-on's name is the one its data was made
    // with (an add-on removed with its data kept, then added back), so it is reused.
    const password = addon.secret ? (env[addon.secret] ?? randomBytes(24).toString('hex')) : ''
    const { add, kept } = addonEnvToAdd(addon, password, env)
    await insertServiceVolumes(
      ctx.db,
      fresh.id,
      addon.service.volumes.map((v) => ({
        service: addon.service.name,
        name: v.name,
        mountPath: v.mountPath,
      })),
    )
    await setEnv(ctx, fresh.id, { ...env, ...add })
    await updateProject(ctx.db, fresh.id, { addons: [...fresh.addons, kind] })
    return { project: (await getProject(ctx.db, fresh.id))!, kept }
  })
}

/**
 * Removes an add-on: its container, the env vars it gave (unless changed since), and with
 * `data: 'delete'`, its files. Kept data comes back if the same add-on is added again, since its
 * password stays in the project's env.
 */
export async function removeAddon(
  ctx: Ctx,
  project: Project,
  kind: AddonKind,
  data: 'keep' | 'delete',
): Promise<Project> {
  const addon = findAddon(kind)
  if (!addon || !project.addons.includes(kind)) throw notFound('Add-on')
  return withAdvisoryLock(ctx.db, projectLockKey(project.id), async () => {
    // Stopped gracefully: a database whose data is kept must shut down cleanly.
    await ctx.docker
      .removeContainer(
        serviceContainerName(project.name, addon.service.name),
        CONTAINER_STOP_GRACE_SECONDS,
      )
      .catch(() => {})
    const env = await getEnv(ctx, project.id)
    const drop = new Set(addonEnvToRemove(addon, env))
    // The password stays with kept data, so adding it back opens the same database.
    if (data === 'keep' && addon.secret) drop.delete(addon.secret)
    await setEnv(
      ctx,
      project.id,
      Object.fromEntries(Object.entries(env).filter(([k]) => !drop.has(k))),
    )
    for (const volume of addon.service.volumes) {
      if (data === 'delete') await deleteAppVolume(ctx, project, volume.name)
      await deleteAppVolumeRow(ctx.db, project.id, volume.name)
    }
    await updateProject(ctx.db, project.id, { addons: project.addons.filter((k) => k !== kind) })
    return (await getProject(ctx.db, project.id))!
  })
}

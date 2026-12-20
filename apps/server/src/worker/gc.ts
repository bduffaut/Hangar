import {
  ACTIVE_DEPLOYMENT_STATUSES,
  IMAGES_KEPT_PER_PROJECT,
  isTerminal,
  LOGS_KEPT_PER_PROJECT,
} from '@hangar/shared'
import { readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import type { Ctx } from '../context.ts'
import { listDeploymentsByStatus, listImages, pruneLogs } from '../modules/deployments/repo.ts'
import { deleteExpiredSessions } from '../modules/auth/repo.ts'
import { deleteExpiredLinks } from '../modules/users/repo.ts'
import { listProjects } from '../modules/projects/repo.ts'
import { appImageRepository, ownerBuilderName } from '../platform/names.ts'

/** Versions kept for rolling back an app that runs a published image. */
const IMAGE_APP_IMAGES_KEPT = 2

/** BuildKit cache unused for a week goes; the rest is capped at 10 GiB. */
const BUILD_CACHE_UNUSED_HOURS = 24 * 7
// Per account, shared by all its apps. An app built on CUDA (PyTorch) has a 6 to 7 GB layer on
// its own; at 10 GB that layer was trimmed after every build and downloaded again each deploy.
const BUILD_CACHE_MAX_BYTES = 25 * 1024 ** 3

/**
 * Keeps each project's newest rollback-able images plus any a current or in-flight deployment needs,
 * prunes old build logs, and removes build directories nothing is using.
 */
export async function collectGarbage(ctx: Ctx): Promise<void> {
  let removedImages = 0
  for (const project of await listProjects(ctx.db)) {
    const images = await listImages(ctx.db, project.id)
    // Published images are often large (Jellyfin is over a gigabyte): keep fewer of them.
    const kept = project.kind === 'image' ? IMAGE_APP_IMAGES_KEPT : IMAGES_KEPT_PER_PROJECT
    // Keep the newest images a rollback could use (ready deployments), the live one, and any an
    // in-flight deployment is building or about to run. Failed builds do not take a slot.
    // A rollback reuses its source's image, so slots count distinct images, not deployments.
    const keep = new Set<string>()
    const rollbackable = new Set<string>()
    for (const image of images) {
      const tag = image.imageTag!
      const recent = image.status === 'ready' && (rollbackable.has(tag) || rollbackable.size < kept)
      if (recent) rollbackable.add(tag)
      if (recent || image.id === project.currentDeploymentId || !isTerminal(image.status)) {
        keep.add(tag)
      }
    }
    for (const tag of await ctx.docker.listTags(appImageRepository(project.name))) {
      if (keep.has(tag)) continue
      try {
        await ctx.docker.removeImage(tag)
        removedImages++
      } catch (error) {
        // Usually still used by a container; it will go on a later run.
        ctx.log.debug({ err: error, image: tag }, 'Kept an image that could not be removed')
      }
    }
  }

  // Images of deleted projects, e.g. from a build that finished after its project was deleted.
  const repositories = new Set((await listProjects(ctx.db)).map((p) => appImageRepository(p.name)))
  for (const tag of await ctx.docker.listAppImageTags()) {
    if (repositories.has(tag.slice(0, tag.lastIndexOf(':')))) continue
    await ctx.docker.removeImage(tag).then(
      () => removedImages++,
      (error: unknown) => ctx.log.debug({ err: error, image: tag }, 'Kept an orphaned image'),
    )
  }

  const prunedLogs = await pruneLogs(ctx.db, LOGS_KEPT_PER_PROJECT)
  const removedDirs = await sweepBuildDirs(ctx)
  const expiredSessions = await deleteExpiredSessions(ctx.db)
  await deleteExpiredLinks(ctx.db)
  const cacheLimits = { unusedForHours: BUILD_CACHE_UNUSED_HOURS, maxBytes: BUILD_CACHE_MAX_BYTES }
  for (const ownerId of new Set((await listProjects(ctx.db)).map((p) => p.ownerId))) {
    await ctx.builder
      .pruneCache(ownerBuilderName(ownerId), cacheLimits)
      .catch((error: unknown) => ctx.log.warn({ err: error }, 'Could not trim a build cache'))
  }
  ctx.log.info({ removedImages, prunedLogs, removedDirs, expiredSessions }, 'Cleanup finished')
}

/** Removes build directories that do not belong to a deployment still in progress. */
export async function sweepBuildDirs(ctx: Ctx): Promise<number> {
  const entries = await readdir(ctx.config.buildDir).catch(() => [])
  if (entries.length === 0) return 0
  const active = new Set(
    (await listDeploymentsByStatus(ctx.db, [...ACTIVE_DEPLOYMENT_STATUSES])).map((d) => d.id),
  )
  let removed = 0
  for (const entry of entries) {
    if (active.has(entry)) continue
    await rm(path.join(ctx.config.buildDir, entry), { recursive: true, force: true })
    removed++
  }
  return removed
}

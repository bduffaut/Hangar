import {
  checkLibraryPath,
  checkMountPath,
  driveFolder,
  foldersOverlap,
  isMemberCatalogApp,
  libraryPathProblemCopy,
  type LibraryView,
  MAX_LIBRARIES,
  type StorageView,
  type UserRole,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { listAppDevices } from '../devices/repo.ts'
import { listAppPorts } from '../ports/repo.ts'
import { conflict, notFound, UserError } from '../../errors.ts'
import type { AppMount } from '../../platform/docker.ts'
import {
  checkDriveWritable,
  checkHostFolder,
  copyIntoDrive,
  driveFolderSize,
  ensureDriveFolder,
  removeDriveFolder,
} from '../../platform/host.ts'
import { listProjects, type Project } from '../projects/repo.ts'
import { getUser } from '../users/repo.ts'
import {
  type AppLibraryMount,
  type AppVolume,
  deleteLibrary as deleteLibraryRow,
  getLibrary,
  insertLibrary,
  type Library,
  libraryUsage,
  listAppLibraries,
  listAppVolumes,
  listLibraries,
  updateLibrary as updateLibraryRow,
} from './repo.ts'

// Storage and libraries (D42). Volumes are Docker volumes named after the app, kept across
// deploys and, unless asked, after the app is deleted. Libraries are folders on the computer an
// admin registers; apps mount them by id, never by a path a user typed.

export class StorageError extends UserError {
  constructor(message: string, hint?: string) {
    super(400, 'invalid_storage', message, hint)
  }
}

/** The Docker volume holding an app's storage folder `name`. */
export const dataVolumeName = (app: string, name: string) => `hangar-data-${app}-${name}`

/**
 * The volume for a folder kept on a drive (D56). It is a new volume, not the old one changed: Docker
 * cannot change what a volume is made of, and the previous version's containers (kept for a
 * rollback) still hold the old one.
 */
export const driveVolumeName = (app: string, name: string) => `hangar-drive-${app}-${name}`

/** The volume an app's kept folder uses now. */
export const keptVolumeName = (
  app: string,
  volume: { name: string; libraryId: string | null },
): string =>
  volume.libraryId ? driveVolumeName(app, volume.name) : dataVolumeName(app, volume.name)

/**
 * Whose a volume is, seen from one app. Names alone do not say: both halves of
 * `hangar-data-<app>-<folder>` may hold dashes, and a deleted app's data waits under its old name.
 * So everything that reads, replaces or deletes an app's volume asks this first.
 */
export async function volumeOwnership(
  ctx: Ctx,
  project: Pick<Project, 'ownerId'>,
  name: string,
): Promise<'ours' | 'missing' | 'others'> {
  const found = await ctx.docker.inspectDataVolume(name)
  if (!found) return 'missing'
  return found.ownerId === project.ownerId ? 'ours' : 'others'
}

// Libraries

async function libraryViews(ctx: Ctx, rows: Library[]): Promise<LibraryView[]> {
  const usage = await libraryUsage(ctx.db)
  return rows.map((l) => ({
    id: l.id,
    name: l.name,
    path: l.path,
    writable: l.writable,
    storage: l.storage,
    usedBy: usage.get(l.id) ?? [],
    createdAt: l.createdAt.toISOString(),
  }))
}

export async function libraryList(ctx: Ctx): Promise<LibraryView[]> {
  return libraryViews(ctx, await listLibraries(ctx.db))
}

/**
 * A place for apps' storage (D56) must not be shared as files, or any app given a library that
 * holds it (or sits inside it) could read other apps' data. Checked from both sides.
 */
async function checkNoOverlap(existing: Library[], path: string, storage: boolean): Promise<void> {
  const clash = existing.find(
    (l) => (storage || l.storage) && foldersOverlap(l.path, path) && l.path !== path,
  )
  if (clash) {
    throw new StorageError(
      storage
        ? `${clash.name} (${clash.path}) overlaps this folder, so apps given ${clash.name} could read other apps' storage.`
        : `${clash.name} (${clash.path}) keeps apps' storage, and this folder overlaps it.`,
      'Use folders that do not contain each other, like /mnt/drive/media for files and /mnt/drive/hangar for storage.',
    )
  }
}

async function requireWritableDrive(ctx: Ctx, path: string): Promise<void> {
  if (await checkDriveWritable(ctx, path)) return
  throw new StorageError(
    `Hangar cannot make folders in ${path}.`,
    'Check that the drive is mounted for writing, and that its folder is not locked to another user.',
  )
}

/** Checks the folder, on paper and on the computer, then registers it. */
async function checkFolder(ctx: Ctx, path: string): Promise<void> {
  const problem = checkLibraryPath(path)
  if (problem) throw new StorageError(libraryPathProblemCopy[problem])
  const found = await checkHostFolder(ctx, path)
  if (found.ok) return
  if (found.problem === 'link') {
    throw new StorageError(
      `${found.link} is a link, so the folder could change underneath its apps.`,
      'Use the real folder it points to instead (ls -l shows where it leads).',
    )
  }
  throw new StorageError(
    `There is no folder at ${path} on this computer.`,
    'Create it first (sudo mkdir -p, then copy your files in), or check the spelling: paths are case-sensitive.',
  )
}

export async function createLibrary(
  ctx: Ctx,
  input: { name: string; path: string; writable?: boolean; storage?: boolean },
): Promise<LibraryView> {
  const path = input.path.trim().replace(/\/+$/, '') || '/'
  const existing = await listLibraries(ctx.db)
  if (existing.length >= MAX_LIBRARIES) {
    throw new StorageError(`Hangar can keep at most ${MAX_LIBRARIES} libraries.`)
  }
  if (existing.some((l) => l.name.toLowerCase() === input.name.toLowerCase())) {
    throw conflict('library_taken', `There is already a library named ${input.name}.`)
  }
  if (existing.some((l) => l.path === path)) {
    throw conflict('library_taken', `${path} is already a library.`)
  }
  await checkFolder(ctx, path)
  const storage = input.storage ?? false
  await checkNoOverlap(existing, path, storage)
  if (storage) await requireWritableDrive(ctx, path)
  const row = await insertLibrary(ctx.db, {
    name: input.name,
    path,
    writable: input.writable ?? false,
    storage,
  })
  return (await libraryViews(ctx, [row]))[0]!
}

export async function updateLibrary(
  ctx: Ctx,
  id: string,
  patch: { name?: string; writable?: boolean; storage?: boolean },
): Promise<LibraryView> {
  const library = await getLibrary(ctx.db, id)
  if (!library) throw notFound('Library')
  if (patch.storage !== undefined && patch.storage !== library.storage) {
    const usedBy = (await libraryUsage(ctx.db)).get(id) ?? []
    if (usedBy.length) {
      throw conflict(
        'library_in_use',
        `${library.name} is used by ${usedBy.join(', ')}.`,
        'Remove it from those apps first, then change what it is for.',
      )
    }
    if (patch.storage) {
      await checkNoOverlap(
        (await listLibraries(ctx.db)).filter((l) => l.id !== id),
        library.path,
        true,
      )
      await checkFolder(ctx, library.path)
      await requireWritableDrive(ctx, library.path)
    }
  }
  if (patch.name && patch.name.toLowerCase() !== library.name.toLowerCase()) {
    const taken = (await listLibraries(ctx.db)).some(
      (l) => l.name.toLowerCase() === patch.name!.toLowerCase(),
    )
    if (taken) throw conflict('library_taken', `There is already a library named ${patch.name}.`)
  }
  await updateLibraryRow(ctx.db, id, patch)
  return (await libraryViews(ctx, [(await getLibrary(ctx.db, id))!]))[0]!
}

export async function deleteLibrary(ctx: Ctx, id: string): Promise<void> {
  const library = await getLibrary(ctx.db, id)
  if (!library) throw notFound('Library')
  const usedBy = (await libraryUsage(ctx.db)).get(id) ?? []
  if (usedBy.length) {
    throw conflict(
      'library_in_use',
      `${library.name} is used by ${usedBy.join(', ')}.`,
      'Remove it from those apps first. Removing a library never deletes its files.',
    )
  }
  await deleteLibraryRow(ctx.db, id)
}

// An app's storage settings

export interface StorageInput {
  /** `libraryId`: the storage library it lives on; left out keeps where it is now (D56). */
  volumes?: { name: string; mountPath: string; libraryId?: string | null }[]
  libraries?: { libraryId: string; mountPath: string; writable?: boolean }[]
  gpu?: boolean
}

/**
 * Validates an app's storage and hardware settings, and who may set them: anyone can give an app
 * storage; libraries and the graphics chip are for admins. Returns the lists to save.
 */
export async function cleanStorage(
  ctx: Ctx,
  role: UserRole,
  input: StorageInput,
  current: {
    libraries: { libraryId: string; mountPath: string; writable: boolean }[]
    gpu: boolean
    /** Where each of the app's kept folders lives now, by name (null: the main disk). */
    volumeLibraries?: Record<string, string | null>
  } = { libraries: [], gpu: false },
) {
  const drives = new Map((await listLibraries(ctx.db)).map((l) => [l.id, l]))
  const targets = new Set<string>()
  const claim = (target: string) => {
    const problem = checkMountPath(target)
    if (problem === 'invalid') {
      throw new StorageError(`"${target}" is not a folder path inside the app, like /data.`)
    }
    if (problem === 'reserved') {
      throw new StorageError(`${target} belongs to the container's system. Pick another folder.`)
    }
    const nested = [...targets].find(
      (t) => t === target || t.startsWith(`${target}/`) || target.startsWith(`${t}/`),
    )
    if (nested) throw new StorageError(`${target} overlaps ${nested}. Give each its own folder.`)
    targets.add(target)
  }

  const volumes = input.volumes?.map((v) => {
    claim(v.mountPath)
    // Where a folder lives is an admin's to choose, and a folder on a drive stays on one (D56).
    const before = current.volumeLibraries?.[v.name] ?? null
    const libraryId = v.libraryId === undefined ? before : v.libraryId
    if (libraryId !== before) {
      if (role !== 'admin') {
        throw new UserError(
          403,
          'admin_only',
          'Only an admin can choose where an app keeps its data.',
        )
      }
      if (before !== null || libraryId === null) {
        throw new StorageError(
          `${v.name} is kept on a drive and cannot move to another place yet.`,
          'It stays where it is. To use another place, reinstall the app with its data on that drive.',
        )
      }
      const drive = drives.get(libraryId)
      if (!drive?.storage) {
        throw new StorageError(
          'That folder is not set aside for apps’ storage.',
          'An admin can mark a library as storage in Settings → Storage.',
        )
      }
    }
    return { name: v.name, mountPath: v.mountPath, libraryId }
  })
  if (volumes && new Set(volumes.map((v) => v.name)).size !== volumes.length) {
    throw new StorageError('Each storage folder needs its own name.')
  }

  let libraries: { libraryId: string; mountPath: string; writable: boolean }[] | undefined
  if (input.libraries) {
    // Members may keep what an admin gave them, but cannot add or change libraries.
    // That includes where it is and whether the app may write to it.
    const changed = input.libraries.some(
      (l) =>
        !current.libraries.some(
          (c) =>
            c.libraryId === l.libraryId &&
            c.mountPath === l.mountPath &&
            c.writable === (l.writable ?? false),
        ),
    )
    if (changed && role !== 'admin') {
      throw new UserError(403, 'admin_only', 'Only an admin can share a library with an app.')
    }
    const known = new Map((await listLibraries(ctx.db)).map((l) => [l.id, l]))
    libraries = input.libraries.map((l) => {
      const library = known.get(l.libraryId)
      if (!library) throw new StorageError('That library no longer exists.')
      if (library.storage) {
        throw new StorageError(
          `${library.name} keeps apps' storage, so it cannot be shared with an app as files.`,
          'Share a different folder, like one that only holds your movies or photos.',
        )
      }
      claim(l.mountPath)
      if (l.writable && !library.writable) {
        throw new StorageError(
          `${library.name} is read-only for apps.`,
          'An admin can allow writing in Settings → Storage.',
        )
      }
      return { libraryId: l.libraryId, mountPath: l.mountPath, writable: l.writable ?? false }
    })
  }

  if (input.gpu && !current.gpu && role !== 'admin') {
    throw new UserError(403, 'admin_only', 'Only an admin can give an app the graphics chip.')
  }
  return { volumes, libraries, gpu: input.gpu }
}

/** Whether what an app uses is still allowed: its owner must be an admin for the rest (D42). */
export async function ownerMayRun(ctx: Ctx, project: Project): Promise<boolean> {
  if (!(await needsAdmin(ctx, project))) return true
  return (await getUser(ctx.db, project.ownerId))?.role === 'admin'
}

/**
 * Whether an app uses anything only an admin can grant (checked again at every deploy): the
 * graphics chip, a library, a port on the computer (D51), or a published image other than a
 * standard catalog template's (D43).
 */
export async function needsAdmin(ctx: Ctx, project: Project): Promise<boolean> {
  if (project.gpu || project.hostNetwork) return true
  if (project.kind === 'image' && !isMemberCatalogApp(project.catalogId, project.image)) return true
  if ((await listAppPorts(ctx.db, [project.id])).length > 0) return true
  if ((await listAppDevices(ctx.db, [project.id])).length > 0) return true
  // Kept folders on another drive (D56) are checked again here, like libraries.
  if ((await listAppVolumes(ctx.db, [project.id])).some((v) => v.libraryId)) return true
  return (await listAppLibraries(ctx.db, [project.id])).length > 0
}

const othersStorage = (name: string) =>
  new StorageError(
    `The storage ${name} belongs to an app another account deleted.`,
    'An admin can remove it under Settings → Storage, or give this app another name.',
  )

/**
 * Makes an app's kept folder live on a drive (D56): the folder `<drive>/<app>/<folder>` is made
 * and a Docker volume is a view of it, so the app and every other part of Hangar see an ordinary
 * volume. The drive is checked every time. A drive that is not there stops the deploy, and nothing
 * is ever written to the main disk in its place: the helper refuses a missing folder.
 *
 * A folder that was kept on the main disk is copied over first and the copy checked. The old
 * volume is left, because the previous version's containers (kept for a rollback) still hold it;
 * Settings → Storage lists it as left over, for the owner to delete once the update is live.
 */
async function placeOnDrive(
  ctx: Ctx,
  project: Project,
  volume: AppVolume,
  name: string,
  log?: (line: string) => void,
): Promise<void> {
  const library = volume.libraryId ? await getLibrary(ctx.db, volume.libraryId) : null
  if (!library?.storage) {
    throw new StorageError(
      `The drive for ${volume.name} is no longer set aside for apps’ storage.`,
      'An admin can mark it as storage again in Settings → Storage.',
    )
  }
  const found = await checkHostFolder(ctx, library.path)
  if (!found.ok) {
    throw new StorageError(
      found.problem === 'link'
        ? `${library.name} (${library.path}) now goes through a link, ${found.link}.`
        : `${library.name} (${library.path}) is missing, so ${project.name} cannot keep ${volume.name} there.`,
      'Check that the drive is plugged in and mounted, then update the app again. Nothing was kept on the main disk instead.',
    )
  }
  const dir = driveFolder(library.path, project.name, volume.name)
  const existing = await ctx.docker.inspectDataVolume(name)
  if (existing && existing.ownerId !== project.ownerId) throw othersStorage(name)
  await ensureDriveFolder(ctx, library.path, project.name, volume.name)
  if (existing) return
  const before = dataVolumeName(project.name, volume.name)
  const old = await ctx.docker.inspectDataVolume(before)
  if (old && old.ownerId === project.ownerId) {
    log?.(`Moving ${volume.name} to ${library.name}: copying what ${project.name} has kept…`)
    await copyIntoDrive(ctx, before, library.path, project.name, volume.name)
    log?.(
      `Moved ${volume.name}. The old copy on the main disk is kept for a rollback: delete it under Settings → Storage once this update is live.`,
    )
  }
  await ctx.docker.ensureDataVolume(name, project.name, project.ownerId, dir)
  sizes = null
}

/**
 * The mounts for an app's container, or for one of its stack services (D44). Makes sure each
 * storage volume exists and belongs to this app's account, and checks each library folder again
 * (it may have been replaced by a link). Libraries go to the app's own container only.
 */
export async function resolveMounts(
  ctx: Ctx,
  project: Project,
  service: string | null = null,
  log?: (line: string) => void,
): Promise<AppMount[]> {
  const mounts: AppMount[] = []
  const volumes = (await listAppVolumes(ctx.db, [project.id])).filter(
    (v) => (v.service ?? null) === service,
  )
  for (const volume of volumes) {
    const name = keptVolumeName(
      project.name,
      service === null ? volume : { ...volume, libraryId: null },
    )
    if (volume.libraryId && service === null) {
      await placeOnDrive(ctx, project, volume, name, log)
    } else if (!(await ctx.docker.ensureDataVolume(name, project.name, project.ownerId))) {
      throw othersStorage(name)
    }
    mounts.push({ type: 'volume', source: name, target: volume.mountPath, readOnly: false })
  }
  if (service !== null) return mounts
  for (const library of await listAppLibraries(ctx.db, [project.id])) {
    const found = await checkHostFolder(ctx, library.path)
    if (!found.ok) {
      throw new StorageError(
        found.problem === 'link'
          ? `The library ${library.name} (${library.path}) now goes through a link, ${found.link}.`
          : `The library ${library.name} is missing: there is no folder at ${library.path}.`,
        'Check the folder (an external drive may be unplugged), then update the app again.',
      )
    }
    mounts.push({
      type: 'bind',
      source: library.path,
      target: library.mountPath,
      readOnly: !(library.writable && library.libraryWritable),
    })
  }
  return mounts
}

// Sizes, measured at most every few minutes: Docker walks every volume to report them.

const SIZE_CACHE_MS = 3 * 60_000
/** A drive with millions of files can take long to total; the page shows no size meanwhile. */
const DRIVE_SIZE_WAIT_MS = 20_000
let sizes: { value: Map<string, number>; at: number } | null = null
let measuring: Promise<Map<string, number>> | null = null

/** Which storage library holds a folder, and its two names below it: `<library>/<app>/<folder>`. */
function onDrive(drives: Library[], folder: string) {
  const library = drives.find((l) => folder.startsWith(`${l.path}/`))
  if (!library) return null
  const [app, name, ...rest] = folder.slice(library.path.length + 1).split('/')
  return app && name && rest.length === 0 ? { library, app, name } : null
}

/** Docker cannot total a volume that is a view of a drive folder, so Hangar does. */
async function measureDriveVolumes(ctx: Ctx, into: Map<string, number>): Promise<void> {
  const [volumes, drives] = await Promise.all([ctx.docker.listDataVolumes(), listLibraries(ctx.db)])
  await Promise.all(
    volumes.map(async (v) => {
      const place = v.device ? onDrive(drives, v.device) : null
      if (!place) return
      const bytes = await Promise.race([
        driveFolderSize(ctx, place.library.path, place.app, place.name).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), DRIVE_SIZE_WAIT_MS)),
      ])
      if (bytes !== null) into.set(v.name, bytes)
      else into.delete(v.name)
    }),
  )
}

export async function volumeSizes(ctx: Ctx): Promise<Map<string, number>> {
  if (sizes && Date.now() - sizes.at < SIZE_CACHE_MS) return sizes.value
  measuring ??= ctx.docker
    .dataVolumeSizes()
    .then(async (value) => {
      await measureDriveVolumes(ctx, value)
      sizes = { value, at: Date.now() }
      return value
    })
    .catch((error: unknown) => {
      ctx.log.warn({ err: error }, 'Could not measure storage')
      return sizes?.value ?? new Map<string, number>()
    })
    .finally(() => (measuring = null))
  return measuring
}

export async function storageView(ctx: Ctx, project: Project): Promise<StorageView> {
  const [volumes, libraries, measured, drives] = await Promise.all([
    listAppVolumes(ctx.db, [project.id]),
    listAppLibraries(ctx.db, [project.id]),
    volumeSizes(ctx),
    listLibraries(ctx.db),
  ])
  return {
    volumes: volumes.map((v) => {
      const dockerName = keptVolumeName(project.name, v)
      const drive = drives.find((l) => l.id === v.libraryId)
      return {
        name: v.name,
        mountPath: v.mountPath,
        service: v.service,
        dockerName,
        sizeBytes: measured.get(dockerName) ?? null,
        location: drive ? { libraryId: drive.id, name: drive.name, path: drive.path } : null,
      }
    }),
    libraries: libraries.map((l: AppLibraryMount) => ({
      libraryId: l.libraryId,
      name: l.name,
      path: l.path,
      mountPath: l.mountPath,
      readOnly: !(l.writable && l.libraryWritable),
    })),
  }
}

/** Every data volume on the computer, and whether a current app still uses it. */
export async function volumeList(ctx: Ctx) {
  const [all, projects, measured] = await Promise.all([
    ctx.docker.listDataVolumes(),
    listProjects(ctx.db),
    volumeSizes(ctx),
  ])
  const inUse = new Set<string>()
  for (const volume of await listAppVolumes(
    ctx.db,
    projects.map((p) => p.id),
  )) {
    const project = projects.find((p) => p.id === volume.projectId)!
    inUse.add(keptVolumeName(project.name, volume))
  }
  return all
    .map((v) => ({
      dockerName: v.name,
      app: v.app,
      orphaned: !inUse.has(v.name),
      sizeBytes: measured.get(v.name) ?? null,
      location: v.device,
    }))
    .sort((a, b) => a.dockerName.localeCompare(b.dockerName))
}

/**
 * Removes a volume, and the folder on a drive it was a view of when Hangar made that folder (the
 * marker is there). A folder whose drive is no longer registered is left alone.
 */
async function removeVolumeAndData(ctx: Ctx, name: string): Promise<string | null> {
  const existing = await ctx.docker.inspectDataVolume(name)
  await ctx.docker.removeVolume(name)
  sizes = null
  if (!existing?.device) return null
  const place = onDrive(await listLibraries(ctx.db), existing.device)
  if (!place) return existing.device
  const removed = await removeDriveFolder(ctx, place.library.path, place.app, place.name)
  return removed ? null : existing.device
}

/** Removes the kept data of a deleted app. Data an app still uses cannot be removed here. */
export async function deleteOrphanVolume(ctx: Ctx, name: string): Promise<void> {
  const volume = (await volumeList(ctx)).find((v) => v.dockerName === name)
  if (!volume) throw notFound('Storage')
  if (!volume.orphaned) {
    throw conflict(
      'storage_in_use',
      `${volume.app ?? 'An app'} still uses this storage.`,
      "Remove it from the app's settings, or delete the app with its data.",
    )
  }
  const left = await removeVolumeAndData(ctx, name)
  if (left) {
    throw new StorageError(
      `The storage entry is gone, but its files are still in ${left}.`,
      'Hangar only deletes folders it made itself. Delete that folder yourself if you no longer need it.',
    )
  }
}

/** Removes a volume of this app's, and never one that only shares its name. */
async function removeOwnVolume(ctx: Ctx, project: Project, name: string): Promise<void> {
  if ((await volumeOwnership(ctx, project, name)) === 'ours') await removeVolumeAndData(ctx, name)
}

/** Removes an app's storage volumes, for "delete the app and its data". */
export async function deleteAppVolumes(ctx: Ctx, project: Project): Promise<void> {
  for (const volume of await listAppVolumes(ctx.db, [project.id])) {
    // A folder moved to a drive may leave its old copy behind as well.
    await removeOwnVolume(ctx, project, dataVolumeName(project.name, volume.name))
    if (volume.libraryId)
      await removeOwnVolume(ctx, project, driveVolumeName(project.name, volume.name))
  }
}

/** Removes one of an app's kept folders and its data, such as an add-on's database (D63). */
export async function deleteAppVolume(ctx: Ctx, project: Project, name: string): Promise<void> {
  const volume = (await listAppVolumes(ctx.db, [project.id])).find((v) => v.name === name)
  await removeOwnVolume(ctx, project, dataVolumeName(project.name, name))
  if (volume?.libraryId) await removeOwnVolume(ctx, project, driveVolumeName(project.name, name))
}

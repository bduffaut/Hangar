import { checkLibraryPath, DRIVE_MARKER } from '@hangar/shared'
import type { Ctx } from '../context.ts'

// Looking at the computer's own folders (D42). Core never sees them: a throwaway container with no
// network, no capabilities, and the computer's root mounted read-only does the looking, using
// core's own image (already on the computer). Paths reach it as an argument, never as code.

/**
 * Walks the path one folder at a time and refuses any part that is a link, so a library is always
 * the folder its path names (a link could point it at /etc later). Exit codes: 3 a link, 4 not a
 * folder, 0 fine.
 */
const WALK = `
set -f
p="$1"; cur=/host
IFS=/
for part in $p; do
  [ -z "$part" ] && continue
  cur="$cur/$part"
  if [ -L "$cur" ]; then printf '%s' "\${cur#/host}"; exit 3; fi
done
[ -d "$cur" ] || exit 4
exit 0
`

export type FolderCheck = { ok: true } | { ok: false; problem: 'missing' | 'link'; link?: string }

let probeImage: string | null = null

async function image(ctx: Ctx): Promise<string> {
  probeImage ??= await ctx.docker.containerImage(new URL(ctx.config.coreUrl).hostname)
  if (!probeImage) throw new Error('Could not find the hangar-core image to check folders with')
  return probeImage
}

/** Checks a library folder on the computer. Call `checkLibraryPath` first; this assumes it passed. */
export async function checkHostFolder(ctx: Ctx, path: string): Promise<FolderCheck> {
  if (checkLibraryPath(path) !== null) throw new Error(`Unchecked library path: ${path}`)
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['sh', '-c', WALK, 'probe', path],
    binds: ['/:/host:ro'],
  })
  if (exitCode === 0) return { ok: true }
  if (exitCode === 3) return { ok: false, problem: 'link', link: output }
  return { ok: false, problem: 'missing' }
}

let gpu: { value: boolean; at: number } | null = null
const GPU_CACHE_MS = 10 * 60_000

/**
 * Whether the computer has a graphics chip apps can use: a render node under /dev/dri, or an
 * NVIDIA card through Docker's nvidia runtime (D97).
 */
export async function hasGpu(ctx: Ctx): Promise<boolean> {
  if (gpu && Date.now() - gpu.at < GPU_CACHE_MS) return gpu.value
  const value =
    (await ctx.docker.nvidiaRuntime().catch(() => false)) ||
    (await ctx.docker
      .runProbe({
        image: await image(ctx),
        cmd: ['sh', '-c', 'ls /host/dev/dri/renderD* >/dev/null 2>&1'],
        binds: ['/dev:/host/dev:ro'],
      })
      .then((r) => r.exitCode === 0)
      .catch(() => false))
  gpu = { value, at: Date.now() }
  return value
}

/**
 * Writes a file into a kept folder unless one is already there (D53). Path and content reach the
 * helper as arguments, never as code; it has no network and may only write past file owners.
 */
const WRITE_IF_MISSING = `
set -eu
f="/v/$1"
[ -e "$f" ] && exit 0
mkdir -p "\${f%/*}"
printf '%s' "$2" > "$f"
chmod 644 "$f"
echo written
`

export async function writeFileIfMissing(
  ctx: Ctx,
  volume: string,
  path: string,
  content: string,
): Promise<boolean> {
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['sh', '-c', WRITE_IF_MISSING, 'write', path, content],
    binds: [`${volume}:/v`],
    // The app may have made its folders its own (Mosquitto runs as user 1883).
    capAdd: ['DAC_OVERRIDE'],
  })
  if (exitCode !== 0) throw new Error(`Could not write ${path} into ${volume}: ${output}`)
  return output.includes('written')
}

/**
 * The USB serial devices plugged in (D55): each stable name under /dev/serial/by-id with what it
 * points to now. Only links whose device exists are listed.
 */
const LIST_SERIAL = `
for f in /host/dev/serial/by-id/*; do
  [ -e "$f" ] || continue
  t=$(readlink -f "$f")
  printf '%s\\t%s\\n' "\${f#/host}" "\${t#/host}"
done
`

export async function listSerialDevices(ctx: Ctx): Promise<{ path: string; target: string }[]> {
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['sh', '-c', LIST_SERIAL],
    binds: ['/dev:/host/dev:ro'],
  })
  if (exitCode !== 0) throw new Error(`Could not list USB devices: ${output}`)
  return output
    .split('\n')
    .map((line) => line.split('\t'))
    .filter((parts): parts is [string, string] => parts.length === 2 && parts[0]!.length > 0)
    .map(([path, target]) => ({ path, target }))
}

// Kept folders on another drive (D56). A storage library is a folder an admin set aside; Hangar
// makes `<library>/<app>/<folder>` in it. The same short-lived helper does the work, with the
// library as its only writable mount (at /drive: a mount at /lib would hide the helper's own libraries), and every name reaches it as an argument, never as code.

const SLUG = /^[a-z0-9][a-z0-9-]*$/

/** Names that become folders must be plain slugs, and the library path must have been checked. */
function driveArgs(libraryPath: string, app: string, folder: string): string[] {
  if (checkLibraryPath(libraryPath) !== null)
    throw new Error(`Unchecked library path: ${libraryPath}`)
  if (!SLUG.test(app) || !SLUG.test(folder)) throw new Error(`Not a folder name: ${app}/${folder}`)
  return [app, folder]
}

/** Whether Hangar can make folders in the library: a drive mounted read-only would say no. */
const CHECK_WRITE = `
set -eu
t="/drive/.hangar-write-test-$$"
mkdir "$t" && rmdir "$t"
`

export async function checkDriveWritable(ctx: Ctx, libraryPath: string): Promise<boolean> {
  if (checkLibraryPath(libraryPath) !== null)
    throw new Error(`Unchecked library path: ${libraryPath}`)
  const { exitCode } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['sh', '-c', CHECK_WRITE, 'probe'],
    binds: [`${libraryPath}:/drive`],
    strict: true,
    capAdd: ['DAC_OVERRIDE'],
  })
  return exitCode === 0
}

const ENSURE_DRIVE_FOLDER = `
set -eu
d="/drive/$1/$2"
mkdir -p "$d"
[ -f "$d/${DRIVE_MARKER}" ] || : > "$d/${DRIVE_MARKER}"
`

/** Makes the folder for an app's kept folder, with the marker that says Hangar made it. */
export async function ensureDriveFolder(
  ctx: Ctx,
  libraryPath: string,
  app: string,
  folder: string,
): Promise<void> {
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['sh', '-c', ENSURE_DRIVE_FOLDER, 'folder', ...driveArgs(libraryPath, app, folder)],
    binds: [`${libraryPath}:/drive`],
    strict: true,
    capAdd: ['DAC_OVERRIDE'],
  })
  if (exitCode !== 0) {
    throw new Error(`Could not make ${app}/${folder} in ${libraryPath}: ${output}`)
  }
}

/**
 * Copies everything in `source` (a Docker volume's name, or the folder of an earlier drive) into
 * the app's folder on the drive, then checks that as many files arrived as were there. Exit 7:
 * the counts differ, so the caller keeps the original.
 */
const COPY_INTO_DRIVE = `
set -eu
d="/drive/$1/$2"
mkdir -p "$d"
[ -f "$d/${DRIVE_MARKER}" ] || : > "$d/${DRIVE_MARKER}"
cp -a /from/. "$d"/
a=$(find /from -not -name '${DRIVE_MARKER}' | wc -l)
b=$(find "$d" -not -name '${DRIVE_MARKER}' | wc -l)
[ "$a" = "$b" ] || { echo "copied $b of $a entries"; exit 7; }
`

export async function copyIntoDrive(
  ctx: Ctx,
  source: string,
  libraryPath: string,
  app: string,
  folder: string,
): Promise<void> {
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['sh', '-c', COPY_INTO_DRIVE, 'copy', ...driveArgs(libraryPath, app, folder)],
    binds: [`${source}:/from:ro`, `${libraryPath}:/drive`],
    strict: true,
    // Keep each file's owner and permissions, whoever the app made them for.
    capAdd: ['DAC_OVERRIDE', 'DAC_READ_SEARCH', 'CHOWN', 'FOWNER'],
  })
  if (exitCode !== 0)
    throw new Error(`Could not copy into ${libraryPath}/${app}/${folder}: ${output}`)
}

/** Deletes a folder only if Hangar made it (the marker is there); never anything else. */
const REMOVE_DRIVE_FOLDER = `
set -eu
d="/drive/$1/$2"
[ -f "$d/${DRIVE_MARKER}" ] || exit 5
rm -rf "$d"
rmdir "/drive/$1" 2>/dev/null || true
`

export async function removeDriveFolder(
  ctx: Ctx,
  libraryPath: string,
  app: string,
  folder: string,
): Promise<boolean> {
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['sh', '-c', REMOVE_DRIVE_FOLDER, 'remove', ...driveArgs(libraryPath, app, folder)],
    binds: [`${libraryPath}:/drive`],
    strict: true,
    capAdd: ['DAC_OVERRIDE', 'FOWNER'],
  })
  if (exitCode === 5) return false
  if (exitCode !== 0)
    throw new Error(`Could not remove ${app}/${folder} from ${libraryPath}: ${output}`)
  return true
}

const DRIVE_FOLDER_SIZE = `d="/drive/$1/$2"; [ -d "$d" ] && du -sb "$d" | cut -f1`

/** How much an app's folder on a drive holds, in bytes; null when it cannot be read. */
export async function driveFolderSize(
  ctx: Ctx,
  libraryPath: string,
  app: string,
  folder: string,
): Promise<number | null> {
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['sh', '-c', DRIVE_FOLDER_SIZE, 'size', ...driveArgs(libraryPath, app, folder)],
    binds: [`${libraryPath}:/drive:ro`],
    strict: true,
  })
  const bytes = Number(output)
  return exitCode === 0 && Number.isFinite(bytes) ? bytes : null
}

/** How full the disk under a library is, in bytes, as `df` sees it; null when it cannot be read. */
export async function driveUsage(
  ctx: Ctx,
  libraryPath: string,
): Promise<{ usedBytes: number; totalBytes: number } | null> {
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: ['df', '-kP', '/drive'],
    binds: [`${libraryPath}:/drive:ro`],
    strict: true,
  })
  return exitCode === 0 ? parseDf(output) : null
}

/** Reads `df -kP`: the second line holds the total and used 1K blocks. */
export function parseDf(output: string): { usedBytes: number; totalBytes: number } | null {
  const fields = output.trim().split('\n')[1]?.trim().split(/\s+/) ?? []
  const total = Number(fields[1])
  const used = Number(fields[2])
  if (!Number.isFinite(total) || !Number.isFinite(used) || total <= 0) return null
  return { usedBytes: used * 1024, totalBytes: total * 1024 }
}

/**
 * What the computer listens on (D82): the kernel's socket tables, read through a probe with /proc
 * mounted read-only. The probe has no network of its own, so pid 1's tables are the computer's.
 * Null when they can't be read (not Linux, or the probe failed).
 */
export async function readListeningTables(ctx: Ctx): Promise<{ tcp: string; tcp6: string } | null> {
  const read = async (file: string) => {
    const { exitCode, output } = await ctx.docker.runProbe({
      image: await image(ctx),
      cmd: ['cat', `/host/proc/1/net/${file}`],
      binds: ['/proc:/host/proc:ro'],
    })
    return exitCode === 0 ? output : null
  }
  try {
    const tcp = await read('tcp')
    if (tcp === null) return null
    return { tcp, tcp6: (await read('tcp6')) ?? '' }
  } catch {
    return null
  }
}

/**
 * The connection tables and byte counters of containers, by the process id Docker gives (D101).
 * Only numbers reach the probe, and it reads the same read-only /proc as above.
 */
const PRINT_NETWORKS = `
for p in "$@"; do
  printf '#@pid %s\\n' "$p"
  cat "/host/proc/$p/net/tcp" "/host/proc/$p/net/tcp6" "/host/proc/$p/net/dev" 2>/dev/null
done
exit 0
`

export async function readContainerNetworks(ctx: Ctx, pids: number[]): Promise<string> {
  const { exitCode, output } = await ctx.docker.runProbe({
    image: await image(ctx),
    cmd: [
      'sh',
      '-c',
      PRINT_NETWORKS,
      'networks',
      ...pids.filter((p) => Number.isInteger(p) && p > 0).map(String),
    ],
    binds: ['/proc:/host/proc:ro'],
  })
  if (exitCode !== 0) throw new Error(`Could not read the connections of containers: ${output}`)
  return output
}

/** The SSH server's settings files, each after a marker line (D82). Null when there are none. */
const PRINT_SSH = `
for f in /host/etc/ssh/sshd_config /host/etc/ssh/sshd_config.d/*.conf; do
  [ -f "$f" ] || continue
  printf '#@hangar-file %s\\n' "\${f#/host}"
  cat "$f"
  printf '\\n'
done
`

export async function readSshConfigFiles(ctx: Ctx): Promise<string | null> {
  try {
    const { exitCode, output } = await ctx.docker.runProbe({
      image: await image(ctx),
      cmd: ['sh', '-c', PRINT_SSH],
      binds: ['/etc/ssh:/host/etc/ssh:ro'],
    })
    return exitCode === 0 && output.trim() ? output : null
  } catch {
    return null
  }
}

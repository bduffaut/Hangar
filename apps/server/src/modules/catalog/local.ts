// This server's own catalog apps (D79): YAML manifests in catalog.d beside hangar.yml, held to the
// same schema as Hangar's own catalog/apps. Whoever can write that folder is already root on the
// computer, so a manifest's tier is trusted as written; it still cannot take a built-in app's id.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  type CatalogApp,
  CATALOG,
  catalogAppSchema,
  type LocalCatalogProblem,
  setLocalCatalog,
} from '@hangar/shared'
import { parse } from 'yaml'
import type { Ctx } from '../../context.ts'

export const LOCAL_CATALOG_DIR = 'catalog.d'
/** How often the folder is looked at again; a read is a directory listing and a stat per file. */
const RECHECK_MS = 5_000
const MAX_MANIFEST_BYTES = 256 * 1024

interface LocalCatalog {
  apps: CatalogApp[]
  problems: LocalCatalogProblem[]
}

const cache = new WeakMap<Ctx, { checkedAt: number; key: string; value: LocalCatalog }>()

/** Reads catalog.d's manifests. Pure apart from the file reads, so the tests can point it anywhere. */
export function readLocalCatalog(dir: string): LocalCatalog & { key: string } {
  let files: string[]
  try {
    files = readdirSync(dir)
      .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
      .sort()
  } catch {
    return { apps: [], problems: [], key: '' }
  }
  const builtIn = new Set(CATALOG.map((app) => app.id))
  const apps: CatalogApp[] = []
  const problems: LocalCatalogProblem[] = []
  const keyParts: string[] = []
  for (const file of files) {
    const path = join(dir, file)
    try {
      const stat = statSync(path)
      keyParts.push(`${file}:${stat.mtimeMs}:${stat.size}`)
      if (!stat.isFile()) continue
      if (stat.size > MAX_MANIFEST_BYTES) {
        problems.push({ file, message: 'is larger than 256 KB' })
        continue
      }
      const result = catalogAppSchema.safeParse(parse(readFileSync(path, 'utf8')))
      if (!result.success) {
        const issue = result.error.issues[0]!
        problems.push({ file, message: `${issue.path.join('.') || 'the file'} ${issue.message}` })
        continue
      }
      const app = result.data
      if (builtIn.has(app.id)) {
        problems.push({ file, message: `uses the id of Hangar's own ${app.id}` })
      } else if (apps.some((a) => a.id === app.id)) {
        problems.push({ file, message: `uses the id ${app.id}, which another file already has` })
      } else {
        apps.push(app)
      }
    } catch (error) {
      problems.push({ file, message: `could not be read: ${(error as Error).message}` })
    }
  }
  return { apps, problems, key: keyParts.join('|') }
}

/** This server's catalog.d, read again at most every few seconds, and shared into catalogApp(). */
export function localCatalog(ctx: Ctx): LocalCatalog {
  const now = Date.now()
  const cached = cache.get(ctx)
  if (cached && now - cached.checkedAt < RECHECK_MS) return cached.value
  const read = readLocalCatalog(join(ctx.config.configDir, LOCAL_CATALOG_DIR))
  if (cached && cached.key === read.key) {
    cached.checkedAt = now
    return cached.value
  }
  const value = { apps: read.apps, problems: read.problems }
  for (const p of read.problems) {
    ctx.log.warn({ file: p.file }, `A catalog.d manifest was left out: ${p.message}`)
  }
  cache.set(ctx, { checkedAt: now, key: read.key, value })
  setLocalCatalog(value.apps)
  return value
}

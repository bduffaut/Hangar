// What runs, read from Postgres into the reconciler's state shape.
import { type AddonKind, catalogImage, imageTag } from '@hangar/shared'
import { asc, desc, eq, ne } from 'drizzle-orm'
import type { Ctx } from '../../context.ts'
import { configRevisions, teams, users } from '../../db/schema.ts'
import { findTemplate } from '../../modules/catalog/templates.ts'
import { listAppDevices } from '../../modules/devices/repo.ts'
import { getEnv } from '../../modules/env-vars/service.ts'
import { listAppPorts } from '../../modules/ports/repo.ts'
import { listProjects, type Project } from '../../modules/projects/repo.ts'
import { getSettings } from '../../modules/settings/repo.ts'
import { moduleRegistry } from '../modules/index.ts'
import { resolveModuleState } from '../modules/registry.ts'
import { listAppLibraries, listAppVolumes, listLibraries } from '../../modules/storage/repo.ts'
import {
  type AppState,
  BASE_DEFAULTS,
  type ConfigState,
  DEFAULT_HEALTH_PATH,
  DEFAULT_HEALTH_TIMEOUT_SECONDS,
  DEFAULT_RESTART,
  type ResolveContext,
} from './state.ts'

export interface Account {
  id: string
  username: string
  role: 'admin' | 'member'
}

export async function listAccounts(ctx: Ctx): Promise<Account[]> {
  return ctx.db
    .select({ id: users.id, username: users.username, role: users.role })
    .from(users)
    .orderBy(asc(users.createdAt))
}

/** How an app's settings default, here: the oldest admin owns unnamed apps, templates set theirs. */
export function resolveContext(ctx: Ctx, accounts: Account[]): ResolveContext {
  const admin = accounts.find((a) => a.role === 'admin') ?? accounts[0]
  return {
    defaultOwner: admin?.username ?? 'admin',
    defaultsFor(catalogId) {
      const template = catalogId ? findTemplate(ctx, catalogId) : null
      if (!template) return BASE_DEFAULTS
      return {
        memory: template.memoryLimitMb,
        buildTimeout: template.buildTimeoutMinutes ?? BASE_DEFAULTS.buildTimeout,
        port: template.port,
        web: template.web !== false,
        ports: (template.ports ?? []).map((p) => ({ port: p.port, protocol: p.protocol })),
      }
    },
  }
}

/** The apps the file describes: previews come and go with pull requests, so they stay out. */
export const describedApps = (projects: Project[]) => projects.filter((p) => !p.previewOf)

export async function readCurrentState(ctx: Ctx, accounts?: Account[]): Promise<ConfigState> {
  const people = accounts ?? (await listAccounts(ctx))
  const usernames = new Map(people.map((a) => [a.id, a.username]))
  const teamNames = new Map(
    (await ctx.db.select({ id: teams.id, name: teams.name }).from(teams)).map((t) => [
      t.id,
      t.name,
    ]),
  )
  const settings = await getSettings(ctx.db)
  const projects = describedApps(await listProjects(ctx.db))
  const ids = projects.map((p) => p.id)
  const [volumes, libraryMounts, ports, devices, drives] = await Promise.all([
    listAppVolumes(ctx.db, ids),
    listAppLibraries(ctx.db, ids),
    listAppPorts(ctx.db, ids),
    listAppDevices(ctx.db, ids),
    listLibraries(ctx.db),
  ])
  const driveNames = new Map(drives.map((d) => [d.id, d.name]))
  const apps: Record<string, AppState> = {}
  for (const project of projects) {
    const template = project.catalogId ? findTemplate(ctx, project.catalogId) : null
    const advanced = project.advanced ?? {}
    const version =
      template && project.image && project.image !== catalogImage(template)
        ? imageTag(project.image)
        : null
    apps[project.name] = {
      owner: usernames.get(project.ownerId) ?? 'unknown',
      team: project.teamId ? (teamNames.get(project.teamId) ?? null) : null,
      kind: project.catalogId ? 'catalog' : project.kind,
      repo: project.kind === 'source' ? project.repoUrl : null,
      branch: project.kind === 'source' ? project.branch : null,
      root: project.rootDir,
      trigger: project.kind === 'source' ? project.triggerMode : null,
      previews: project.previews,
      image: project.kind === 'image' && !project.catalogId ? project.image : null,
      catalogId: project.catalogId,
      version,
      state: project.desiredState,
      domains: [...project.hostnames],
      env: await getEnv(ctx, project.id),
      storage: volumes
        .filter((v) => v.projectId === project.id && !v.service)
        .map((v) => ({
          name: v.name,
          path: v.mountPath,
          drive: v.libraryId ? (driveNames.get(v.libraryId) ?? null) : null,
        })),
      libraries: libraryMounts
        .filter((l) => l.projectId === project.id)
        .map((l) => ({ library: l.name, path: l.mountPath, writable: l.writable })),
      addons: [...project.addons] as AddonKind[],
      accept: [],
      privateHttps: project.httpsPort !== null,
      port: project.port,
      memory: project.memoryLimitMb,
      cpus: advanced.cpus ?? null,
      buildTimeout: project.buildTimeoutMinutes,
      strategy: project.strategy,
      restart: advanced.restart ?? DEFAULT_RESTART,
      healthPath: advanced.healthPath ?? DEFAULT_HEALTH_PATH,
      healthTimeout: advanced.healthTimeoutSeconds ?? DEFAULT_HEALTH_TIMEOUT_SECONDS,
      replicas: advanced.replicas ?? 1,
      buildCommand: advanced.buildCommand ?? null,
      startCommand: advanced.startCommand ?? null,
      ports: ports
        .filter((p) => p.projectId === project.id)
        .map((p) => ({ port: p.port, protocol: p.protocol })),
      web: project.web,
      trackVisitors: project.trackVisitors,
      gpu: project.gpu,
      device: devices.find((d) => d.projectId === project.id)?.path ?? null,
      hostNetwork: project.hostNetwork,
      compose: Boolean(project.services?.length) && !project.catalogId,
    }
  }
  return {
    server: {
      domains: settings.publicDomains,
      visitors: settings.visitorsOn,
      https: settings.https,
      // Every installed module, so the file shows what can be turned on; a module that is no
      // longer installed drops out of the file (its stored settings stay, should it come back).
      modules: Object.fromEntries(
        moduleRegistry(ctx).modules.map((module) => {
          const stored = settings.modules[module.id]
          const { enabled } = resolveModuleState(module, stored)
          const rest = Object.fromEntries(
            Object.entries(stored ?? {}).filter(([key]) => key !== 'enabled'),
          )
          return [module.id, { enabled, settings: rest }]
        }),
      ),
    },
    apps,
  }
}

export type Revision = typeof configRevisions.$inferSelect
const REVISIONS_KEPT = 200

export async function latestRevision(ctx: Ctx): Promise<Revision | null> {
  const [row] = await ctx.db
    .select()
    .from(configRevisions)
    .orderBy(desc(configRevisions.createdAt))
    .limit(1)
  return row ?? null
}

/** The newest version Hangar wrote or applied in full: the base an edit is compared with. */
export async function latestWritten(ctx: Ctx): Promise<Revision | null> {
  const [row] = await ctx.db
    .select()
    .from(configRevisions)
    .where(ne(configRevisions.text, ''))
    .orderBy(desc(configRevisions.createdAt))
    .limit(1)
  return row ?? null
}

export async function listRevisions(ctx: Ctx, limit = 20): Promise<Revision[]> {
  return ctx.db.select().from(configRevisions).orderBy(desc(configRevisions.createdAt)).limit(limit)
}

export async function recordRevision(
  ctx: Ctx,
  revision: Pick<Revision, 'hash' | 'text' | 'source' | 'changes' | 'problems'>,
): Promise<void> {
  await ctx.db.insert(configRevisions).values(revision)
  const old = await ctx.db
    .select({ id: configRevisions.id })
    .from(configRevisions)
    .orderBy(desc(configRevisions.createdAt))
    .offset(REVISIONS_KEPT)
  for (const row of old) await ctx.db.delete(configRevisions).where(eq(configRevisions.id, row.id))
}

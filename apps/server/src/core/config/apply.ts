// The reconciler's acting half: makes a plan happen through the same services the dashboard uses,
// so an app added in the file is checked by exactly the rules that check one added by hand.
//
// Whoever can write hangar.yml is root on the computer, so the file acts with an admin's rights,
// on behalf of each app's owner.
import { type AddonKind, type AppAdvancedSettings, catalogImage } from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import { addAddon, removeAddon } from '../../modules/addons/service.ts'
import { findTemplate } from '../../modules/catalog/templates.ts'
import { queueBranchHead, queueDeployment } from '../../modules/deployments/service.ts'
import { getEnv, setEnv } from '../../modules/env-vars/service.ts'
import { followPasswordChange, UMAMI_PASSWORD_ENV } from '../../modules/visitors/service.ts'
import { setPrivateHttps } from '../../modules/https/service.ts'
import {
  getProject,
  listProjects,
  type Project,
  updateProject,
} from '../../modules/projects/repo.ts'
import {
  createImageApp,
  createProject,
  deleteProject,
  installCatalogApp,
  type ProjectPatch,
  setDesiredState,
  updateProjectSettings,
} from '../../modules/projects/service.ts'
import { getSettings, setSettings } from '../../modules/settings/repo.ts'
import { listLibraries } from '../../modules/storage/repo.ts'
import { reconcileOne, syncRouting } from '../../worker/reconciler.ts'
import { setProjectTeam } from '../../modules/teams/repo.ts'
import { teamForConfig } from '../../modules/teams/service.ts'
import type { Account } from './current.ts'
import type { ConfigChange, ConfigPlan } from './plan.ts'
import type { AppState } from './state.ts'

export interface ApplyResult {
  /** Changes made, as plan lines. */
  applied: ConfigChange[]
  /** What failed, one line each, with the app it was for. */
  failures: string[]
}

/** Each module learns about a change to its section (wired by the module registry). */
export type ModuleChangeHook = (id: string) => Promise<void>

const message = (error: unknown) =>
  error instanceof UserError
    ? [error.message, error.hint].filter(Boolean).join(' ')
    : error instanceof Error
      ? error.message
      : String(error)

const advancedOf = (app: AppState): AppAdvancedSettings => ({
  ...(app.cpus !== null ? { cpus: app.cpus } : {}),
  ...(app.restart !== 'unless-stopped' ? { restart: app.restart } : {}),
  ...(app.healthPath !== '/' ? { healthPath: app.healthPath } : {}),
  ...(app.healthTimeout !== 60 ? { healthTimeoutSeconds: app.healthTimeout } : {}),
  ...(app.replicas !== 1 ? { replicas: app.replicas } : {}),
  ...(app.buildCommand ? { buildCommand: app.buildCommand } : {}),
  ...(app.startCommand ? { startCommand: app.startCommand } : {}),
})

interface Lookups {
  owner(app: string, username: string): Account
  library(name: string): string
}

async function lookups(ctx: Ctx, accounts: Account[]): Promise<Lookups> {
  const libraries = await listLibraries(ctx.db)
  return {
    owner(app, username) {
      const account = accounts.find((a) => a.username === username)
      if (!account)
        throw new UserError(400, 'no_owner', `${app}: there is no account named ${username}.`)
      return account
    },
    library(name) {
      const library = libraries.find((l) => l.name === name)
      if (!library) {
        throw new UserError(
          400,
          'no_library',
          `There is no folder named "${name}" under Settings → Storage. Add it there first.`,
        )
      }
      return library.id
    },
  }
}

function storagePatch(app: AppState, find: Lookups): Pick<ProjectPatch, 'volumes' | 'libraries'> {
  return {
    volumes: app.storage.map((s) => ({
      name: s.name,
      mountPath: s.path,
      libraryId: s.drive ? find.library(s.drive) : null,
    })),
    libraries: app.libraries.map((l) => ({
      libraryId: find.library(l.library),
      mountPath: l.path,
      writable: l.writable,
    })),
  }
}

async function createApp(ctx: Ctx, name: string, app: AppState, find: Lookups): Promise<void> {
  const account = find.owner(name, app.owner)
  const owner = { id: account.id, role: account.role }
  const deploy = app.state === 'running'
  let project: Project
  if (app.kind === 'source') {
    const created = await createProject(ctx, owner, {
      name,
      repoUrl: app.repo!,
      ...(app.branch ? { branch: app.branch } : {}),
      rootDir: app.root,
      port: app.port,
      memoryLimitMb: app.memory,
      buildTimeoutMinutes: app.buildTimeout,
      ...(app.trigger ? { triggerMode: app.trigger } : {}),
      ...(app.domains.length ? { hostnames: app.domains } : {}),
      strategy: app.strategy,
    })
    project = created.project
    await finishCreate(ctx, project, app, find)
    if (deploy)
      await queueDeployment(ctx, project, { commitSha: created.headSha, trigger: 'manual' })
    return
  }
  if (app.kind === 'catalog') {
    project = await installCatalogApp(ctx, owner, app.catalogId!, {
      name,
      ...(app.version ? { version: app.version } : {}),
      memoryLimitMb: app.memory,
      ...(app.domains.length ? { hostnames: app.domains } : {}),
      accepted: app.accept,
      gpu: app.gpu,
      ...(app.device ? { device: app.device } : {}),
      hostNetwork: app.hostNetwork,
      ...(app.libraries[0] ? { libraryId: find.library(app.libraries[0].library) } : {}),
    })
  } else {
    // An image app is an admin's to add (D42); the file acts as one.
    project = await createImageApp(
      ctx,
      { id: owner.id, role: 'admin' },
      {
        name,
        image: app.image!,
        port: app.port,
        memoryLimitMb: app.memory,
        buildTimeoutMinutes: app.buildTimeout,
        ...(app.domains.length ? { hostnames: app.domains } : {}),
        strategy: app.strategy,
        web: app.web,
        ports: app.ports,
        ...storagePatch(app, find),
        gpu: app.gpu,
        ...(app.device ? { device: app.device } : {}),
      },
    )
  }
  await finishCreate(ctx, project, app, find)
  if (deploy) await queueBranchHead(ctx, project, 'manual')
}

/** What a create leaves for after the app exists: its env, add-ons, and the rest. */
async function finishCreate(ctx: Ctx, project: Project, app: AppState, find: Lookups) {
  if (app.kind === 'source' && (app.storage.length || app.libraries.length || app.gpu)) {
    await updateProjectSettings(ctx, 'admin', project, { ...storagePatch(app, find), gpu: app.gpu })
  }
  // A catalog app's generated secrets stay unless the file gives its own values for them.
  const env = { ...(await getEnv(ctx, project.id)), ...app.env }
  if (Object.keys(env).length) await setEnv(ctx, project.id, env)
  for (const kind of app.addons) await addAddon(ctx, (await getProject(ctx.db, project.id))!, kind)
  const advanced = advancedOf(app)
  if (Object.keys(advanced).length || app.previews || !app.trackVisitors) {
    await updateProject(ctx.db, project.id, {
      advanced,
      previews: app.previews,
      trackVisitors: app.trackVisitors,
    })
  }
  if (app.privateHttps) await setPrivateHttps(ctx, (await getProject(ctx.db, project.id))!, true)
  if (app.team) await shareFromFile(ctx, project, app.team)
  if (app.state === 'stopped') await updateProject(ctx.db, project.id, { desiredState: 'stopped' })
}

/** Shares an app with the team the file names (D85); the owner has to be on it. */
async function shareFromFile(ctx: Ctx, project: Project, name: string | null) {
  const team = await teamForConfig(ctx, project.ownerId, name ?? undefined)
  if (team && 'problem' in team) {
    throw new UserError(400, 'no_team', `${project.name}: ${team.problem}`)
  }
  await setProjectTeam(ctx.db, project.id, team?.id ?? null)
}

async function updateApp(
  ctx: Ctx,
  change: Extract<ConfigChange, { kind: 'update' }>,
  find: Lookups,
): Promise<void> {
  const { to, fields } = change
  let project = (await listProjects(ctx.db)).find((p) => p.name === change.app)
  if (!project) throw new UserError(404, 'not_found', `${change.app} is no longer there.`)
  const has = (f: (typeof fields)[number]) => fields.includes(f)
  const patch: ProjectPatch = {}
  if (has('branch') && to.branch) patch.branch = to.branch
  if (has('root')) patch.rootDir = to.root
  if (has('trigger') && to.trigger) patch.triggerMode = to.trigger
  if (has('previews')) patch.previews = to.previews
  if (has('image') && to.image) patch.image = to.image
  if (has('version') && to.catalogId) {
    const template = findTemplate(ctx, to.catalogId)
    if (template) patch.image = catalogImage(template, to.version ?? undefined)
  }
  if (has('domains')) patch.hostnames = to.domains
  if (has('storage') || has('libraries')) {
    const storage = storagePatch(to, find)
    if (has('storage')) patch.volumes = storage.volumes
    if (has('libraries')) patch.libraries = storage.libraries
  }
  if (has('gpu')) patch.gpu = to.gpu
  if (has('device') && to.device) patch.device = to.device
  if (has('port')) patch.port = to.port
  if (has('memory')) patch.memoryLimitMb = to.memory
  if (has('buildTimeout')) patch.buildTimeoutMinutes = to.buildTimeout
  if (has('strategy')) patch.strategy = to.strategy
  if (has('privateHttps')) patch.privateHttps = to.privateHttps
  if (has('trackVisitors')) patch.trackVisitors = to.trackVisitors
  if (Object.keys(patch).length) project = await updateProjectSettings(ctx, 'admin', project, patch)
  if (
    fields.some((f) =>
      [
        'cpus',
        'restart',
        'healthPath',
        'healthTimeout',
        'replicas',
        'buildCommand',
        'startCommand',
      ].includes(f),
    )
  ) {
    await updateProject(ctx.db, project.id, { advanced: advancedOf(to) })
  }
  // Copies (D84) start or stop without a new deployment.
  if (has('replicas')) await reconcileOne(ctx, project.id)
  if (has('team')) await shareFromFile(ctx, project, to.team)
  if (has('env')) {
    const before = (await getEnv(ctx, project.id))[UMAMI_PASSWORD_ENV]
    await setEnv(ctx, project.id, to.env)
    await followPasswordChange(ctx, project, before, to.env[UMAMI_PASSWORD_ENV])
  }
  if (has('addons')) {
    for (const kind of to.addons.filter((k) => !project!.addons.includes(k))) {
      project = (await addAddon(ctx, project, kind)).project
    }
    for (const kind of (project.addons as AddonKind[]).filter((k) => !to.addons.includes(k))) {
      project = await removeAddon(ctx, project, kind, 'keep')
    }
  }
  project = (await getProject(ctx.db, project.id))!
  if (has('state')) {
    if (to.state === 'running' && !project.currentDeploymentId) {
      await updateProject(ctx.db, project.id, { desiredState: 'running' })
      await queueBranchHead(ctx, project, 'manual')
      return
    }
    await setDesiredState(ctx, project, to.state)
  }
  // The file describes what should run, so a change the running app only sees in a fresh
  // container is deployed now rather than "on the next deploy".
  // A change to how it runs deploys again; for an app that never went live too, since the edit
  // may be the fix.
  if (change.redeploy && to.state === 'running') {
    await queueBranchHead(ctx, project, 'manual')
  }
}

export async function applyConfig(
  ctx: Ctx,
  plan: ConfigPlan,
  accounts: Account[],
  onModuleChange: ModuleChangeHook = async () => {},
): Promise<ApplyResult> {
  const find = await lookups(ctx, accounts)
  const applied: ConfigChange[] = []
  const failures: string[] = []
  let routes = false
  for (const change of plan.changes) {
    try {
      switch (change.kind) {
        case 'server': {
          if (change.field === 'domains') {
            await setSettings(ctx.db, { publicDomains: change.to as string[] })
            routes = true
          } else if (change.field === 'visitors') {
            await setSettings(ctx.db, { visitorsOn: change.to as boolean })
            await ctx.queue.send('visitors', {})
          } else {
            await setSettings(ctx.db, { https: change.to as never })
            routes = true
          }
          break
        }
        case 'module': {
          const { modules } = await getSettings(ctx.db)
          if (change.to) {
            await setSettings(ctx.db, {
              modules: {
                ...modules,
                [change.id]: { enabled: change.to.enabled, ...change.to.settings },
              },
            })
          }
          await onModuleChange(change.id)
          break
        }
        case 'create':
          await createApp(ctx, change.app, change.to, find)
          break
        case 'update':
          await updateApp(ctx, change, find)
          break
        case 'remove': {
          const project = (await listProjects(ctx.db)).find((p) => p.name === change.app)
          if (project) await deleteProject(ctx, project, 'keep')
          break
        }
      }
      applied.push(change)
    } catch (error) {
      const app =
        'app' in change ? change.app : change.kind === 'module' ? `module ${change.id}` : 'server'
      failures.push(`${app}: ${message(error)}`)
      ctx.log.warn({ err: error, change: change.kind }, 'Could not apply a change from hangar.yml')
    }
  }
  if (routes) await syncRouting(ctx)
  return { applied, failures }
}

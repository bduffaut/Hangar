// Integration tests drive the real dev stack (`pnpm dev`) from the host: they queue deployments in
// the dev database, the worker inside hangar-core runs them, and the tests check the results
// through Traefik on port 80, exactly as a browser would.
import { ownerNetworkName } from '../../src/platform/names.ts'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { request } from 'node:http'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { appHostname, type DeploymentStatus, isTerminal } from '@hangar/shared'
import { parse } from 'yaml'
import { eq } from 'drizzle-orm'
import { loadConfig } from '../../src/config.ts'
import { createContext } from '../../src/context.ts'
import { users } from '../../src/db/schema.ts'
import { createLogger } from '../../src/logger.ts'
import { type Deployment, getDeployment } from '../../src/modules/deployments/repo.ts'
import { deleteProject, insertProject, type Project } from '../../src/modules/projects/repo.ts'
import { getSettings } from '../../src/modules/settings/repo.ts'
import { appImageRepository, ownerBuilderName } from '../../src/platform/names.ts'
import { removeStack } from '../../src/worker/stack.ts'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
/** Where hangar-core sees the repository (docker/compose.dev.yml bind mount). */
const CONTAINER_REPO_ROOT = '/repo'
export const DEV_DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://hangar:hangar@localhost:5432/hangar'

/** Same secrets as hangar-core, so env vars sealed here open there. */
export function devCoreEnv(): Record<string, string> {
  const compose = parse(readFileSync(path.join(REPO_ROOT, 'docker/compose.dev.yml'), 'utf8'))
  return compose.services['hangar-core'].environment
}

export function createHarness() {
  const coreEnv = devCoreEnv()
  const config = loadConfig({
    ...coreEnv,
    DATABASE_URL: DEV_DATABASE_URL,
    // Routing written from here (stopping or deleting an app in a test) goes to a folder of its
    // own: only hangar-core can write Traefik's, and it rewrites that from the database anyway.
    HANGAR_TRAEFIK_DYNAMIC_DIR: mkdtempSync(path.join(tmpdir(), 'hangar-it-routing-')),
    // The list of https ports for the computer's helper (D57) goes to a folder of its own too.
    HANGAR_STATE_DIR: mkdtempSync(path.join(tmpdir(), 'hangar-it-state-')),
    // Traefik's API, as the dev stack publishes it on this machine's loopback.
    HANGAR_TRAEFIK_API_URL: 'http://127.0.0.1:8082',
  })
  const { ctx, close } = createContext(config, createLogger({ ...config, logLevel: 'warn' }))
  // Service calls made here (moving an app creates its project) ask git from this machine, but a
  // fixture repository's address is the one hangar-core sees.
  const hostUrl = (url: string) =>
    url.replace(`file://${CONTAINER_REPO_ROOT}/`, `file://${REPO_ROOT}/`)
  const { headOf, defaultBranch } = ctx.git
  ctx.git = {
    ...ctx.git,
    headOf: (url, ...rest) => headOf(hostUrl(url), ...rest),
    defaultBranch: (url, ...rest) => defaultBranch(hostUrl(url), ...rest),
  }
  const runId = Date.now().toString(36).slice(-5)
  const projects: Project[] = []
  let ownerId: string | null = null

  /** An account for this run's projects, removed again by `close`. */
  async function testOwner(): Promise<string> {
    if (ownerId) return ownerId
    const [owner] = await ctx.db
      .insert(users)
      .values({ username: `it-owner-${runId}`, passwordHash: 'x', role: 'admin' })
      .returning()
    ownerId = owner!.id
    return ownerId
  }

  return {
    ctx,
    runId,

    async start() {
      const healthy = await fetch('http://localhost:3000/api/health').catch(() => null)
      if (!healthy?.ok) throw new Error('The dev stack is not running. Start it with: pnpm dev')
      await ctx.queue.start()
    },

    /** The admin account test projects belong to. */
    ownerId: () => testOwner(),

    /** A name unique to this run, as createProject gives. */
    appName: (name: string) => `it-${runId}-${name}`,

    async createProject(name: string, values: Partial<Project> & { repoUrl: string }) {
      const project = await insertProject(ctx.db, {
        ownerId: await testOwner(),
        name: `it-${runId}-${name}`,
        branch: 'main',
        triggerMode: 'manual',
        ...values,
      })
      projects.push(project)
      return project
    },

    /** Polls until `done` holds for the deployment, or throws after `timeoutMs`. */
    async waitFor(
      deployment: Deployment,
      done: (current: Deployment) => boolean,
      timeoutMs: number,
    ): Promise<Deployment> {
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        const current = (await getDeployment(ctx.db, deployment.id))!
        if (done(current)) return current
        await sleep(250)
      }
      throw new Error(`Deployment #${deployment.number} did not get there in time`)
    },

    waitForEnd(deployment: Deployment, timeoutMs = 600_000): Promise<Deployment> {
      return this.waitFor(deployment, (d) => isTerminal(d.status), timeoutMs)
    },

    async waitForStatus(deployment: Deployment, status: DeploymentStatus, timeoutMs = 120_000) {
      const current = await this.waitFor(
        deployment,
        (d) => d.status === status || isTerminal(d.status),
        timeoutMs,
      )
      if (current.status !== status) throw new Error(`Deployment ended as ${current.status}`)
      return current
    },

    /** GET / for an app through Traefik on port 80. */
    async fetchApp(projectName: string): Promise<{ status: number; body: string }> {
      const { lanDomain } = await getSettings(ctx.db)
      const host = appHostname(projectName, lanDomain!)
      return new Promise((resolve, reject) => {
        const req = request(
          { host: '127.0.0.1', port: 80, path: '/', headers: { host } },
          (res) => {
            let body = ''
            res.on('data', (chunk) => (body += chunk))
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
          },
        )
        req.on('error', reject)
        req.end()
      })
    },

    /** Asks the proxy's loopback port of an app's private HTTPS (D57), as Tailscale would pass it. */
    async fetchPort(port: number, host: string): Promise<{ status: number; body: string }> {
      return new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, path: '/', headers: { host } }, (res) => {
          let body = ''
          res.on('data', (chunk) => (body += chunk))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
        })
        req.on('error', reject)
        req.end()
      })
    },

    /** Cleans up a project created some other way (e.g. through the API) after the run. */
    adopt(project: Project) {
      projects.push(project)
    },

    async close() {
      for (const project of projects) {
        for (const container of await ctx.runtime.list({ kind: 'app', projectId: project.id })) {
          await ctx.runtime.remove(container.id)
        }
        await removeStack(ctx, project.id)
        for (const tag of await ctx.docker.listTags(appImageRepository(project.name))) {
          await ctx.docker.removeImage(tag).catch(() => {})
        }
        await deleteProject(ctx.db, project.id)
      }
      // Kept data outlives an app by design; a test run leaves none behind.
      const names = new Set(projects.map((p) => p.name))
      for (const volume of await ctx.docker.listDataVolumes()) {
        if (volume.app && names.has(volume.app)) await ctx.docker.removeVolume(volume.name)
      }
      if (ownerId) {
        await ctx.db.delete(users).where(eq(users.id, ownerId))
        removeOwnerBuilder(ownerId)
        // As deleting an account does: each run's network would otherwise use up Docker's address
        // pools after a few dozen runs ("all predefined address pools have been fully subnetted").
        await ctx.docker.removeAppNetwork(ownerNetworkName(ownerId)).catch(() => {})
      }
      await ctx.queue.send('reconcile', {})
      await close()
    },
  }
}

/** Builders are recorded inside hangar-core, so only it can remove them. */
export function removeOwnerBuilder(ownerId: string): void {
  const builder = ownerBuilderName(ownerId)
  try {
    execFileSync('docker', ['exec', 'hangar-core', 'docker', 'buildx', 'rm', '-f', builder], {
      stdio: 'ignore',
    })
  } catch {
    // No builder: this run built nothing (apps from images only).
  }
}

/**
 * A throwaway git repository holding the fixtures, inside the repo's `.cache/` so hangar-core can
 * clone it over file://. `commit` snapshots the working tree and returns the commit SHA.
 */
export function createFixtureRepo(runId: string) {
  const root = path.join(REPO_ROOT, '.cache', `it-${runId}`)
  const bare = path.join(root, 'fixtures.git')
  const work = path.join(root, 'work')
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

  rmSync(root, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  git(root, 'init', '--quiet', '--bare', '-b', 'main', bare)
  // The pipeline fetches exact commits, which GitHub allows; a local repo needs opting in.
  git(bare, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  git(work, 'init', '--quiet', '-b', 'main')
  cpSync(path.join(REPO_ROOT, 'fixtures'), work, { recursive: true })

  return {
    url: `file://${CONTAINER_REPO_ROOT}/${path.relative(REPO_ROOT, bare)}`,
    write(file: string, content: string) {
      mkdirSync(path.dirname(path.join(work, file)), { recursive: true })
      writeFileSync(path.join(work, file), content)
    },
    symlink(file: string, target: string) {
      symlinkSync(target, path.join(work, file))
    },
    read(file: string) {
      return readFileSync(path.join(work, file), 'utf8')
    },
    commit(message: string): string {
      git(work, 'add', '-A')
      git(
        work,
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.com',
        'commit',
        '-qm',
        message,
      )
      git(work, 'push', '--quiet', '--force', bare, 'main')
      return git(work, 'rev-parse', 'HEAD')
    },
    remove() {
      rmSync(root, { recursive: true, force: true })
    },
  }
}

/** Retries `check` until it stops throwing, for state that settles shortly after an event. */
export async function eventually(check: () => Promise<void>, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > deadline) throw error
      await sleep(500)
    }
  }
}

export function docker(...args: string[]): string {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim()
}

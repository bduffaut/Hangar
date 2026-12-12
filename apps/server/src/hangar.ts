// hangar: the everyday command line, for the server itself or over SSH (`ssh you@server hangar
// status`). It runs inside hangar-core; /usr/local/bin/hangar on the computer passes it through,
// and handles `exec` itself so a shell inside an app gets a real terminal.
//
// Whoever can run it is root on the computer already, so it acts with an admin's rights, the
// same as hangar.yml does (D76).
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { isTerminal } from '@hangar/shared'
import { ConfigError, loadConfig } from './config.ts'
import { type Ctx, createContext } from './context.ts'
import { configCommand } from './core/config/command.ts'
import { configSync } from './core/config/sync.ts'
import { moduleRegistry } from './core/modules/index.ts'
import { setModuleEnabled } from './core/modules/toggle.ts'
import { createLogger } from './logger.ts'
import {
  type Deployment,
  getDeployment,
  listDeployments,
  listLogs,
} from './modules/deployments/repo.ts'
import { queueBranchHead, queueDeployment } from './modules/deployments/service.ts'
import { getProjectByName, listProjects, type Project } from './modules/projects/repo.ts'
import { checkPart, followRuntimeLogs, projectViews } from './modules/projects/service.ts'
import { serviceContainerName } from './platform/names.ts'

const USAGE = `Usage: hangar <command>

  status                       Every app and module, and whether it is running
  deploy <app> [--sha <sha>] [--detach]
                               Build and start the app's latest commit (or one commit), and
                               follow the build log until it is live
  logs <app> [--part <name>] [--build] [-f]
                               What the app is printing (or its latest build log); -f keeps
                               following until Ctrl+C
  exec <app> [--part <name>] -- <command…>
                               Run a command inside the app, like: hangar exec web -- ls /data
  history <app>                The app's recent deployments

  config validate [-]          Check hangar.yml (or the text on standard input)
  config plan                  What \`config apply\` would change
  config apply                 Make the server match hangar.yml in full
  config show                  hangar.yml as Hangar would write it now
  config history               The latest changes to hangar.yml and where they came from
  config edit                  Open hangar.yml in $EDITOR, then check it (on the computer only)

  modules                      The installed modules and whether each is on
  modules enable|disable <id>  Turn a module on or off (writes hangar.yml too)
  <module> <command> [args]    A module's own commands; \`hangar <module>\` lists them

  version                      The version of Hangar this server runs`

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  strict: false,
  options: {
    sha: { type: 'string' },
    part: { type: 'string' },
    detach: { type: 'boolean' },
    build: { type: 'boolean' },
    follow: { type: 'boolean', short: 'f' },
    tail: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

class UsageError extends Error {}

async function app(ctx: Ctx, name: string | undefined): Promise<Project> {
  if (!name) throw new UsageError('Name the app, like: hangar logs web')
  const found = await getProjectByName(ctx.db, name)
  if (!found) throw new Error(`There is no app named ${name}. See them all with: hangar status`)
  return found
}

/** A deployment in one line: `#12  ready  1a2b3c4  manual  Fix the header`. */
function describe(d: Deployment): string {
  const failure = d.failureCode ? ` (${d.failureCode})` : ''
  const message = d.commitMessage ? `  ${d.commitMessage.split('\n')[0]}` : ''
  return `#${d.number}  ${d.status}${failure}  ${d.commitSha.slice(0, 7)}  ${d.trigger}${message}`
}

async function printBuildLog(ctx: Ctx, deploymentId: string, after = -1): Promise<number> {
  for (const row of await listLogs(ctx.db, deploymentId, after)) {
    console.log(row.stream === 'system' ? `▸ ${row.line}` : row.line)
    after = row.seq
  }
  return after
}

/** Prints the build log as it is written, until the deployment finishes. */
async function followBuild(ctx: Ctx, deployment: Deployment): Promise<Deployment> {
  let seq = -1
  for (;;) {
    // The status first: the pipeline saves every log line before it saves a final status.
    const current = (await getDeployment(ctx.db, deployment.id))!
    seq = await printBuildLog(ctx, deployment.id, seq)
    if (isTerminal(current.status)) return current
    await sleep(500)
  }
}

/** Pads columns so a table reads in a terminal. */
function table(rows: string[][]): string {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)))
  return rows
    .map((r) =>
      r
        .map((cell, i) => cell.padEnd(widths[i]!))
        .join('  ')
        .trimEnd(),
    )
    .join('\n')
}

async function status(ctx: Ctx) {
  const projects = await listProjects(ctx.db)
  const views = await projectViews(ctx, projects)
  console.log(`Hangar ${ctx.config.version}`)
  if (!views.length) {
    console.log('\nNo apps yet. Add one from the dashboard, or under apps: in hangar.yml.')
  } else {
    const rows = [['APP', 'STATE', 'LIVE', 'ADDRESS']]
    for (const v of views) {
      const state =
        v.desiredState === 'stopped'
          ? 'stopped'
          : v.latest && !isTerminal(v.latest.status)
            ? v.latest.status
            : v.current
              ? 'running'
              : (v.latest?.status ?? 'never deployed')
      const live = v.current ? `#${v.current.number}` : '-'
      rows.push([v.name, state, live, v.publicUrls[0] ?? v.url ?? v.httpsUrl ?? '-'])
    }
    console.log(`\n${table(rows)}`)
  }
  const modules = await moduleRegistry(ctx).views(true)
  if (modules.length) {
    console.log(`\n${table([['MODULE', 'STATE'], ...modules.map((m) => [m.id, moduleState(m)])])}`)
  }
}

function moduleState(m: { enabled: boolean; services: { running: boolean }[] }): string {
  if (!m.enabled) return 'off'
  const down = m.services.filter((s) => !s.running).length
  return down ? `on, ${down} of ${m.services.length} services starting` : 'on'
}

async function deploy(ctx: Ctx, name: string | undefined) {
  const project = await app(ctx, name)
  const deployment = flags.sha
    ? await queueDeployment(ctx, project, { commitSha: String(flags.sha), trigger: 'manual' })
    : await queueBranchHead(ctx, project, 'manual')
  console.error(`Deployment #${deployment.number} of ${project.name} is queued.`)
  if (flags.detach) return
  const done = await followBuild(ctx, deployment)
  console.log(`\n${describe(done)}`)
  if (done.failureReason) console.log(done.failureReason)
  if (done.status === 'ready') {
    const [view] = await projectViews(ctx, [project])
    const address = view?.publicUrls[0] ?? view?.url
    if (address) console.log(`Live at ${address}`)
  } else process.exitCode = 1
}

async function logs(ctx: Ctx, name: string | undefined) {
  const project = await app(ctx, name)
  if (flags.build) {
    const [latest] = await listDeployments(ctx.db, project.id, 1)
    if (!latest) throw new Error(`${project.name} has not been deployed yet.`)
    if (flags.follow && !isTerminal(latest.status)) await followBuild(ctx, latest)
    else await printBuildLog(ctx, latest.id)
    console.log(`\n${describe((await getDeployment(ctx.db, latest.id))!)}`)
    return
  }
  const controller = new AbortController()
  const part = typeof flags.part === 'string' ? flags.part : undefined
  const stream = await followRuntimeLogs(ctx, project, controller.signal, part)
  if (!stream)
    throw new Error(`${part ? `${part} of ${project.name}` : project.name} is not running.`)
  // Without -f: what is there now, then stop once the stream goes quiet for a moment.
  let quiet: NodeJS.Timeout | undefined
  const settle = () => {
    clearTimeout(quiet)
    quiet = setTimeout(() => controller.abort(), 750)
  }
  process.once('SIGINT', () => controller.abort())
  if (!flags.follow) settle()
  try {
    for await (const chunk of stream) {
      process.stdout.write(chunk as Buffer)
      if (!flags.follow) settle()
    }
  } catch (error) {
    if (!controller.signal.aborted) throw error
  } finally {
    clearTimeout(quiet)
  }
}

/** The workload to run a command in: the live copy of the app, or one of its parts. */
async function containerOf(ctx: Ctx, project: Project): Promise<string> {
  const part = typeof flags.part === 'string' ? flags.part : undefined
  if (part) {
    const name = serviceContainerName(project.name, checkPart(ctx, project, part))
    if (!(await ctx.runtime.inspect(name))?.running) throw new Error(`${part} is not running.`)
    return name
  }
  // The first running copy (D84).
  const [live] = (await ctx.runtime.list({ kind: 'app', projectId: project.id }))
    .filter((c) => c.running && c.deploymentId === project.currentDeploymentId)
    .sort((a, b) => a.name.localeCompare(b.name))
  if (!live) throw new Error(`${project.name} is not running.`)
  return live.id
}

async function exec(ctx: Ctx, args: string[]) {
  const dash = process.argv.indexOf('--')
  const command = dash >= 0 ? process.argv.slice(dash + 1) : args.slice(1)
  const project = await app(ctx, args[0])
  if (!command.length)
    throw new UsageError('Give the command after --, like: hangar exec web -- ls')
  const result = await ctx.runtime.exec(await containerOf(ctx, project), command, 60_000)
  if (result.output) console.log(result.output)
  process.exitCode = result.exitCode
}

async function modules(ctx: Ctx, args: string[]) {
  const registry = moduleRegistry(ctx)
  const [sub, id] = args
  if (!sub) {
    const views = await registry.views(true)
    if (!views.length) return console.log('No modules are installed.')
    for (const m of views)
      console.log(`${m.id.padEnd(16)}${moduleState(m).padEnd(12)}${m.description}`)
    return
  }
  if ((sub !== 'enable' && sub !== 'disable') || !id) throw new UsageError(USAGE)
  const view = await setModuleEnabled(ctx, id, sub === 'enable')
  await configSync(ctx).exportNow()
  console.error(
    `${view.name} is ${view.enabled ? 'on' : 'off'}. Its services ${view.enabled ? 'start' : 'stop'} within a minute.`,
  )
}

async function moduleCommand(ctx: Ctx, id: string, args: string[]): Promise<boolean> {
  const registry = moduleRegistry(ctx)
  const module = registry.modules.find((m) => m.id === id)
  if (!module) return false
  const [name, ...rest] = args
  const found = name ? registry.command(id, name) : null
  if (!found) {
    const commands = module.commands ?? []
    console.log(
      commands.length
        ? `${module.name} commands:\n${commands.map((c) => `  hangar ${id} ${c.name.padEnd(14)}${c.summary}`).join('\n')}`
        : `${module.name} has no commands.`,
    )
    if (name) process.exitCode = 1
    return true
  }
  const state = await registry.state(id, true)
  if (!state.enabled)
    throw new Error(`${module.name} is off. Turn it on with: hangar modules enable ${id}`)
  process.exitCode = await found.command.run(ctx, {
    args: rest,
    settings: state.settings,
    print: (line) => console.log(line),
  })
  return true
}

async function main() {
  const [command, ...args] = positionals
  if (!command || command === 'help' || flags.help) {
    console.log(USAGE)
    return
  }
  const config = loadConfig(process.env)
  if (command === 'version') return console.log(config.version)
  const { ctx, close } = createContext(config, createLogger({ ...config, logLevel: 'warn' }))
  try {
    switch (command) {
      case 'status':
        return await status(ctx)
      case 'deploy':
        return await deploy(ctx, args[0])
      case 'logs':
        return await logs(ctx, args[0])
      case 'exec':
        return await exec(ctx, args)
      // The computer's own `hangar exec` asks for the workload's name, then runs `docker exec -it`
      // itself so the command gets a terminal. Not in the usage: it is plumbing.
      case 'container':
        return console.log(await containerOf(ctx, await app(ctx, args[0])))
      case 'history': {
        const project = await app(ctx, args[0])
        for (const d of await listDeployments(ctx.db, project.id, 10)) {
          console.log(describe(d) + (d.id === project.currentDeploymentId ? '  ← live' : ''))
        }
        return
      }
      case 'config':
        if (args[0] === 'edit') {
          throw new Error(
            'Run `hangar config edit` on the computer itself, not inside hangar-core.',
          )
        }
        return await configCommand(ctx, args, () => console.error(USAGE))
      case 'modules':
        return await modules(ctx, args)
      default:
        if (await moduleCommand(ctx, command, args)) return
        console.error(`hangar has no command ${command}.\n\n${USAGE}`)
        process.exitCode = 1
    }
  } finally {
    await close()
  }
}

main().catch((error: unknown) => {
  if (error instanceof UsageError) console.error(error.message)
  else console.error(error instanceof ConfigError || error instanceof Error ? error.message : error)
  process.exit(1)
})

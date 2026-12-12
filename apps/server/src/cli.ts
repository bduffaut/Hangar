// hangar-admin: administration from the server's command line. In production it runs inside
// hangar-core (`docker exec -it hangar-core hangar-admin …`); the installer calls it too.
import { createInterface } from 'node:readline'
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  schemas,
  sslipDomain,
  towerHostname,
} from '@hangar/shared'
import { ConfigError, loadConfig } from './config.ts'
import { createContext } from './context.ts'
import { getSettings } from './modules/settings/repo.ts'
import { createLogger } from './logger.ts'
import { issueSetupCode, resetPassword } from './modules/auth/service.ts'
import { updateSettings } from './modules/settings/service.ts'
import { queueBranchHead } from './modules/deployments/service.ts'
import { installCatalogApp } from './modules/projects/service.ts'
import { users } from './db/schema.ts'
import { eq } from 'drizzle-orm'
import { formatProblems } from '@hangar/shared/config'
import { listRevisions } from './core/config/current.ts'
import { configSync } from './core/config/sync.ts'

const USAGE = `Usage: hangar-admin <command>

  issue-setup-code           Print a new one-time setup code (only before the first account exists)
  reset-password <username>  Set a new password, read from standard input; signs out all sessions
  set-lan-ip <address>       Change the address devices use to reach Hangar (if the server's IP
                             changed and the Control Tower no longer opens)
  install-app <catalog-id> <owner> [name]
                             Install an app from the catalog for an account and start it, as
                             that account would from Apps (an admin account for admin-only apps)

  config validate [-]        Check hangar.yml (or the text on standard input) without applying it
  config plan                What \`config apply\` would change, without changing anything
  config apply               Make the server match hangar.yml in full
  config show                hangar.yml as Hangar would write it now
  config history             The latest changes to hangar.yml and where they came from`

/** The first line of standard input, so a typed password ends with Enter (no Ctrl+D needed). */
async function readLine(): Promise<string> {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  try {
    for await (const line of lines) return line
    return ''
  } finally {
    lines.close()
  }
}

/** All of standard input. */
async function readAll(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function configCommand(ctx: Parameters<typeof configSync>[0], args: string[]) {
  const sync = configSync(ctx)
  const [sub, arg] = args
  switch (sub) {
    case 'validate': {
      const text = arg === '-' ? await readAll() : (await sync.store.read())?.text
      if (text === undefined) throw new Error(`There is no ${sync.store.file} yet.`)
      const problems = sync.validate(text)
      if (problems.length) {
        console.log(formatProblems(problems))
        process.exitCode = 1
      } else console.error('hangar.yml is valid.')
      return
    }
    case 'plan': {
      const outcome = await sync.plan()
      if (!outcome.ok) {
        console.log(formatProblems(outcome.problems))
        process.exitCode = 1
        return
      }
      console.log(
        outcome.lines.length
          ? outcome.lines.join('\n')
          : 'Nothing to change: the server matches hangar.yml.',
      )
      return
    }
    case 'apply': {
      const outcome = await sync.apply()
      if (!outcome.ok) {
        console.log(formatProblems(outcome.problems))
        process.exitCode = 1
        return
      }
      for (const line of outcome.lines) console.log(line)
      for (const line of [...outcome.problems, ...outcome.failures]) console.log(`! ${line}`)
      if (!outcome.lines.length && !outcome.failures.length && !outcome.problems.length) {
        console.error('Nothing to change: the server matches hangar.yml.')
      }
      if (outcome.failures.length || outcome.problems.length) process.exitCode = 1
      return
    }
    case 'show':
      process.stdout.write(await sync.render())
      return
    case 'history':
      for (const revision of await listRevisions(ctx, Number(arg) || 20)) {
        const when = revision.createdAt.toISOString().slice(0, 19).replace('T', ' ')
        console.log(
          `${when}  ${revision.source}${revision.problems.length ? '  (not applied in full)' : ''}`,
        )
        for (const line of [...revision.changes, ...revision.problems.map((p) => `! ${p}`)]) {
          console.log(`    ${line}`)
        }
      }
      return
    default:
      throw new Error(USAGE)
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  const config = loadConfig(process.env)
  const { ctx, close } = createContext(config, createLogger({ ...config, logLevel: 'warn' }))
  try {
    switch (command) {
      case 'issue-setup-code': {
        const code = await issueSetupCode(ctx)
        if (!code) {
          console.log('Hangar is already set up. Sign in with your account instead.')
          // Servers once paired with a central Hangar (0.2.0) have an admin made for the relay,
          // with no password; without GitHub sign-in here nobody could get in. Say how.
          const { rows } = await ctx.db.execute(
            `select username from users where role = 'admin' and password_hash is null`,
          )
          const settings = await getSettings(ctx.db)
          if (rows.length > 0 && !settings.githubApp) {
            const names = rows.map((r) => String(r.username))
            console.log(
              `No password is set for ${names.join(', ')}. Set one with: sudo hangar-admin reset-password ${names[0]}`,
            )
          }
          break
        }
        // Only the code goes to stdout, so the installer can capture it.
        console.log(code)
        break
      }
      case 'reset-password': {
        const [username] = args
        if (!username) throw new Error(USAGE)
        // Through `docker exec -i` there is no terminal to hide the typing, so say so.
        console.error('Type the new password and press Enter (it shows as you type):')
        const password = await readLine()
        if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
          throw new Error(
            `The password must be ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters.`,
          )
        }
        await resetPassword(ctx, username, password)
        console.error(`Password changed for ${username}. All of its sessions were signed out.`)
        break
      }
      case 'set-lan-ip': {
        const parsed = schemas.settingsPatch.shape.lanIp.safeParse(args[0])
        if (!parsed.success || !parsed.data) {
          throw new Error(`Enter an IPv4 address, like 192.168.1.50.\n\n${USAGE}`)
        }
        await updateSettings(ctx, { lanIp: parsed.data })
        const tower = towerHostname(sslipDomain(parsed.data))
        console.error(`Hangar now answers at http://${tower} and http://${parsed.data}`)
        break
      }
      case 'install-app': {
        const [catalogId, username, chosenName] = args
        if (!catalogId || !username) throw new Error(USAGE)
        const [owner] = await ctx.db
          .select({ id: users.id, role: users.role })
          .from(users)
          .where(eq(users.username, username))
        if (!owner) throw new Error(`There is no account named ${username}.`)
        const project = await installCatalogApp(ctx, owner, catalogId, {
          name: chosenName ?? catalogId,
        })
        const deployment = await queueBranchHead(ctx, project, 'manual')
        console.error(
          `Installed ${project.name} for ${username}; deployment #${deployment.number} is queued. Follow it on the app's page.`,
        )
        break
      }
      case 'config':
        await configCommand(ctx, args)
        break
      default:
        console.error(USAGE)
        process.exitCode = command ? 1 : 0
    }
  } finally {
    await close()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError || error instanceof Error ? error.message : error)
  process.exit(1)
})

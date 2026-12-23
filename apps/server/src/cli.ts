// hangar-admin: administration from the server's command line. In production it runs inside
// hangar-core (`docker exec -it hangar-core hangar-admin …`); the installer calls it too.
import { createInterface } from 'node:readline'
import {
  CLUSTER_MODULE_ID,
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
import { HTTPS_MODES } from '@hangar/shared/config'
import { configCommand } from './core/config/command.ts'
import { configSync } from './core/config/sync.ts'
import { setSettings } from './modules/settings/repo.ts'
import { syncRouting } from './worker/reconciler.ts'
import { moduleRegistry } from './core/modules/index.ts'
import { addServer, forgetServer } from './modules/cluster/service.ts'
import { createLibrary, libraryList } from './modules/storage/service.ts'

const USAGE = `Usage: hangar-admin <command>

  issue-setup-code           Print a new one-time setup code (only before the first account exists)
  reset-password <username>  Set a new password, read from standard input; signs out all sessions
  set-lan-ip <address>       Change the address devices use to reach Hangar (if the server's IP
                             changed and the dashboard no longer opens)
  set-https <mode> [--staging]
                             How public addresses get HTTPS: tailscale, acme (Let's Encrypt on
                             port 443), cloudflare or off. The same as proxy.https in hangar.yml
  install-app <catalog-id> <owner> [name]
                             Install an app from the catalog for an account and start it, as
                             that account would from Apps (an admin account for admin-only apps)
  library add <name> <path> [--writable]
                             Let apps use a folder of this computer, read-only unless --writable,
                             as Settings → Storage → Add library does (for scripted set-ups)
  library list               The libraries apps may use
  server-terminal add <hostname> | off
                             Used by \`sudo hangar-terminal\`, which gives this server a terminal
                             under Computers. Run that instead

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
      case 'set-https': {
        const mode = HTTPS_MODES.find((m) => m === args[0])
        if (!mode) throw new Error(`Choose one of ${HTTPS_MODES.join(', ')}.\n\n${USAGE}`)
        const staging = mode === 'acme' && args.includes('--staging')
        await setSettings(ctx.db, { https: { mode, staging } })
        await syncRouting(ctx)
        await configSync(ctx).exportNow()
        console.error(
          mode === 'acme'
            ? `Public addresses now get ${staging ? "test certificates from Let's Encrypt's staging service" : "certificates from Let's Encrypt"} on port 443.`
            : `HTTPS mode is now ${mode}.`,
        )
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
      case 'library': {
        const [action, name, path] = args
        if (action === 'list') {
          for (const l of await libraryList(ctx)) {
            console.log(`${l.name}\t${l.path}\t${l.writable ? 'apps can write' : 'read-only'}`)
          }
          break
        }
        if (action !== 'add' || !name || !path) throw new Error(USAGE)
        const library = await createLibrary(ctx, {
          name,
          path,
          writable: args.includes('--writable'),
        })
        console.error(
          `Added library ${library.name} (${library.path}). Give it to an app in the app's Storage, or with libraries: in hangar.yml.`,
        )
        break
      }
      case 'server-terminal': {
        const [action, hostname] = args
        if (action === 'off') {
          await forgetServer(ctx)
          break
        }
        if (action !== 'add' || !hostname) throw new Error(USAGE)
        const { enabled } = await moduleRegistry(ctx).state(CLUSTER_MODULE_ID)
        if (!enabled) {
          throw new Error(
            'Computers is turned off in Hangar. Turn it on under Settings → System → Modules, then run this again.',
          )
        }
        const { key, name } = await addServer(ctx, hostname)
        console.error(`This server is called ${name} in Hangar.`)
        // Only the key goes to stdout, so the script can capture it.
        console.log(key)
        break
      }
      case 'config':
        await configCommand(ctx, args, () => console.error(USAGE))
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

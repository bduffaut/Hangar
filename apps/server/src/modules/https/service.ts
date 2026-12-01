import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { HTTPS_PORT_SLOTS, MAX_HTTPS_APPS, privateHttpsUrl } from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import type { Project } from '../projects/repo.ts'
import { listHttpsPorts, setHttpsPort } from './repo.ts'

// Private HTTPS for apps (D57). A Tailscale machine has one `ts.net` name, so each app takes a port
// on it: `https://<machine>.<tailnet>.ts.net:8401`. Tailscale makes and renews the certificates;
// core only decides which ports are wanted and writes them to a file the computer's own helper
// reads (`hangar-tailscale sync`), because core cannot, and should not, run `tailscale` itself.

/** Whether the tailnet has HTTPS certificates, so the Control Tower already has an https name. */
export const httpsAvailable = (ctx: Ctx): boolean =>
  ctx.config.tailscaleHttps && ctx.config.tailscaleHostname !== null

/** An app's private HTTPS address, or null when it has no port or Hangar has no Tailscale name. */
export function httpsUrlOf(ctx: Ctx, port: number | null): string | null {
  return port !== null && ctx.config.tailscaleHostname
    ? privateHttpsUrl(ctx.config.tailscaleHostname, port)
    : null
}

export class HttpsError extends UserError {
  constructor(message: string, hint?: string, code = 'invalid_https') {
    super(400, code, message, hint)
  }
}

export const HTTPS_OFF = new HttpsError(
  'HTTPS is not turned on for your Tailscale network, so an app cannot have a private https:// address yet.',
  'Turn on HTTPS Certificates at https://login.tailscale.com/admin/dns, then run: sudo hangar-tailscale',
  'https_unavailable',
)

/** Gives the app a port for private HTTPS, or takes it away. A port stays with its app. */
export async function setPrivateHttps(ctx: Ctx, project: Project, on: boolean): Promise<void> {
  if (!on) {
    if (project.httpsPort !== null) await setHttpsPort(ctx.db, project.id, null)
    await writeHttpsPorts(ctx)
    return
  }
  if (project.httpsPort !== null) return
  if (!httpsAvailable(ctx)) throw HTTPS_OFF
  if (!project.web) {
    throw new HttpsError('Only apps with a web page can have an https:// address.')
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const used = new Set((await listHttpsPorts(ctx.db)).map((p) => p.httpsPort))
    let port: number | null = null
    for (let p: number = HTTPS_PORT_SLOTS.from; p <= HTTPS_PORT_SLOTS.to; p++) {
      if (!used.has(p)) {
        port = p
        break
      }
    }
    if (port === null) {
      throw new HttpsError(
        `Hangar can give https:// addresses to ${MAX_HTTPS_APPS} apps, and they are all taken.`,
        'Turn it off for an app you no longer open this way.',
      )
    }
    try {
      await setHttpsPort(ctx.db, project.id, port)
      await writeHttpsPorts(ctx)
      return
    } catch (error) {
      // Another install took the same port a moment ago: try the next one.
      if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error
    }
  }
  throw new HttpsError('Could not pick a port for the https:// address. Try again.')
}

// The files shared with the computer's helper (`/opt/hangar/state`, mounted into core).

const PORTS_FILE = 'https-ports'
const STATUS_FILE = 'https-status'

/**
 * Writes the ports the computer should serve over HTTPS, one per line, for the helper that runs
 * `tailscale serve`. Only rewritten when the list changed, so the helper wakes once per change.
 */
export async function writeHttpsPorts(ctx: Ctx): Promise<void> {
  const wanted = (await listHttpsPorts(ctx.db)).map((p) => p.httpsPort)
  const content = wanted.map((p) => `${p}\n`).join('')
  const file = path.join(ctx.config.stateDir, PORTS_FILE)
  try {
    if ((await readFile(file, 'utf8').catch(() => null)) === content) return
    await mkdir(ctx.config.stateDir, { recursive: true })
    // In place, not by renaming a new file over it: systemd's path unit watches this file, and a
    // few bytes written in one go cannot be read half done.
    await writeFile(file, content)
  } catch (error) {
    // Development has no state folder: the address still shows, the helper is just not told.
    ctx.log.warn({ err: error }, 'Could not write the list of https ports for the computer')
  }
}

/**
 * What the helper last did for each port: `ok`, or a sentence on what failed. Missing when the
 * helper has not run yet.
 */
export async function readHttpsStatus(ctx: Ctx): Promise<Map<number, string>> {
  const text = await readFile(path.join(ctx.config.stateDir, STATUS_FILE), 'utf8').catch(() => '')
  const status = new Map<number, string>()
  for (const line of text.split('\n')) {
    const match = /^(\d+) (.+)$/.exec(line.trim())
    if (match) status.set(Number(match[1]), match[2]!)
  }
  return status
}

/** What went wrong for a port, in words, or null when the helper has not complained. */
export function httpsProblemOf(port: number | null, status: Map<number, string>): string | null {
  if (port === null) return null
  const said = status.get(port)
  return said && said !== 'ok' ? said : null
}

// Asks an app for a page, as a visitor would (D104): straight to its container, and over the
// internet at each public address. Only ever an app's own addresses, and redirects are reported
// instead of followed, so this never becomes a way to make core ask for something else.
import type { Ctx } from '../../context.ts'
import { appUpstreamUrl } from '../../platform/proxy.ts'
import { upstreamHost } from '../../worker/app-container.ts'
import { getDeployment } from '../deployments/repo.ts'
import type { Project } from '../projects/repo.ts'
import { hideSecrets } from './text.ts'

const TIMEOUT_MS = 10_000
const READ_BYTES = 256 * 1024
const TEXT_CHARS = 2_000
const HEADERS_MAX = 40
const ADDRESSES_MAX = 5

export interface Answer {
  from: 'the server' | 'the internet'
  url: string
  status?: number
  /** Until the first of the answer, and until the end of what was read. */
  firstByteMs?: number
  totalMs?: number
  bytes?: number
  /** There was more than Hangar reads. */
  cutOff?: true
  headers?: Record<string, string>
  text?: string
  problem?: string
}

/** Headers without what signs someone in, and with the app's own secrets hidden. */
function headersOf(response: Response, env: Record<string, string>): Record<string, string> {
  const shown: Record<string, string> = {}
  for (const [name, value] of [...response.headers].slice(0, HEADERS_MAX)) {
    shown[name] =
      name === 'set-cookie'
        ? response.headers
            .getSetCookie()
            .map((cookie) => `${cookie.split('=')[0]}=[hidden]`)
            .join(', ')
        : hideSecrets([value], env)[0]!.slice(0, 300)
  }
  return shown
}

async function ask(
  from: Answer['from'],
  url: string,
  env: Record<string, string>,
  showText: boolean,
  host?: string,
): Promise<Answer> {
  const started = performance.now()
  const since = () => Math.round(performance.now() - started)
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'User-Agent': 'Hangar-Check', ...(host ? { 'X-Forwarded-Host': host } : {}) },
    })
    const firstByteMs = since()
    const parts: Uint8Array[] = []
    let bytes = 0
    const reader = response.body?.getReader()
    while (reader && bytes < READ_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      bytes += value.length
    }
    const cutOff = bytes >= READ_BYTES
    await reader?.cancel().catch(() => {})
    const type = response.headers.get('content-type') ?? ''
    const readable = /^text\/|json|xml|javascript/.test(type)
    return {
      from,
      url,
      status: response.status,
      firstByteMs,
      totalMs: since(),
      bytes,
      ...(cutOff ? { cutOff } : {}),
      headers: headersOf(response, env),
      ...(showText
        ? {
            // Hidden before it is cut: half a secret at the edge would not be recognised.
            text: readable
              ? hideSecrets([Buffer.concat(parts).toString('utf8')], env)[0]!.slice(0, TEXT_CHARS)
              : `Not text (${type || 'no content type'}).`,
          }
        : {}),
    }
  } catch (error) {
    const { name, cause } = error as Error & { cause?: { code?: string } }
    return {
      from,
      url,
      problem:
        name === 'TimeoutError'
          ? `No answer within ${TIMEOUT_MS / 1000} seconds.`
          : `Could not connect${cause?.code ? ` (${cause.code})` : ''}.`,
    }
  }
}

/** `path` must start with a single slash. */
export async function checkApp(
  ctx: Ctx,
  project: Project,
  path: string,
  env: Record<string, string>,
  showText: boolean,
): Promise<Answer[]> {
  const live = project.currentDeploymentId
    ? await getDeployment(ctx.db, project.currentDeploymentId)
    : null
  const inside = async (): Promise<Answer[]> => {
    if (!live?.port) return []
    const host = await upstreamHost(ctx, project, live.number)
    const origin = appUpstreamUrl({ host, port: live.port })
    return [await ask('the server', `${origin}${path}`, env, showText, project.hostnames[0])]
  }
  const answers = await Promise.all([
    inside(),
    ...project.hostnames
      .slice(0, ADDRESSES_MAX)
      .map(async (name) => [await ask('the internet', `https://${name}${path}`, env, showText)]),
  ])
  return answers.flat()
}

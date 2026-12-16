// How the dashboard talks to Hangar over HTTP when things go wrong: a request that hangs is given
// up after a while, and a read that meets a restarting Hangar is tried once more before the page
// hears about it. Kept apart from api/client.ts so it can be tested without the endpoint list.

/** Reads are quick; a change may run a while (an update check, a config apply). */
export const READ_TIMEOUT_MS = 30_000
export const WRITE_TIMEOUT_MS = 120_000
/** How long to wait before the one quiet retry of a read. */
export const RETRY_DELAY_MS = 800

/** Answers that mean Hangar (or the proxy in front of it) is restarting, not that it refused. */
export const RESTARTING_STATUSES = new Set([502, 503, 504])

export type Failure = 'network' | 'timeout'

export class RequestFailed extends Error {
  constructor(readonly reason: Failure) {
    super(reason)
  }
}

interface Options {
  method: string
  /** Overrides the timeout picked from the method. */
  timeoutMs?: number
  /** For tests. */
  fetchImpl?: typeof fetch
  wait?: (ms: number) => Promise<void>
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function once(url: string, init: RequestInit, timeoutMs: number, fetchImpl: typeof fetch) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } catch {
    throw new RequestFailed(controller.signal.aborted ? 'timeout' : 'network')
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fetches with a timeout. A GET that fails to connect, or that meets a restarting Hangar, is tried
 * once more; a change is never repeated, since it may already have happened.
 */
export async function request(url: string, init: RequestInit, options: Options): Promise<Response> {
  const { method, fetchImpl = fetch, wait = sleep } = options
  const read = method === 'GET'
  const timeoutMs = options.timeoutMs ?? (read ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS)
  const attempt = () => once(url, { ...init, method }, timeoutMs, fetchImpl)
  if (!read) return attempt()
  try {
    const response = await attempt()
    if (!RESTARTING_STATUSES.has(response.status)) return response
  } catch (error) {
    if (!(error instanceof RequestFailed) || error.reason === 'timeout') throw error
  }
  await wait(RETRY_DELAY_MS)
  return attempt()
}

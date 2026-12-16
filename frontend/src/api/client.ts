import {
  APP_IMPORT_NAME_HEADER,
  APP_IMPORT_PASSPHRASE_HEADER,
  APP_IMPORT_PATH,
  type Contract,
  type EndpointName,
  errorCopy,
  type ImportAppResult,
} from '@hangar/shared'
import type { z } from 'zod'
import endpoints from 'virtual:hangar-endpoints'
import { demoCall } from '../demo/api.ts'
import { isDemo } from '../demo/mode.ts'
import { request, RequestFailed, RESTARTING_STATUSES } from '../lib/request.ts'

type Schema<N extends EndpointName, K extends 'params' | 'query' | 'body'> = Contract[N] extends {
  [P in K]: infer S extends z.ZodType
}
  ? z.input<S>
  : never

/** What a call needs: only the parts its endpoint declares. */
export type CallInput<N extends EndpointName> = ([Schema<N, 'params'>] extends [never]
  ? object
  : { params: Schema<N, 'params'> }) &
  ([Schema<N, 'query'>] extends [never] ? object : { query?: Schema<N, 'query'> }) &
  ([Schema<N, 'body'>] extends [never] ? object : { body: Schema<N, 'body'> })

export type CallResult<N extends EndpointName> = z.output<Contract[N]['response']>

/** An error from the API, with its plain-language message and an optional hint. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly hint?: string,
  ) {
    super(message)
  }
}

let csrfToken: string | null = null
const unauthorizedListeners = new Set<() => void>()

/** The session's CSRF token, sent with every request that changes something. */
export function setCsrfToken(token: string | null) {
  csrfToken = token
}

/** Called when a request finds the session has ended. */
export function onUnauthorized(listener: () => void) {
  unauthorizedListeners.add(listener)
  return () => unauthorizedListeners.delete(listener)
}

function buildUrl(path: string, params?: Record<string, unknown>, query?: Record<string, unknown>) {
  const filled = path.replace(/:(\w+)/g, (_, key: string) =>
    encodeURIComponent(String(params?.[key] ?? '')),
  )
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(key, String(value))
  }
  const qs = search.toString()
  return qs ? `${filled}?${qs}` : filled
}

/** Calls one endpoint of the contract: `api('getProject', { params: { id } })`. */
export async function api<N extends EndpointName>(
  name: N,
  ...[input]: keyof CallInput<N> extends never ? [input?: CallInput<N>] : [input: CallInput<N>]
): Promise<CallResult<N>> {
  const endpoint = endpoints[name]
  const { params, query, body } = (input ?? {}) as {
    params?: Record<string, unknown>
    query?: Record<string, unknown>
    body?: unknown
  }
  // The tour without an account: answered from the sample hangar, except what the visitor needs
  // to know about this site itself (whether sign-up is open).
  if (isDemo() && name !== 'setupStatus') {
    try {
      return (await demoCall(name, { params, query, body })) as CallResult<N>
    } catch (e) {
      const { status = 0, code = 'tour', message = errorCopy.unexpected } = e as Partial<ApiError>
      throw new ApiError(status, code, message)
    }
  }
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (endpoint.method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken

  let response: Response
  try {
    response = await request(
      buildUrl(endpoint.path, params, query),
      {
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
      },
      { method: endpoint.method },
    )
  } catch (e) {
    if (e instanceof RequestFailed && e.reason === 'timeout') {
      throw new ApiError(0, 'timeout', errorCopy.timeout, errorCopy.timeoutHint)
    }
    throw new ApiError(0, 'network', errorCopy.network)
  }

  let readable = true
  const payload: unknown = await response.json().catch(() => {
    readable = false
    return null
  })
  if (!response.ok) {
    const error = (payload as { error?: { code: string; message: string; hint?: string } } | null)
      ?.error
    if (response.status === 401 && endpoint.access !== 'public') {
      for (const listener of unauthorizedListeners) listener()
    }
    // A proxy's own error page has no message of ours: Hangar is restarting or updating.
    if (!error && RESTARTING_STATUSES.has(response.status)) {
      throw new ApiError(response.status, 'restarting', errorCopy.restarting)
    }
    throw new ApiError(
      response.status,
      error?.code ?? 'unexpected',
      error?.message ?? errorCopy.unexpected,
      error?.hint,
    )
  }
  // Cut off on the way: not an answer, whatever its status says.
  if (!readable) throw new ApiError(0, 'network', errorCopy.network)
  return payload as CallResult<N>
}

/**
 * Sends a .hangar file from another Hangar (D71). Not in the contract: the body is the file itself.
 * Uses XMLHttpRequest for the upload's progress, which fetch does not report.
 */
export function uploadAppArchive(
  file: File,
  passphrase: string,
  name: string,
  onProgress: (share: number) => void,
): Promise<ImportAppResult> {
  if (isDemo()) {
    return Promise.reject(new ApiError(400, 'tour', 'Bringing in an app is off in the tour.'))
  }
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', APP_IMPORT_PATH)
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.setRequestHeader('Accept', 'application/json')
    request.setRequestHeader(APP_IMPORT_PASSPHRASE_HEADER, encodeURIComponent(passphrase))
    if (name) request.setRequestHeader(APP_IMPORT_NAME_HEADER, encodeURIComponent(name))
    if (csrfToken) request.setRequestHeader('X-CSRF-Token', csrfToken)
    request.withCredentials = true
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    request.onerror = () => reject(new ApiError(0, 'network', errorCopy.network))
    request.onload = () => {
      let payload: unknown = null
      try {
        payload = JSON.parse(request.responseText)
      } catch {
        // Not JSON: answered below as unexpected.
      }
      if (request.status >= 200 && request.status < 300) {
        resolve(payload as ImportAppResult)
        return
      }
      const error = (payload as { error?: { code: string; message: string; hint?: string } } | null)
        ?.error
      reject(
        new ApiError(
          request.status,
          error?.code ?? 'unexpected',
          error?.message ?? errorCopy.unexpected,
          error?.hint,
        ),
      )
    }
    request.send(file)
  })
}

/** A message for any thrown value, for toasts and inline errors. */
export function messageOf(error: unknown): string {
  if (error instanceof ApiError)
    return error.hint ? `${error.message} ${error.hint}` : error.message
  return errorCopy.unexpected
}

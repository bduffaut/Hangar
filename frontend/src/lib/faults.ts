// Which errors take a page down and which only need saying. Vue tells where an error came from:
// in a development build as words ("render function"), in a production build as a code
// ("…#runtime-1"). Only a page that could not be drawn is replaced by the error panel; a failed
// click or watcher leaves the page as it is and shows a message instead.

const PAGE_BREAKING = new Set(['setup function', 'render function', 'runtime-0', 'runtime-1'])

export function breaksPage(info: string): boolean {
  const where = info.includes('#') ? info.slice(info.lastIndexOf('#') + 1) : info
  return PAGE_BREAKING.has(where)
}

/** An error from Hangar's API carries a status; it is a refusal to explain, not a fault. */
export const isApiError = (
  error: unknown,
): error is { status: number; message: string; hint?: string } =>
  typeof error === 'object' &&
  error !== null &&
  typeof (error as { status?: unknown }).status === 'number'

type Reporter = (summary: string, detail?: string) => void
let reporter: Reporter | null = null
let last = { text: '', at: 0 }

/** The app sets who shows faults (its toasts) once it is mounted. */
export function setFaultReporter(next: Reporter | null) {
  reporter = next
}

/**
 * Says what went wrong when nothing else did: an error no page caught. The same message twice in a
 * row within a few seconds is said once.
 */
export function reportFault(error: unknown, fallback: string, now = Date.now()) {
  const summary = isApiError(error) && error.message ? error.message : fallback
  const detail = isApiError(error) ? error.hint : undefined
  if (summary === last.text && now - last.at < 4000) return false
  last = { text: summary, at: now }
  reporter?.(summary, detail)
  return true
}

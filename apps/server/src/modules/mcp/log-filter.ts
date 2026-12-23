// Which lines of an app's output Claude Code asked for (D104). Pure. Works on lines whose secrets
// are hidden already: searching the originals would let someone guess a value piece by piece.

/** Paths apps are commonly asked for by health checks, beside the app's own. */
const HEALTH_PATHS = ['/health', '/healthz', '/api/health', '/livez', '/readyz']

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Whether a line is an access log's record of a health check that passed. One that failed is
 * worth reading, so it does not count: the first three-digit number after the path is the status.
 */
export function healthCheckMatcher(ownPath?: string | null): (line: string) => boolean {
  // An app checked at / would have every visit to its home page left out.
  const own = ownPath && ownPath !== '/' ? [ownPath] : []
  const paths = [...new Set([...own, ...HEALTH_PATHS])].map(escape).join('|')
  const record = new RegExp(`\\b(?:GET|HEAD)\\b.*?(?:${paths})(?![\\w/.-])(.*)$`)
  return (line) => {
    const rest = record.exec(line)?.[1]
    const status = rest && /(?<![\d.:])\d{3}(?![\d.:])/.exec(rest)?.[0]
    return Boolean(status && /^[23]/.test(status))
  }
}

export interface LogFilter {
  search?: string
  isHealthCheck?: (line: string) => boolean
}

export function filterLog(lines: string[], { search, isHealthCheck }: LogFilter) {
  const wanted = search?.toLowerCase()
  let healthChecks = 0
  const kept = lines.filter((line) => {
    if (isHealthCheck?.(line)) {
      healthChecks++
      return false
    }
    return !wanted || line.toLowerCase().includes(wanted)
  })
  return { kept, healthChecks }
}

const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000 }

/** `30m`, `2h`, `1d` ago, or a date and time. Null when it is neither. */
export function sinceDate(text: string, now = Date.now()): Date | null {
  const ago = /^(\d{1,4})([mhd])$/.exec(text)
  if (ago) return new Date(now - Number(ago[1]) * UNITS[ago[2] as keyof typeof UNITS])
  if (!/^\d{4}-\d\d-\d\d/.test(text)) return null
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

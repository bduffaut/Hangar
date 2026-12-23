import { describe, expect, it } from 'vitest'
import { filterLog, healthCheckMatcher, sinceDate } from './log-filter.ts'

describe('healthCheckMatcher', () => {
  const is = healthCheckMatcher('/up')

  it('knows a passed check in the logs of common servers', () => {
    for (const line of [
      '127.0.0.1 - - [22/Dec/2026:10:00:00 +0000] "GET /health HTTP/1.1" 200 2 "-" "curl/8"',
      'INFO:     172.18.0.1:51000 - "GET /healthz HTTP/1.1" 200 OK',
      '2026-12-22 GET /up 204 1.2ms',
      '"HEAD /api/health?full=1 HTTP/1.1" 304 0',
    ]) {
      expect(is(line), line).toBe(true)
    }
  })

  it('keeps a failed check, other pages, and words about health', () => {
    for (const line of [
      '"GET /health HTTP/1.1" 503 12',
      '"GET /healthy-recipes HTTP/1.1" 200 12',
      '"GET /upload HTTP/1.1" 200 12',
      '"POST /health HTTP/1.1" 200 12',
      'health check failed after 200 ms',
      'GET /health',
    ]) {
      expect(is(line), line).toBe(false)
    }
  })

  it('does not take the home page for a check when that is what is checked', () => {
    expect(healthCheckMatcher('/')('"GET / HTTP/1.1" 200 12')).toBe(false)
  })
})

it('filterLog searches in any case and counts what it left out', () => {
  const lines = ['GET /health 200', 'Error: boom', 'an error', 'fine']
  const found = filterLog(lines, { search: 'ERROR', isHealthCheck: healthCheckMatcher() })
  expect(found).toEqual({ kept: ['Error: boom', 'an error'], healthChecks: 1 })
  expect(filterLog(lines, {}).kept).toEqual(lines)
})

it('sinceDate reads how long ago, or a date', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  expect(sinceDate('30m', now)?.toISOString()).toBe('2026-12-22T11:30:00.000Z')
  expect(sinceDate('2d', now)?.toISOString()).toBe('2026-12-20T12:00:00.000Z')
  expect(sinceDate('2026-12-22T03:00:00Z')?.toISOString()).toBe('2026-12-22T03:00:00.000Z')
  for (const bad of ['yesterday', '5', '2026-99-99', '-1h']) expect(sinceDate(bad)).toBeNull()
})

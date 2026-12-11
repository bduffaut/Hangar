// Server-sent event streams (text/event-stream). All require a session, and all are about one
// server (like endpoints with `scope: 'server'`).
export const streams = {
  events: '/api/events',
  deploymentLogs: '/api/deployments/:id/logs/stream',
  runtimeLogs: '/api/projects/:id/runtime-logs/stream',
  metrics: '/api/metrics/stream',
} as const

export type StreamName = keyof typeof streams

/** Unauthenticated, HMAC-verified. Reachable from the public entrypoint. */
export const GITHUB_WEBHOOK_PATH = '/api/webhooks/github/:id'

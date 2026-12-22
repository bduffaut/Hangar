// The record of who changed what (D101): one line for each change the dashboard asks for, named
// after its endpoint. Only names from the address are kept, never what was sent.
import { contract, type Endpoint } from '@hangar/shared'
import type { FastifyRequest } from 'fastify'
import { z } from 'zod'
import { recordChange } from '../core/security/events.ts'
import { getProject } from '../modules/projects/repo.ts'
import { clientAddress, type Http } from './server.ts'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Changes nobody would look for later: where widgets sit, what was read, checks and previews. */
const NOT_WORTH_IT = new Set([
  'saveDashboardLayout',
  'readAlerts',
  'logout',
  'radarExplain',
  'radarSweep',
  'checkConnections',
  'checkAddress',
])

/** Reading a secret changes nothing, but is worth knowing about. */
const READS_WORTH_IT = new Set(['revealEnv'])

const nameOf = new Map(
  Object.entries(contract as Record<string, Endpoint>).map(([name, e]) => [
    `${e.method} ${e.path}`,
    name,
  ]),
)

/** The endpoint's name when a request is one to record, or null. */
function recorded(request: FastifyRequest): string | null {
  const name = nameOf.get(`${request.method} ${request.routeOptions.url}`)
  if (!name) return null
  return (SAFE_METHODS.has(request.method) ? READS_WORTH_IT.has(name) : !NOT_WORTH_IT.has(name))
    ? name
    : null
}

export function recordChanges({ app, ctx }: Http) {
  // The app's name, looked up before the change: afterwards a deleted app has none.
  const apps = new WeakMap<FastifyRequest, string>()
  app.addHook('preHandler', async (request) => {
    if (!recorded(request) || !request.routeOptions.url?.startsWith('/api/projects/:id')) return
    const id = z.uuid().safeParse((request.params as { id?: string }).id)
    const project = id.success ? await getProject(ctx.db, id.data).catch(() => null) : null
    if (project) apps.set(request, project.name)
  })
  app.addHook('onResponse', async (request, reply) => {
    if (!request.auth) return
    const name = recorded(request)
    if (!name) return
    const refused = reply.statusCode === 403
    if (reply.statusCode >= 300 && !refused) return
    const params = (request.params ?? {}) as Record<string, string>
    await recordChange(ctx.db, {
      refused,
      ip: clientAddress(request),
      username: request.auth.user.username,
      what: name,
      target: [apps.get(request), params.name ?? params.key].filter(Boolean).join(', ') || null,
    })
  })
}

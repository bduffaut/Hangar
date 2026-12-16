import { createInterface } from 'node:readline'
import { contract, schemas, streams } from '@hangar/shared'
import { authenticate, eventStream, type Http, OK, parseInput, route } from '../../http/server.ts'
import { queueBranchHead, queueDeployment } from '../deployments/service.ts'
import { deploymentView } from '../deployments/views.ts'
import { refreshAddresses } from '../addresses/service.ts'
import {
  createImageApp,
  createProject,
  deleteProject,
  checkPart,
  followRuntimeLogs,
  installCatalogApp,
  needsRestartForAddresses,
  ownedProject,
  usableProject,
  projectView,
  projectViewsOf,
  restartProject,
  setDesiredState,
  updateProjectSettings,
  webhookInfo,
} from './service.ts'
import { stackStatus } from '../../worker/stack.ts'
import { projectIcon } from './icon.ts'
import { appVersion, catalogVersions } from './versions.ts'
import { findTemplate } from '../catalog/templates.ts'
import { localCatalog } from '../catalog/local.ts'
import { UserError } from '../../errors.ts'
import { shareProject } from '../teams/service.ts'
import { getProject } from './repo.ts'

export function projectRoutes(http: Http) {
  const { ctx } = http

  route(http, contract.listProjects, ({ auth }) => projectViewsOf(ctx, auth.user.id))

  route(http, contract.createProject, async ({ auth, body }) => {
    const { deploy, ...input } = body
    const { project, headSha } = await createProject(ctx, auth.user, input)
    if (deploy !== false) {
      await queueDeployment(ctx, project, { commitSha: headSha, trigger: 'manual' })
    }
    return projectView(ctx, await usableProject(ctx, auth.user.id, project.id))
  })

  route(http, contract.createImageApp, async ({ auth, body }) => {
    const { deploy, ...input } = body
    const project = await createImageApp(ctx, auth.user, input)
    if (deploy !== false) await queueBranchHead(ctx, project, 'manual')
    return projectView(ctx, await usableProject(ctx, auth.user.id, project.id))
  })

  route(http, contract.installCatalogApp, async ({ auth, params, body }) => {
    const { deploy, ...input } = body
    const project = await installCatalogApp(ctx, auth.user, params.id, input)
    if (deploy !== false) await queueBranchHead(ctx, project, 'manual')
    return projectView(ctx, await usableProject(ctx, auth.user.id, project.id))
  })

  // This server's own manifests (D79). Why a file was left out is for admins only.
  route(http, contract.localCatalog, async ({ auth }) => {
    const { apps, problems } = localCatalog(ctx)
    return { apps, problems: auth?.user.role === 'admin' ? problems : [] }
  })

  // Reads the template image's registry when nothing recent is cached (D60).
  route(http, contract.catalogVersions, async ({ params }) => {
    const template = findTemplate(ctx, params.id)
    if (!template) throw new UserError(404, 'not_found', 'That app is not in the catalog.')
    return catalogVersions(ctx, template)
  })

  route(http, contract.getProject, async ({ auth, params }) =>
    projectView(ctx, await usableProject(ctx, auth.user.id, params.id)),
  )

  route(http, contract.updateProject, async ({ auth, params, body }) => {
    const project = await usableProject(ctx, auth.user.id, params.id)
    const updated = await updateProjectSettings(ctx, auth.user.role, project, body)
    // An app told its addresses at start (D48) needs a fresh container to hear about new ones.
    if (needsRestartForAddresses(ctx, project, updated))
      await queueBranchHead(ctx, updated, 'manual')
    return projectView(ctx, updated)
  })

  route(http, contract.deleteProject, async ({ auth, params, query }) => {
    await deleteProject(ctx, await ownedProject(ctx, auth.user.id, params.id), query.data)
    return OK
  })

  route(http, contract.setProjectTeam, async ({ auth, params, body }) => {
    // An admin may stop sharing anyone's app, so look it up before the access check.
    const found = await getProject(ctx.db, params.id)
    const project =
      found?.teamId && auth.user.role === 'admin' && body.teamId === null
        ? found
        : await usableProject(ctx, auth.user.id, params.id)
    await shareProject(ctx, auth.user, project, body.teamId)
    return projectView(ctx, await usableProject(ctx, project.ownerId, project.id))
  })

  route(http, contract.startProject, async ({ auth, params }) => {
    await setDesiredState(ctx, await usableProject(ctx, auth.user.id, params.id), 'running')
    return projectView(ctx, await usableProject(ctx, auth.user.id, params.id))
  })

  route(http, contract.stopProject, async ({ auth, params }) => {
    await setDesiredState(ctx, await usableProject(ctx, auth.user.id, params.id), 'stopped')
    return projectView(ctx, await usableProject(ctx, auth.user.id, params.id))
  })

  route(http, contract.restartProject, async ({ auth, params }) => {
    const project = await usableProject(ctx, auth.user.id, params.id)
    await restartProject(ctx, project)
    return projectView(ctx, project)
  })

  // Waits for the real result. The check goes over the internet, so a few a minute is plenty.
  route(
    http,
    contract.checkProjectAddresses,
    async ({ auth, params }) => {
      const project = await usableProject(ctx, auth.user.id, params.id)
      await refreshAddresses(ctx, project.id)
      return projectView(ctx, project)
    },
    { rateLimit: 10 },
  )

  route(http, contract.deployProject, async ({ auth, params }) => {
    const project = await usableProject(ctx, auth.user.id, params.id)
    const deployment = await queueBranchHead(ctx, project, 'manual')
    return deploymentView(deployment, project.currentDeploymentId)
  })

  route(http, contract.projectServices, async ({ auth, params }) =>
    stackStatus(ctx, await usableProject(ctx, auth.user.id, params.id)),
  )

  // Reads the image's registry when nothing recent is cached, so it can take a few seconds.
  route(http, contract.projectVersion, async ({ auth, params }) =>
    appVersion(ctx, await usableProject(ctx, auth.user.id, params.id)),
  )

  route(http, contract.projectWebhook, async ({ auth, params }) =>
    webhookInfo(ctx, await usableProject(ctx, auth.user.id, params.id)),
  )

  // The app's own icon, for the launcher (D45). Not in the contract: it answers with an image. An
  // SVG could carry script, so the response may run nothing, even when opened directly.
  http.app.get('/api/projects/:id/icon', async (request, reply) => {
    const session = await authenticate(ctx, request, reply)
    const { id } = parseInput(schemas.idParams, request.params)
    const project = await usableProject(ctx, session.user.id, id)
    const icon = await projectIcon(ctx, project.id)
    if (!icon) {
      return reply
        .code(404)
        .send({ error: { code: 'not_found', message: 'This app has no icon.' } })
    }
    return reply
      .header('content-type', icon.type)
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', 'private, max-age=3600')
      .send(icon.body)
  })

  // Radio: the live output of the project's running container, or of one part of a stack (D44).
  eventStream(
    http,
    streams.runtimeLogs,
    schemas.idParams,
    async (params, request) => {
      const project = await usableProject(ctx, request.auth!.user.id, params.id)
      const { part } = parseInput(schemas.runtimeLogsQuery, request.query)
      return { project, part: part ? checkPart(ctx, project, part) : undefined }
    },
    async (stream, { project, part }) => {
      const output = await followRuntimeLogs(ctx, project, stream.signal, part)
      if (!output) {
        stream.send('end', { reason: 'not_running' })
        return stream.close()
      }
      stream.onClose(() => output.destroy())
      const lines = createInterface({ input: output, crlfDelay: Infinity })
      lines.on('line', (line) => stream.send('log', { line }))
      lines.on('close', () => {
        stream.send('end', { reason: 'container_stopped' })
        stream.close()
      })
    },
    ({ project }, userId) => usableProject(ctx, userId, project.id),
  )
}

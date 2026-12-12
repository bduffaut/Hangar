import { contract } from '@hangar/shared'
import { type Http, OK, route } from '../../http/server.ts'
import { queueBranchHead } from '../deployments/service.ts'
import { usableProject } from '../projects/service.ts'
import { addAddon, removeAddon } from './service.ts'

export function addonRoutes(http: Http) {
  const { ctx } = http

  // A live app is deployed again at once, so it picks up its new connection details.
  route(http, contract.addAddon, async ({ auth, params, body }) => {
    const project = await usableProject(ctx, auth.user.id, params.id)
    const { project: updated, kept } = await addAddon(ctx, project, body.kind)
    const deploying = Boolean(updated.currentDeploymentId) && updated.desiredState === 'running'
    if (deploying) await queueBranchHead(ctx, updated, 'manual')
    return { kept, deploying }
  })

  route(http, contract.removeAddon, async ({ auth, params, query }) => {
    const project = await usableProject(ctx, auth.user.id, params.id)
    await removeAddon(ctx, project, params.kind, query.data)
    return OK
  })
}

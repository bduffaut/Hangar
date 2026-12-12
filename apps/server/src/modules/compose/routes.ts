import { contract } from '@hangar/shared'
import { type Http, route } from '../../http/server.ts'
import { queueBranchHead } from '../deployments/service.ts'
import { usableProject, projectView } from '../projects/service.ts'
import { importCompose, planComposeFor } from './service.ts'

export function composeRoutes(http: Http) {
  const { ctx } = http
  route(http, contract.planCompose, ({ body }) => planComposeFor(ctx, body))
  route(http, contract.importCompose, async ({ auth, body }) => {
    const project = await importCompose(ctx, auth.user, body)
    if (body.deploy !== false) await queueBranchHead(ctx, project, 'manual')
    return projectView(ctx, await usableProject(ctx, auth.user.id, project.id))
  })
}

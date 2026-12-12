import { contract } from '@hangar/shared'
import { type Http, route } from '../../http/server.ts'
import { usableProject, projectView } from '../projects/service.ts'
import { createStarter } from './service.ts'

export function starterRoutes(http: Http) {
  const { ctx } = http
  route(http, contract.createStarter, async ({ auth, body }) => {
    const project = await createStarter(ctx, auth.user, body)
    return projectView(ctx, await usableProject(ctx, auth.user.id, project.id))
  })
}

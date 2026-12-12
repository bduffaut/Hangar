import { contract } from '@hangar/shared'
import { type Http, OK, route } from '../../http/server.ts'
import { createTeam, deleteTeam, myTeams, teamViews, updateTeam } from './service.ts'

/** Teams are an admin's to make (D85); anyone can see the teams they are on. */
export function teamRoutes(http: Http) {
  const { ctx } = http
  route(http, contract.listTeams, () => teamViews(ctx))
  route(http, contract.createTeam, ({ body }) => createTeam(ctx, body))
  route(http, contract.updateTeam, ({ params, body }) => updateTeam(ctx, params.id, body))
  route(http, contract.deleteTeam, async ({ params }) => {
    await deleteTeam(ctx, params.id)
    return OK
  })
  route(http, contract.myTeams, ({ auth }) => myTeams(ctx, auth.user.id))
}

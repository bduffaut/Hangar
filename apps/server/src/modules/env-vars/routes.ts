import { contract } from '@hangar/shared'
import { notFound } from '../../errors.ts'
import { type Http, route } from '../../http/server.ts'
import { usableProject } from '../projects/service.ts'
import { followPasswordChange, UMAMI_PASSWORD_ENV } from '../visitors/service.ts'
import { getEnv, setEnv } from './service.ts'

export function envVarRoutes(http: Http) {
  const { ctx } = http

  // Keys only: values are masked in the UI and revealed one at a time.
  route(http, contract.listEnv, async ({ auth, params }) => {
    const project = await usableProject(ctx, auth.user.id, params.id)
    return { keys: Object.keys(await getEnv(ctx, project.id)) }
  })

  route(http, contract.revealEnv, async ({ auth, params }) => {
    const project = await usableProject(ctx, auth.user.id, params.id)
    const env = await getEnv(ctx, project.id)
    const value = Object.hasOwn(env, params.key) ? env[params.key] : undefined
    if (value === undefined) throw notFound('Variable')
    return { key: params.key, value }
  })

  route(http, contract.replaceEnv, async ({ auth, params, body }) => {
    const project = await usableProject(ctx, auth.user.id, params.id)
    const before = (await getEnv(ctx, project.id))[UMAMI_PASSWORD_ENV]
    await setEnv(ctx, project.id, body.vars)
    await followPasswordChange(ctx, project, before, body.vars[UMAMI_PASSWORD_ENV])
    return { keys: Object.keys(body.vars).sort() }
  })
}

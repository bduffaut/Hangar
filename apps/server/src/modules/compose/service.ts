import { type ComposeInput, type ComposePlan, isValidImageRef } from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import { getProjectByName } from '../projects/repo.ts'
import { insertImageApp, type ProjectOwner } from '../projects/service.ts'
import { type ComposeImport, planCompose } from './plan.ts'

/** Reads a compose file into a plan, with what only the server can know: names already taken. */
async function readCompose(ctx: Ctx, input: ComposeInput): Promise<ComposeImport> {
  const result = planCompose(input.yaml, { name: input.name, appService: input.appService })
  const { plan } = result
  for (const service of plan.services) {
    if (!isValidImageRef(service.image)) {
      plan.notes.push({
        service: service.name,
        severity: 'refused',
        message: `"${service.image}" is not an image name Hangar can pull.`,
      })
    }
  }
  if (plan.appService && (await getProjectByName(ctx.db, plan.name))) {
    plan.notes.push({
      service: null,
      severity: 'refused',
      message: `An app named "${plan.name}" already exists. Choose another name.`,
    })
  }
  plan.canImport = plan.canImport && !plan.notes.some((n) => n.severity === 'refused')
  return result
}

export async function planComposeFor(ctx: Ctx, input: ComposeInput): Promise<ComposePlan> {
  return (await readCompose(ctx, input)).plan
}

/** Creates the planned app and its stack. Refuses the whole file while anything is refused. */
export async function importCompose(ctx: Ctx, owner: ProjectOwner, input: ComposeInput) {
  if (owner.role !== 'admin') {
    throw new UserError(403, 'admin_only', 'Only an admin can import a compose file.')
  }
  const { plan, app, services, serviceSecrets } = await readCompose(ctx, input)
  if (!plan.canImport) {
    const refused = plan.notes.find((n) => n.severity === 'refused')
    throw new UserError(
      400,
      'compose_refused',
      refused
        ? `${refused.service ? `${refused.service}: ` : ''}${refused.message}`
        : 'This compose file cannot be imported.',
      'Change the file and check it again.',
    )
  }
  return insertImageApp(ctx, owner, {
    name: plan.name,
    image: app.image,
    port: app.port,
    memoryLimitMb: app.memoryLimitMb ?? undefined,
    hostnames: [],
    env: { ...app.env, ...serviceSecrets },
    volumes: app.volumes,
    ports: app.ports,
    services,
  })
}

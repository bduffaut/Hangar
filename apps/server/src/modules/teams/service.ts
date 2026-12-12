import type { MyTeamView, TeamInput, TeamView } from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { badRequest, conflict, notFound } from '../../errors.ts'
import { getUser } from '../users/repo.ts'
import type { Project } from '../projects/repo.ts'
import * as repo from './repo.ts'

export async function teamViews(ctx: Ctx): Promise<TeamView[]> {
  const [teams, members, counts] = await Promise.all([
    repo.listTeams(ctx.db),
    repo.teamMemberships(ctx.db),
    repo.sharedAppCounts(ctx.db),
  ])
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    members: members.get(t.id) ?? [],
    appCount: counts.get(t.id) ?? 0,
    createdAt: t.createdAt.toISOString(),
  }))
}

async function viewOf(ctx: Ctx, id: string): Promise<TeamView> {
  const view = (await teamViews(ctx)).find((t) => t.id === id)
  if (!view) throw notFound('Team')
  return view
}

async function checkInput(ctx: Ctx, input: TeamInput, id?: string) {
  const same = await repo.findTeamByName(ctx.db, input.name)
  if (same && same.id !== id) {
    throw conflict('team_name_taken', `There is already a team called ${input.name}.`)
  }
  for (const userId of new Set(input.memberIds)) {
    if (!(await getUser(ctx.db, userId))) throw badRequest('unknown_user', 'That account is gone.')
  }
}

export async function createTeam(ctx: Ctx, input: TeamInput): Promise<TeamView> {
  await checkInput(ctx, input)
  const team = await repo.saveTeam(ctx.db, {
    name: input.name,
    memberIds: [...new Set(input.memberIds)],
  })
  return viewOf(ctx, team.id)
}

export async function updateTeam(ctx: Ctx, id: string, input: TeamInput): Promise<TeamView> {
  if (!(await repo.getTeam(ctx.db, id))) throw notFound('Team')
  await checkInput(ctx, input, id)
  await repo.saveTeam(ctx.db, { id, name: input.name, memberIds: [...new Set(input.memberIds)] })
  return viewOf(ctx, id)
}

export async function deleteTeam(ctx: Ctx, id: string): Promise<void> {
  if (!(await repo.deleteTeam(ctx.db, id))) throw notFound('Team')
}

export async function myTeams(ctx: Ctx, userId: string): Promise<MyTeamView[]> {
  return (await repo.teamsOf(ctx.db, userId)).map((t) => ({ id: t.id, name: t.name }))
}

/** Whether someone can use an app: they own it, or it is shared with a team they are on. */
export async function canUse(ctx: Ctx, userId: string, project: Project): Promise<boolean> {
  if (project.ownerId === userId) return true
  return project.teamId !== null && (await repo.isMember(ctx.db, project.teamId, userId))
}

/**
 * Shares an app with one of its owner's teams, or stops sharing it. Only the owner chooses (an
 * admin may also stop sharing someone's app), and only a team the owner is on (D85).
 */
export async function shareProject(
  ctx: Ctx,
  actor: { id: string; role: string },
  project: Project,
  teamId: string | null,
): Promise<void> {
  const owner = project.ownerId === actor.id
  if (!owner && !(actor.role === 'admin' && teamId === null)) {
    throw badRequest('not_owner', 'Only the owner of an app can choose who it is shared with.')
  }
  if (teamId !== null) {
    if (!(await repo.getTeam(ctx.db, teamId))) throw notFound('Team')
    if (!(await repo.isMember(ctx.db, teamId, project.ownerId))) {
      throw badRequest('not_on_team', 'You can only share an app with a team you are on.')
    }
  }
  await repo.setProjectTeam(ctx.db, project.id, teamId)
}

/** The team named in hangar.yml (D85), or null. The owner has to be on it. */
export async function teamForConfig(ctx: Ctx, ownerId: string, name: string | undefined) {
  if (!name) return null
  const team = await repo.findTeamByName(ctx.db, name)
  if (!team) return { problem: `there is no team called ${name}.` }
  if (!(await repo.isMember(ctx.db, team.id, ownerId))) {
    return { problem: `its owner is not on the team ${name}.` }
  }
  return { id: team.id }
}

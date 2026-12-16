import { and, asc, count, eq, inArray, isNotNull, or } from 'drizzle-orm'
import type { Db } from '../../db/client.ts'
import { projects, teamMembers, teams, users } from '../../db/schema.ts'
import type { Project } from '../projects/repo.ts'

export type Team = typeof teams.$inferSelect

export async function listTeams(db: Db): Promise<Team[]> {
  return db.select().from(teams).orderBy(asc(teams.name))
}

export async function getTeam(db: Db, id: string): Promise<Team | null> {
  const [row] = await db.select().from(teams).where(eq(teams.id, id))
  return row ?? null
}

export async function findTeamByName(db: Db, name: string): Promise<Team | null> {
  const [row] = await db.select().from(teams).where(eq(teams.name, name))
  return row ?? null
}

/** Every team's members, by team id, in name order. */
export async function teamMemberships(db: Db) {
  const rows = await db
    .select({ teamId: teamMembers.teamId, id: users.id, username: users.username })
    .from(teamMembers)
    .innerJoin(users, eq(users.id, teamMembers.userId))
    .orderBy(asc(users.username))
  const byTeam = new Map<string, { id: string; username: string }[]>()
  for (const { teamId, ...member } of rows) {
    byTeam.set(teamId, [...(byTeam.get(teamId) ?? []), member])
  }
  return byTeam
}

export async function sharedAppCounts(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ teamId: projects.teamId, n: count() })
    .from(projects)
    .where(isNotNull(projects.teamId))
    .groupBy(projects.teamId)
  return new Map(rows.map((r) => [r.teamId!, r.n]))
}

/** The teams someone is on. */
export async function teamsOf(db: Db, userId: string): Promise<Team[]> {
  return db
    .select({ id: teams.id, name: teams.name, createdAt: teams.createdAt })
    .from(teams)
    .innerJoin(teamMembers, eq(teamMembers.teamId, teams.id))
    .where(eq(teamMembers.userId, userId))
    .orderBy(asc(teams.name))
}

export async function isMember(db: Db, teamId: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
  return Boolean(row)
}

/**
 * Makes or renames a team and sets its members in one go. Anyone taken off it loses the apps
 * of theirs that were shared with it: they are unshared, so nobody keeps using an app through a
 * team they have left (D85).
 */
export async function saveTeam(
  db: Db,
  team: { id?: string; name: string; memberIds: string[] },
): Promise<Team> {
  return db.transaction(async (tx) => {
    const [saved] = team.id
      ? await tx.update(teams).set({ name: team.name }).where(eq(teams.id, team.id)).returning()
      : await tx.insert(teams).values({ name: team.name }).returning()
    const id = saved!.id
    const before = await tx
      .select({ userId: teamMembers.userId })
      .from(teamMembers)
      .where(eq(teamMembers.teamId, id))
    const keep = new Set(team.memberIds)
    const gone = before.map((m) => m.userId).filter((u) => !keep.has(u))
    if (gone.length > 0) {
      await tx
        .delete(teamMembers)
        .where(and(eq(teamMembers.teamId, id), inArray(teamMembers.userId, gone)))
      await tx
        .update(projects)
        .set({ teamId: null })
        .where(and(eq(projects.teamId, id), inArray(projects.ownerId, gone)))
    }
    if (team.memberIds.length > 0) {
      await tx
        .insert(teamMembers)
        .values(team.memberIds.map((userId) => ({ teamId: id, userId })))
        .onConflictDoNothing()
    }
    return saved!
  })
}

/** Deleting a team unshares its apps; the database does that through `on delete set null`. */
export async function deleteTeam(db: Db, id: string): Promise<boolean> {
  const rows = await db.delete(teams).where(eq(teams.id, id)).returning({ id: teams.id })
  return rows.length > 0
}

export async function setProjectTeam(db: Db, projectId: string, teamId: string | null) {
  // Its previews carry copies of its env vars, so they are shared and unshared with it.
  await db
    .update(projects)
    .set({ teamId })
    .where(or(eq(projects.id, projectId), eq(projects.previewOf, projectId)))
}

/** The apps someone can use: their own and those shared with a team they are on (D85). */
export async function listUsableProjects(db: Db, userId: string): Promise<Project[]> {
  const mine = db
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(eq(teamMembers.userId, userId))
  return db
    .select()
    .from(projects)
    .where(or(eq(projects.ownerId, userId), inArray(projects.teamId, mine)))
    .orderBy(projects.name)
}

/** Usernames and team names for project cards, by id. */
export async function namesFor(db: Db, userIds: string[], teamIds: string[]) {
  const [people, groups] = await Promise.all([
    userIds.length
      ? db
          .select({ id: users.id, name: users.username })
          .from(users)
          .where(inArray(users.id, userIds))
      : [],
    teamIds.length
      ? db.select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, teamIds))
      : [],
  ])
  return {
    users: new Map(people.map((p) => [p.id, p.name])),
    teams: new Map(groups.map((t) => [t.id, t.name])),
  }
}

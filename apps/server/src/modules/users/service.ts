import { createHash, randomBytes } from 'node:crypto'
import { LINK_TTL_MS, type Quota, type UserRole } from '@hangar/shared'
import { eq } from 'drizzle-orm'
import type { Ctx } from '../../context.ts'
import { users } from '../../db/schema.ts'
import { notFound, UserError } from '../../errors.ts'
import { ownerBuilderName, ownerNetworkName } from '../../platform/names.ts'
import { deleteSessions, replacePassword } from '../auth/repo.ts'
import { createSession, hashPassword, sessionUser } from '../auth/service.ts'
import { listProjectsOf } from '../projects/repo.ts'
import { deleteProject } from '../projects/service.ts'
import {
  deleteInvite,
  deleteResetLinksOf,
  deleteUser as deleteUserRow,
  findLink,
  getUser,
  insertLink,
  listOpenInvites,
  listUsersWithCounts,
  setRole,
  takeLink,
} from './repo.ts'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/** The token goes to the admin once; the database keeps only its hash. */
function newLink() {
  const token = randomBytes(24).toString('base64url')
  return { token, tokenHash: sha256(token), expiresAt: new Date(Date.now() + LINK_TTL_MS) }
}

const LAST_ADMIN = 'Hangar needs at least one admin. Make someone else an admin first.'

export async function userViews(ctx: Ctx) {
  const rows = await listUsersWithCounts(ctx.db)
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))
}

export async function changeRole(ctx: Ctx, id: string, role: UserRole) {
  if (!(await getUser(ctx.db, id))) throw notFound('Account')
  if (!(await setRole(ctx.db, id, role))) {
    throw new UserError(409, 'last_admin', LAST_ADMIN)
  }
  return (await userViews(ctx)).find((user) => user.id === id)!
}

/** Signs the account out, then removes its projects (with containers and images) and the account. */
export async function removeUser(ctx: Ctx, adminId: string, id: string): Promise<void> {
  if (id === adminId) {
    throw new UserError(409, 'cannot_delete_self', 'You cannot delete your own account.')
  }
  if (!(await getUser(ctx.db, id))) throw notFound('Account')
  await eraseUser(ctx, id)
}

/** Someone deleting their own account, after typing its username again. */
export async function removeOwnAccount(ctx: Ctx, id: string, confirm: string): Promise<void> {
  const user = await getUser(ctx.db, id)
  if (!user) throw notFound('Account')
  if (confirm !== user.username) {
    throw new UserError(
      400,
      'confirm_mismatch',
      'Type your username exactly to delete the account.',
    )
  }
  // Stepping down first, under the same lock as role changes, so two admins deleting themselves
  // at once cannot both pass the check and leave nobody in charge.
  if (user.role === 'admin' && !(await setRole(ctx.db, id, 'member'))) {
    throw new UserError(409, 'last_admin', LAST_ADMIN)
  }
  await eraseUser(ctx, id)
}

async function eraseUser(ctx: Ctx, id: string) {
  await deleteSessions(ctx.db, id)
  for (const project of await listProjectsOf(ctx.db, id)) await deleteProject(ctx, project)
  // Sessions, links, and address checks go with the account (foreign keys cascade).
  await deleteUserRow(ctx.db, id)
  await ctx.builder.removeBuilder(ownerBuilderName(id))
  await ctx.docker.removeAppNetwork(ownerNetworkName(id))
}

export async function createInvite(
  ctx: Ctx,
  adminId: string,
  input: { role: UserRole; label?: string; quota?: Quota },
) {
  const { token, tokenHash, expiresAt } = newLink()
  await insertLink(ctx.db, {
    kind: 'invite',
    tokenHash,
    role: input.role,
    label: input.label || null,
    // Admins have no quota (D64), so only a member's link carries one.
    quota: input.role === 'member' ? (input.quota ?? null) : null,
    createdBy: adminId,
    expiresAt,
  })
  return { token, expiresAt: expiresAt.toISOString() }
}

/** One member invite per name, for a class (D64). Each link works once, like any invite. */
export async function createClassInvites(
  ctx: Ctx,
  adminId: string,
  input: { names: string[]; quota?: Quota },
) {
  const names = [...new Set(input.names)]
  const links = []
  for (const name of names) {
    const link = await createInvite(ctx, adminId, {
      role: 'member',
      label: name,
      ...(input.quota ? { quota: input.quota } : {}),
    })
    links.push({ name, ...link })
  }
  return links
}

/** Sets an account's own quota, or null to use the default for members (D64). */
export async function setUserQuota(ctx: Ctx, id: string, quota: Quota | null) {
  if (!(await getUser(ctx.db, id))) throw notFound('Account')
  await ctx.db.update(users).set({ quota }).where(eq(users.id, id))
  return (await userViews(ctx)).find((user) => user.id === id)!
}

export async function createResetLink(ctx: Ctx, adminId: string, userId: string) {
  if (!(await getUser(ctx.db, userId))) throw notFound('Account')
  const { token, tokenHash, expiresAt } = newLink()
  await deleteResetLinksOf(ctx.db, userId)
  await insertLink(ctx.db, {
    kind: 'reset',
    tokenHash,
    userId,
    createdBy: adminId,
    expiresAt,
  })
  return { token, expiresAt: expiresAt.toISOString() }
}

export async function inviteViews(ctx: Ctx) {
  const rows = await listOpenInvites(ctx.db)
  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    label: row.label,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  }))
}

export async function revokeInvite(ctx: Ctx, id: string): Promise<void> {
  if (!(await deleteInvite(ctx.db, id))) throw notFound('Invite')
}

export async function linkInfo(ctx: Ctx, token: string) {
  const found = await findLink(ctx.db, sha256(token))
  return {
    valid: found !== null,
    kind: found?.link.kind ?? null,
    username: found?.link.kind === 'reset' ? found.username : null,
  }
}

const BAD_LINK = () =>
  new UserError(
    400,
    'invalid_link',
    'This link has expired or was already used.',
    'Ask your admin for a new one.',
  )

/**
 * Creates the invited account, or sets a new password. The link is used up in the same transaction,
 * so it works once, and a taken username leaves it usable. Resetting signs out every session.
 */
export async function redeemLink(
  ctx: Ctx,
  input: { token: string; username?: string; password: string },
) {
  const passwordHash = await hashPassword(input.password)
  const tokenHash = sha256(input.token)
  let user
  try {
    user = await ctx.db.transaction(async (tx) => {
      const link = await takeLink(tx as unknown as Ctx['db'], tokenHash)
      if (!link) throw BAD_LINK()
      // A link is only as good as its maker. Demotion deletes their links, and this closes the
      // moment in between.
      const maker = await getUser(tx as unknown as Ctx['db'], link.createdBy)
      if (maker?.role !== 'admin') throw BAD_LINK()
      if (link.kind === 'reset') {
        await replacePassword(tx as unknown as Ctx['db'], link.userId!, passwordHash)
        return getUser(tx as unknown as Ctx['db'], link.userId!)
      }
      if (!input.username) {
        throw new UserError(400, 'invalid_input', 'Choose a username.')
      }
      const [created] = await tx
        .insert(users)
        .values({ username: input.username, passwordHash, role: link.role, quota: link.quota })
        .returning()
      return created ?? null
    })
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      throw new UserError(409, 'username_taken', 'That username is taken. Pick another one.')
    }
    throw error
  }
  if (!user) throw BAD_LINK()
  return {
    user: sessionUser(user),
    ...(await createSession(ctx, user.id)),
  }
}

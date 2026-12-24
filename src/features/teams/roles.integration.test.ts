import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '@/db'
import { activityEvent, invitation, mcpToken, team, teamMember, user } from '@/db/schema'
import { revokeMcpTokenRecord } from '@/mcp/token-store'
import { createInvitationRecord } from './invitations'
import {
  leaveTeamRecord,
  listTeamMembers,
  removeTeamMemberRecord,
  transferOwnershipRecord,
  updateMemberDeskRecord,
  updateMemberRoleRecord,
} from './service'

/**
 * The owner/admin/member model against PostgreSQL: every rule in the decision
 * is enforced by the service, not only hidden in the UI.
 */
const teamId = crypto.randomUUID()
const ownerId = crypto.randomUUID()
const adminId = crypto.randomUUID()
const memberId = crypto.randomUUID()
const extraMemberId = crypto.randomUUID()

const ownerScope = { teamId, userId: ownerId, role: 'owner' as const }
const adminScope = { teamId, userId: adminId, role: 'admin' as const }
const memberScope = { teamId, userId: memberId, role: 'member' as const }
/** Extra users created inside one test, removed with the fixtures. */
const extraUserIds: string[] = []

function person(id: string) {
  return { id, name: 'Role Test ' + id.slice(0, 8), email: 'role-' + id + '@example.test' }
}

beforeAll(async () => {
  await db.insert(user).values([ownerId, adminId, memberId, extraMemberId].map(person))
  await db.insert(team).values({ id: teamId, name: 'Role test team', createdById: ownerId })
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'owner', isDefault: true },
    { teamId, userId: adminId, role: 'admin', isDefault: true },
    { teamId, userId: memberId, role: 'member', isDefault: true },
    { teamId, userId: extraMemberId, role: 'member', isDefault: true },
  ])
})

afterAll(async () => {
  for (const id of [ownerId, adminId, memberId, extraMemberId, ...extraUserIds]) {
    await db.delete(user).where(eq(user.id, id))
  }
})

describe('owner / admin / member rules', () => {
  it('(a) an ordinary member cannot remove people', async () => {
    await expect(
      removeTeamMemberRecord(memberScope, { userId: extraMemberId }),
    ).rejects.toThrow(/Only a company admin or the owner/i)
  })

  it('(a) an ordinary member cannot revoke company tokens', async () => {
    const tokenId = crypto.randomUUID()
    await db.insert(mcpToken).values({
      id: tokenId,
      teamId,
      userId: memberId,
      tokenHash: 'hash-' + tokenId,
      role: 'bsr',
    })
    await expect(revokeMcpTokenRecord(memberScope, tokenId)).rejects.toThrow(
      /Only a company admin or the owner/i,
    )
    const [row] = await db
      .select({ revokedAt: mcpToken.revokedAt })
      .from(mcpToken)
      .where(eq(mcpToken.id, tokenId))
    expect(row?.revokedAt).toBeNull()
  })

  it('(b) an admin cannot remove the owner or another admin', async () => {
    await expect(removeTeamMemberRecord(adminScope, { userId: ownerId })).rejects.toThrow(
      /owner cannot be removed/i,
    )

    const otherAdminId = crypto.randomUUID()
    extraUserIds.push(otherAdminId)
    await db.insert(user).values(person(otherAdminId))
    await db.insert(teamMember).values({ teamId, userId: otherAdminId, role: 'admin', isDefault: false })

    await expect(removeTeamMemberRecord(adminScope, { userId: otherAdminId })).rejects.toThrow(
      /Only the owner can remove an admin/i,
    )

    // The owner keeps that power.
    await expect(removeTeamMemberRecord(ownerScope, { userId: otherAdminId })).resolves.toEqual({
      removed: true,
    })
  })

  it('(c) only the owner promotes/demotes admins and transfers ownership', async () => {
    await expect(
      updateMemberRoleRecord(adminScope, { userId: memberId, role: 'admin' }),
    ).rejects.toThrow(/Only the company owner/i)
    await expect(transferOwnershipRecord(adminScope, { userId: memberId })).rejects.toThrow(
      /Only the company owner/i,
    )

    const promoted = await updateMemberRoleRecord(ownerScope, { userId: memberId, role: 'admin' })
    expect(promoted?.role).toBe('admin')

    const kinds = await db
      .select({ kind: activityEvent.kind })
      .from(activityEvent)
      .where(eq(activityEvent.teamId, teamId))
    expect(kinds.map((row) => row.kind)).toContain('membership.role_changed')

    await updateMemberRoleRecord(ownerScope, { userId: memberId, role: 'member' })
  })

  it('(e) an invitation grants member only', async () => {
    const email = 'invitee-' + teamId.slice(0, 8) + '@example.test'
    const sent = await createInvitationRecord(
      ownerScope,
      { email, productRole: 'bsr' },
      { mailer: { send: async () => 'logged' } },
    )
    const [row] = await db
      .select({ role: invitation.role })
      .from(invitation)
      .where(eq(invitation.id, sent.id))
    expect(row?.role).toBe('member')
  })

  it('(f) an admin changes a member desk; a member cannot', async () => {
    await expect(
      updateMemberDeskRecord(memberScope, { userId: extraMemberId, desk: 'tr' }),
    ).rejects.toThrow(/Only a company admin or the owner/i)
    await expect(
      updateMemberDeskRecord(adminScope, { userId: adminId, desk: 'tr' }),
    ).rejects.toThrow(/own desk/i)

    await expect(
      updateMemberDeskRecord(adminScope, { userId: memberId, desk: 'tr' }),
    ).resolves.toEqual({ userId: memberId, desk: 'tr' })
    const afterTr = await listTeamMembers(adminScope)
    expect(afterTr.find((m) => m.userId === memberId)?.productRole).toBe('tr')

    await expect(
      updateMemberDeskRecord(adminScope, { userId: memberId, desk: null }),
    ).resolves.toEqual({ userId: memberId, desk: null })
    const afterNull = await listTeamMembers(adminScope)
    expect(afterNull.find((m) => m.userId === memberId)?.productRole).toBeNull()
  })

  it('(d) the last owner cannot leave without transferring ownership first', async () => {
    await expect(leaveTeamRecord(ownerScope)).rejects.toThrow(/Transfer ownership/i)

    await transferOwnershipRecord(ownerScope, { userId: adminId })
    const [newOwner] = await db
      .select({ role: teamMember.role })
      .from(teamMember)
      .where(eq(teamMember.userId, adminId))
    expect(newOwner?.role).toBe('owner')
    const [oldOwner] = await db
      .select({ role: teamMember.role })
      .from(teamMember)
      .where(eq(teamMember.userId, ownerId))
    expect(oldOwner?.role).toBe('admin')

    // The former owner may leave now; the new owner is the last owner and may not.
    await expect(leaveTeamRecord(ownerScope)).resolves.toEqual({ left: true })
    await expect(
      leaveTeamRecord({ teamId, userId: adminId, role: 'owner' }),
    ).rejects.toThrow(/Transfer ownership/i)
  })
})

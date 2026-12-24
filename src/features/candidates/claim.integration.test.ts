import { eq, inArray } from 'drizzle-orm'
import { verifyPassword } from 'better-auth/crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { account, bench, candidate, team, teamMember, user } from '../../db/schema'
import { sha256Hex } from '../provenance'
import type { TeamScope } from '../teams/server'
import {
  createConsultantClaimLinkRecord,
  getClaimedConsultantProfileRecord,
  verifyConsultantClaimRecord,
} from './service'

const ownerId = crypto.randomUUID()
const assigneeId = crypto.randomUUID()
const strangerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const ownerScope: TeamScope = { teamId, userId: ownerId, role: 'owner' }
const adminScope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const assigneeScope: TeamScope = { teamId, userId: assigneeId, role: 'member' }
const strangerScope: TeamScope = { teamId, userId: strangerId, role: 'member' }

const extraUserIds: string[] = []

async function insertCandidate(input: {
  fullName: string
  email: string | null
  phone?: string | null
  linkedinUrl?: string | null
  assignedToId?: string | null
}): Promise<string> {
  const id = crypto.randomUUID()
  await db.insert(candidate).values({
    id,
    teamId,
    benchId,
    createdById: ownerId,
    assignedToId: input.assignedToId ?? assigneeId,
    fullName: input.fullName,
    title: 'Java Developer',
    email: input.email,
    phone: input.phone ?? null,
    linkedinUrl: input.linkedinUrl ?? null,
  })
  return id
}

async function candidateRow(id: string) {
  const [row] = await db.select().from(candidate).where(eq(candidate.id, id))
  return row
}

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Claim Owner', email: 'claim-owner-' + ownerId + '@example.test' },
    { id: assigneeId, name: 'Claim Assignee', email: 'claim-assignee-' + assigneeId + '@example.test' },
    { id: strangerId, name: 'Claim Stranger', email: 'claim-stranger-' + strangerId + '@example.test' },
  ])
  await db.insert(team).values({ id: teamId, name: 'Claim team', createdById: ownerId })
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'owner', isDefault: true },
    { teamId, userId: assigneeId, role: 'member', isDefault: false },
    { teamId, userId: strangerId, role: 'member', isDefault: false },
  ])
  await db.insert(bench).values({ id: benchId, teamId, createdById: ownerId, name: 'Claim bench', fields: [] })
})

afterAll(async () => {
  await db.delete(candidate).where(eq(candidate.teamId, teamId))
  await db.delete(teamMember).where(eq(teamMember.teamId, teamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(inArray(user.id, [ownerId, assigneeId, strangerId, ...extraUserIds]))
})

describe('consultant claim link against PostgreSQL', () => {
  let claimedCandidateId = ''
  let claimedUserId = ''

  it('mints for assignee and admin, rejects unrelated member, no-email, and unknown consultant', async () => {
    const candidateId = await insertCandidate({
      fullName: 'Link Person',
      email: 'link-person@example.test',
    })

    const link = await createConsultantClaimLinkRecord(assigneeScope, { candidateId })
    expect(link.email).toBe('link-person@example.test')
    expect(link.token.length).toBeGreaterThanOrEqual(20)
    expect(link.expiresAt.getTime()).toBeGreaterThan(Date.now() + 71 * 60 * 60 * 1000)

    const stored = await candidateRow(candidateId)
    expect(stored?.claimTokenHash).toBe(await sha256Hex(link.token))
    expect(stored?.claimTokenHash).not.toBe(link.token)
    expect(stored?.claimTokenExpiresAt).not.toBeNull()

    await expect(
      createConsultantClaimLinkRecord(strangerScope, { candidateId }),
    ).rejects.toThrow(/assigned recruiter/)

    const adminCandidateId = await insertCandidate({
      fullName: 'Admin Link Person',
      email: 'admin-link@example.test',
    })
    const adminLink = await createConsultantClaimLinkRecord(adminScope, { candidateId: adminCandidateId })
    expect(adminLink.token.length).toBeGreaterThanOrEqual(20)
    // Owner role resolves through the same manager branch.
    const ownerLink = await createConsultantClaimLinkRecord(ownerScope, { candidateId: adminCandidateId })
    expect(ownerLink.token).not.toBe(adminLink.token)

    const noEmailId = await insertCandidate({ fullName: 'No Email Person', email: null })
    await expect(
      createConsultantClaimLinkRecord(assigneeScope, { candidateId: noEmailId }),
    ).rejects.toThrow(/Add the consultant email before creating a claim link/)

    await expect(
      createConsultantClaimLinkRecord(adminScope, { candidateId: crypto.randomUUID() }),
    ).rejects.toThrow(/Consultant not found for this team/)
  })

  it('verify rejects short password and wrong email without consuming, then creates a teamless login', async () => {
    claimedCandidateId = await insertCandidate({
      fullName: 'Claim Me Person',
      email: 'claim-me@example.test',
      phone: '5125550147',
      linkedinUrl: 'https://www.linkedin.com/in/claim-me-person',
    })
    const { token } = await createConsultantClaimLinkRecord(assigneeScope, { candidateId: claimedCandidateId })

    await expect(
      verifyConsultantClaimRecord({ token, email: 'claim-me@example.test', password: 'short' }),
    ).rejects.toThrow(/at least 8 characters/)
    expect((await candidateRow(claimedCandidateId))?.claimTokenHash).toBe(await sha256Hex(token))

    await expect(
      verifyConsultantClaimRecord({ token, email: 'other@example.test', password: 'Password123!' }),
    ).rejects.toThrow('Invalid or expired claim link')
    expect((await candidateRow(claimedCandidateId))?.claimTokenHash).toBe(await sha256Hex(token))

    const result = await verifyConsultantClaimRecord({
      token,
      email: 'CLAIM-ME@example.test',
      password: 'Password123!',
    })
    expect(result.candidateId).toBe(claimedCandidateId)
    claimedUserId = result.userId
    extraUserIds.push(claimedUserId)

    const [claimedUser] = await db.select().from(user).where(eq(user.id, claimedUserId))
    expect(claimedUser?.email).toBe('claim-me@example.test')
    expect(claimedUser?.name).toBe('Claim Me Person')
    expect(claimedUser?.emailVerified).toBe(true)
    expect(claimedUser?.productRole).toBeNull()

    const [acct] = await db.select().from(account).where(eq(account.userId, claimedUserId))
    expect(acct?.providerId).toBe('credential')
    expect(acct?.accountId).toBe(claimedUserId)
    expect(acct?.password).not.toBe('password123')
    expect(await verifyPassword({ password: 'Password123!', hash: acct!.password! })).toBe(true)

    const claimed = await candidateRow(claimedCandidateId)
    expect(claimed?.claimedById).toBe(claimedUserId)
    expect(claimed?.claimTokenHash).toBeNull()
    expect(claimed?.claimTokenExpiresAt).toBeNull()

    const memberships = await db.select().from(teamMember).where(eq(teamMember.userId, claimedUserId))
    expect(memberships).toHaveLength(0)

    // The consumed token cannot be replayed.
    await expect(
      verifyConsultantClaimRecord({ token, email: 'claim-me@example.test', password: 'Password123!' }),
    ).rejects.toThrow('Invalid or expired claim link')
  })

  it('rejects token reuse after a successful claim and expired tokens', async () => {
    const claimed = await candidateRow(claimedCandidateId)
    expect(claimed?.claimedById).toBe(claimedUserId)
    // The consumed token no longer resolves to any row.
    const reuseTokenId = await insertCandidate({
      fullName: 'Reuse Person',
      email: 'reuse-person@example.test',
    })
    const { token } = await createConsultantClaimLinkRecord(assigneeScope, { candidateId: reuseTokenId })
    await db
      .update(candidate)
      .set({ claimTokenExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(candidate.id, reuseTokenId))
    await expect(
      verifyConsultantClaimRecord({ token, email: 'reuse-person@example.test', password: 'Password123!' }),
    ).rejects.toThrow('Invalid or expired claim link')
    expect((await candidateRow(reuseTokenId))?.claimedById).toBeNull()
  })

  it('rejects a claim when an account with the consultant email already exists', async () => {
    const takenUserId = crypto.randomUUID()
    extraUserIds.push(takenUserId)
    await db.insert(user).values({
      id: takenUserId,
      name: 'Already Registered',
      email: 'taken@example.test',
      emailVerified: true,
    })
    const candidateId = await insertCandidate({ fullName: 'Taken Person', email: 'taken@example.test' })
    const { token } = await createConsultantClaimLinkRecord(assigneeScope, { candidateId })

    await expect(
      verifyConsultantClaimRecord({ token, email: 'taken@example.test', password: 'Password123!' }),
    ).rejects.toThrow('An account with this email already exists')

    const stored = await candidateRow(candidateId)
    expect(stored?.claimedById).toBeNull()
    expect(stored?.claimTokenHash).toBe(await sha256Hex(token))
  })

  it('refuses a new link for an already claimed profile', async () => {
    await expect(
      createConsultantClaimLinkRecord(adminScope, { candidateId: claimedCandidateId }),
    ).rejects.toThrow(/already been claimed/)
  })

  it('getClaimedConsultantProfileRecord returns the claimant own subset and null otherwise', async () => {
    const profile = await getClaimedConsultantProfileRecord(claimedUserId)
    expect(profile).not.toBeNull()
    expect(profile?.id).toBe(claimedCandidateId)
    expect(profile?.fullName).toBe('Claim Me Person')
    expect(profile?.title).toBe('Java Developer')
    expect(profile?.email).toBe('claim-me@example.test')
    expect(profile?.phone).toBe('5125550147')
    expect(profile?.linkedinUrl).toBe('https://www.linkedin.com/in/claim-me-person')
    expect(Number.isNaN(Date.parse(profile!.updatedAt))).toBe(false)
    expect(profile).not.toHaveProperty('benchId')
    expect(profile).not.toHaveProperty('teamId')
    expect(profile).not.toHaveProperty('notes')
    expect(profile).not.toHaveProperty('customFields')
    expect(profile).not.toHaveProperty('claimedById')
    expect(profile).not.toHaveProperty('claimTokenHash')

    expect(await getClaimedConsultantProfileRecord(ownerId)).toBeNull()
    expect(await getClaimedConsultantProfileRecord(crypto.randomUUID())).toBeNull()
  })
})

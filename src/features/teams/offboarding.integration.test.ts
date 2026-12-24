import { and, eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import { db } from '@/db'
import { activityEvent, bench, candidate, team, teamMember, user } from '@/db/schema'
import { leaveTeamRecord, removeTeamMemberRecord } from './service'

/**
 * BSR offboarding against PostgreSQL: removing or leaving a member unassigns
 * every consultant they marketed in that team (handover = unassigned pool),
 * in the same transaction as the membership delete.
 */
const createdUserIds: string[] = []

async function makeUser(name: string, productRole?: 'bsr' | 'tr') {
  const id = crypto.randomUUID()
  createdUserIds.push(id)
  await db.insert(user).values({
    id,
    name,
    email: 'offboard-' + id + '@example.test',
    productRole: productRole ?? null,
  })
  return id
}

async function makeTeam(ownerId: string) {
  const teamId = crypto.randomUUID()
  await db.insert(team).values({
    id: teamId,
    name: 'Offboarding team ' + teamId.slice(0, 8),
    createdById: ownerId,
  })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'owner', isDefault: true })
  return teamId
}

async function addMember(teamId: string, userId: string) {
  await db.insert(teamMember).values({ teamId, userId, role: 'member', isDefault: true })
}

async function makeBench(teamId: string, ownerId: string) {
  const benchId = crypto.randomUUID()
  await db.insert(bench).values({ id: benchId, teamId, createdById: ownerId, name: 'Bench' })
  return benchId
}

async function makeCandidate(input: {
  teamId: string
  benchId: string
  createdById: string
  assignedToId?: string | null
  fullName: string
}) {
  const id = crypto.randomUUID()
  await db.insert(candidate).values({
    id,
    teamId: input.teamId,
    benchId: input.benchId,
    createdById: input.createdById,
    assignedToId: input.assignedToId ?? null,
    fullName: input.fullName,
    title: 'Java Developer',
    skills: ['Java'],
    availability: 'available',
  })
  return id
}

async function assigneeOf(candidateId: string) {
  const [row] = await db
    .select({ assignedToId: candidate.assignedToId, teamId: candidate.teamId })
    .from(candidate)
    .where(eq(candidate.id, candidateId))
  return row
}

async function membershipOf(teamId: string, userId: string) {
  const [row] = await db
    .select({ userId: teamMember.userId })
    .from(teamMember)
    .where(and(eq(teamMember.teamId, teamId), eq(teamMember.userId, userId)))
  return row
}

async function activityMetadata(teamId: string, kind: string) {
  const [row] = await db
    .select({ metadata: activityEvent.metadata })
    .from(activityEvent)
    .where(and(eq(activityEvent.teamId, teamId), eq(activityEvent.kind, kind)))
    .limit(1)
  return (row?.metadata ?? {}) as Record<string, unknown>
}

afterAll(async () => {
  for (const id of createdUserIds) {
    await db.delete(user).where(eq(user.id, id))
  }
})

describe('BSR offboarding handover', () => {
  it('remove: unassigns the removed BSR consultants in this team only', async () => {
    const ownerId = await makeUser('Remove Owner')
    const bsrId = await makeUser('Remove BSR', 'bsr')
    const teamId = await makeTeam(ownerId)
    await addMember(teamId, bsrId)
    const benchId = await makeBench(teamId, ownerId)

    const firstId = await makeCandidate({ teamId, benchId, createdById: ownerId, assignedToId: bsrId, fullName: 'Remove One' })
    const secondId = await makeCandidate({ teamId, benchId, createdById: ownerId, assignedToId: bsrId, fullName: 'Remove Two' })
    const ownersId = await makeCandidate({ teamId, benchId, createdById: ownerId, assignedToId: ownerId, fullName: 'Remove Owners' })

    // Same BSR id on a consultant in another team: removal is team-scoped.
    const otherOwnerId = await makeUser('Other Team Owner')
    const otherTeamId = await makeTeam(otherOwnerId)
    const otherBenchId = await makeBench(otherTeamId, otherOwnerId)
    const otherTeamCandidateId = await makeCandidate({
      teamId: otherTeamId,
      benchId: otherBenchId,
      createdById: otherOwnerId,
      assignedToId: bsrId,
      fullName: 'Other Team Candidate',
    })

    await removeTeamMemberRecord({ teamId, userId: ownerId, role: 'owner' }, { userId: bsrId })

    expect((await assigneeOf(firstId))?.assignedToId).toBeNull()
    expect((await assigneeOf(secondId))?.assignedToId).toBeNull()
    expect((await assigneeOf(ownersId))?.assignedToId).toBe(ownerId)
    expect((await assigneeOf(otherTeamCandidateId))?.assignedToId).toBe(bsrId)

    // The consultant still exists and is readable by the team (unassigned pool).
    const [stillThere] = await db
      .select({ id: candidate.id })
      .from(candidate)
      .where(and(eq(candidate.id, firstId), eq(candidate.teamId, teamId)))
    expect(stillThere?.id).toBe(firstId)
    expect(await membershipOf(teamId, bsrId)).toBeUndefined()

    const metadata = await activityMetadata(teamId, 'membership.removed')
    expect(metadata.reassignedUnassigned).toBe(2)
  })

  it('leave: unassigns the leaver consultants', async () => {
    const ownerId = await makeUser('Leave Owner')
    const leaverId = await makeUser('Leave BSR', 'bsr')
    const teamId = await makeTeam(ownerId)
    await addMember(teamId, leaverId)
    const benchId = await makeBench(teamId, ownerId)

    const leaversId = await makeCandidate({ teamId, benchId, createdById: ownerId, assignedToId: leaverId, fullName: 'Leave Leavers' })
    const ownersId = await makeCandidate({ teamId, benchId, createdById: ownerId, assignedToId: ownerId, fullName: 'Leave Owners' })

    await leaveTeamRecord({ teamId, userId: leaverId, role: 'member' })

    expect((await assigneeOf(leaversId))?.assignedToId).toBeNull()
    expect((await assigneeOf(ownersId))?.assignedToId).toBe(ownerId)
    expect(await membershipOf(teamId, leaverId)).toBeUndefined()

    const metadata = await activityMetadata(teamId, 'membership.left')
    expect(metadata.reassignedUnassigned).toBe(1)
  })
})
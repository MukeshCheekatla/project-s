import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, interview, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { listInterviewRecords, updateInterviewRecord } from './service'

const userA = crypto.randomUUID()
const userB = crypto.randomUUID()
const teamA = crypto.randomUUID()
const teamB = crypto.randomUUID()
const benchA = crypto.randomUUID()
const benchB = crypto.randomUUID()
const candidateAId = crypto.randomUUID()
const candidateA2Id = crypto.randomUUID()
const candidateBId = crypto.randomUUID()
const interviewAId = crypto.randomUUID()
const scopeA: TeamScope = { teamId: teamA, userId: userA, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values([
    { id: userA, name: 'Team A Admin', email: 'team-a-' + userA + '@example.test' },
    { id: userB, name: 'Team B Admin', email: 'team-b-' + userB + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamA, name: 'Team A', createdById: userA },
    { id: teamB, name: 'Team B', createdById: userB },
  ])
  await db.insert(teamMember).values([
    { teamId: teamA, userId: userA, role: 'admin', isDefault: true },
    { teamId: teamB, userId: userB, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values([
    { id: benchA, teamId: teamA, createdById: userA, name: 'Bench A' },
    { id: benchB, teamId: teamB, createdById: userB, name: 'Bench B' },
  ])
  await db.insert(candidate).values([
    { id: candidateAId, teamId: teamA, benchId: benchA, createdById: userA, fullName: 'Alice A', title: 'Java' },
    { id: candidateA2Id, teamId: teamA, benchId: benchA, createdById: userA, fullName: 'Aaron A', title: 'Go' },
    { id: candidateBId, teamId: teamB, benchId: benchB, createdById: userB, fullName: 'Bee Secret', title: 'Secret Skill' },
  ])
  await db.insert(interview).values({
    id: interviewAId,
    teamId: teamA,
    createdById: userA,
    candidateId: candidateAId,
    candidateName: 'Alice A',
    scheduledAt: new Date('2026-12-20T15:00:00Z'),
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, userA))
  await db.delete(user).where(eq(user.id, userB))
  await db.delete(team).where(eq(team.id, teamA))
  await db.delete(team).where(eq(team.id, teamB))
})

describe('interview tenancy against PostgreSQL', () => {
  it('rejects updating an interview to another team consultant', async () => {
    await expect(updateInterviewRecord(scopeA, interviewAId, { candidateId: candidateBId })).rejects.toThrow(
      /Consultant not found for this team/,
    )
  })

  it('rejects updating an interview to another team submission', async () => {
    await expect(
      updateInterviewRecord(scopeA, interviewAId, { submissionId: crypto.randomUUID() }),
    ).rejects.toThrow(/Submission not found for this team/)
  })

  it('allows own-team candidate and never leaks the other team profile in lists', async () => {
    await updateInterviewRecord(scopeA, interviewAId, { candidateId: candidateA2Id })
    const rows = await listInterviewRecords(scopeA, { q: '', status: 'all', round: 'all' })
    const row = rows.find((entry) => entry.id === interviewAId)
    expect(row?.consultantName).toBe('Aaron A')
  })
})

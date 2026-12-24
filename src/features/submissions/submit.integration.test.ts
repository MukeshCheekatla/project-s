import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, client, requirement, submission, team, teamMember, user } from '../../db/schema'
import { recordAuthorizationRecord } from '../authorization/server'
import { setCandidateIdentityRecord } from '../provenance/server'
import type { TeamScope } from '../teams/server'
import { submitToRequirementRecord } from './submit'

const userId = crypto.randomUUID()
const outsiderId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const outsiderTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const clientId = crypto.randomUUID()
const candidateId = crypto.randomUUID()
const unauthCandidateId = crypto.randomUUID()
const requirementId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId, role: 'admin' }
const outsider: TeamScope = { teamId: outsiderTeamId, userId: outsiderId, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values([
    { id: userId, name: 'Submit Owner', email: 'submit-' + userId + '@example.test' },
    { id: outsiderId, name: 'Submit Outsider', email: 'submit2-' + outsiderId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Submit team', createdById: userId },
    { id: outsiderTeamId, name: 'Other team', createdById: outsiderId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId, role: 'admin', isDefault: true },
    { teamId: outsiderTeamId, userId: outsiderId, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values({ id: benchId, teamId, createdById: userId, name: 'Bench', fields: [] })
  await db.insert(client).values({ id: clientId, teamId, createdById: userId, name: 'Acme Vendor', kind: 'vendor' })
  await db.insert(requirement).values({
    id: requirementId, teamId, createdById: userId, clientId, title: 'Senior Java Developer', skills: ['Java'], rateUsd: 95,
  })
  await db.insert(candidate).values([
    {
      id: candidateId, teamId, benchId, createdById: userId,
      fullName: 'Ada Lovelace', title: 'Java Developer', skills: ['Java'],
    },
    {
      id: unauthCandidateId, teamId, benchId, createdById: userId,
      fullName: 'Grace Hopper', title: 'Engineer', skills: ['COBOL'],
    },
  ])
  await setCandidateIdentityRecord(scope, candidateId, { email: 'ada@example.com' })
  await recordAuthorizationRecord(scope, {
    candidateId,
    clientName: 'Acme Vendor',
    rateUsd: 95,
    scope: 'submission',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, userId))
  await db.delete(user).where(eq(user.id, outsiderId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, outsiderTeamId))
})

describe('submit to requirement', () => {
  it('rejects ids from another team', async () => {
    await expect(submitToRequirementRecord(outsider, { candidateId, requirementId })).rejects.toThrow()
  })

  it('refuses a submission with no recorded authorization', async () => {
    await expect(
      submitToRequirementRecord(scope, { candidateId: unauthCandidateId, requirementId }),
    ).rejects.toThrow(/no active authorization/i)
  })

  it('submits once, enforces the hold, and records provenance', async () => {
    const first = await submitToRequirementRecord(scope, { candidateId, requirementId })
    expect(first.recipient).toBe('Acme Vendor')
    expect(first.candidateId).toBe(candidateId)

    await expect(submitToRequirementRecord(scope, { candidateId, requirementId })).rejects.toThrow(/held for Acme Vendor/)

    const overridden = await submitToRequirementRecord(scope, {
      candidateId,
      requirementId,
      holdOverrideReason: 'Client asked for a fresh submission',
    })
    expect(overridden.note).toContain('Hold override')
    expect((await db.select().from(submission).where(eq(submission.teamId, teamId))).length).toBe(2)
  })
})

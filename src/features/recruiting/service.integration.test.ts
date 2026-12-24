import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, client, consentEvent, requirement, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { checkSubmissionEligibilityRecord, matchConsultantsForRequirementRecord, prepareSubmissionPackageRecord } from './service'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const clientId = crypto.randomUUID()
const requirementId = crypto.randomUUID()
const availableId = crypto.randomUUID()
const unavailableId = crypto.randomUUID()
const consentId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const otherScope: TeamScope = { teamId: otherTeamId, userId: ownerId, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values({ id: ownerId, name: 'Recruit Owner', email: `recruit-${ownerId}@example.test` })
  await db.insert(team).values({ id: teamId, name: 'Recruit team', createdById: ownerId })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'admin', isDefault: true })
  await db.insert(bench).values({ id: benchId, teamId, createdById: ownerId, name: 'Bench', fields: [] })
  await db.insert(client).values({ id: clientId, teamId, createdById: ownerId, name: 'Recruit Client', kind: 'client' })
  await db.insert(requirement).values({
    id: requirementId,
    teamId,
    createdById: ownerId,
    title: 'Java Developer',
    clientId,
    skills: ['Java', 'Spring'],
    location: 'Dallas, TX',
    workAuthorization: 'H1B',
    rateUsd: 100,
    status: 'open',
    employmentType: 'c2c',
    workMode: 'hybrid',
    experienceMin: 5,
  })
  await db.insert(candidate).values([
    {
      id: availableId,
      teamId,
      benchId,
      createdById: ownerId,
      fullName: 'Ada Lovelace',
      title: 'Java Developer',
      skills: ['Java', 'Spring Boot'],
      location: 'Dallas, TX',
      workAuthorization: 'H1B',
      experienceYears: 8,
      rateUsd: 90,
      availability: 'available',
      workMode: 'hybrid',
    },
    {
      id: unavailableId,
      teamId,
      benchId,
      createdById: ownerId,
      fullName: 'Grace Hopper',
      title: 'Java Developer',
      skills: ['Java', 'Spring'],
      location: 'Dallas, TX',
      workAuthorization: 'H1B',
      experienceYears: 9,
      rateUsd: 85,
      availability: 'on_project',
      workMode: 'hybrid',
    },
  ])
  await db.insert(consentEvent).values({
    id: consentId,
    teamId,
    createdById: ownerId,
    candidateId: availableId,
    requirementId,
    recipient: 'Recruit Client',
    rateUsd: 90,
    validFrom: new Date(Date.now() - 86_400_000),
    validUntil: null,
    scope: 'submission',
  })
})

afterAll(async () => {
  await db.delete(consentEvent).where(eq(consentEvent.teamId, teamId))
  await db.delete(candidate).where(eq(candidate.teamId, teamId))
  await db.delete(requirement).where(eq(requirement.id, requirementId))
  await db.delete(client).where(eq(client.id, clientId))
  await db.delete(bench).where(eq(bench.id, benchId))
  await db.delete(teamMember).where(eq(teamMember.teamId, teamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, ownerId))
})

describe('recruiting eligibility against PostgreSQL', () => {
  it('ranks the available authorized consultant as eligible', async () => {
    const result = await matchConsultantsForRequirementRecord(scope, { requirementId })
    const match = result.matches.find((row) => row.candidateId === availableId)
    expect(match).toBeTruthy()
    expect(match?.eligibility.eligible).toBe(true)
    expect(match?.matchedSkills).toEqual(['Java', 'Spring'])
    expect(result.matches.some((row) => row.candidateId === unavailableId)).toBe(false)
  })

  it('shows why an unavailable unauthorized consultant is blocked', async () => {
    const result = await matchConsultantsForRequirementRecord(scope, { requirementId, includeUnavailable: true })
    const match = result.matches.find((row) => row.candidateId === unavailableId)
    expect(match?.eligibility.eligible).toBe(false)
    expect(match?.eligibility.blockers).toContain('candidate_not_available')
    expect(match?.eligibility.blockers).toContain('missing_authorization')
  })

  it('prepares a proposed submission without writing one', async () => {
    const eligibility = await checkSubmissionEligibilityRecord(scope, { candidateId: availableId, requirementId })
    expect(eligibility.eligible).toBe(true)
    expect(eligibility.effectiveRateUsd).toBe(90)
    expect(eligibility.authorizationId).toBe(consentId)

    const pkg = await prepareSubmissionPackageRecord(scope, { candidateId: availableId, requirementId })
    expect(pkg.readyToSubmit).toBe(true)
    expect(pkg.proposedSubmission).toMatchObject({ candidateId: availableId, requirementId, rateUsd: 90, consentEventId: consentId })
    expect(pkg.scorePayloadReady).toBe(false)
    expect(pkg.nextActions).toContain('attach_versioned_resume_or_jd')
  })

  it('screens mandatory experience below the minimum as ineligible', async () => {
    const screened = await checkSubmissionEligibilityRecord(scope, {
      candidateId: availableId,
      requirementId,
      requiredExperienceYears: 10,
    })
    expect(screened.status).toBe('ineligible')
    expect(screened.reasonCodes).toContain('exp_below_minimum')
  })

  it('local-only requires same state even when relocation is opted in', async () => {
    await db.update(candidate).set({ location: 'Phoenix, AZ', relocateTo: ['TX'] }).where(eq(candidate.id, availableId))
    const localOnly = await checkSubmissionEligibilityRecord(scope, { candidateId: availableId, requirementId, requireLocal: true })
    expect(localOnly.status).toBe('ineligible')
    expect(localOnly.reasonCodes).toContain('not_local')

    const relocated = await checkSubmissionEligibilityRecord(scope, { candidateId: availableId, requirementId })
    expect(relocated.status).toBe('eligible')
  })

  it('turns a 40-day-stale availability into Unknown instead of eligible', async () => {
    const fresh = new Date()
    const stale = new Date(Date.now() - 42 * 24 * 60 * 60 * 1000)
    await db.update(candidate).set({ availabilityConfirmedAt: stale }).where(eq(candidate.id, availableId))

    const result = await checkSubmissionEligibilityRecord(scope, { candidateId: availableId, requirementId })
    expect(result.status).toBe('unknown')
    expect(result.eligible).toBe(false)
    expect(result.reasonCodes).toContain('availability_stale')

    await db.update(candidate).set({ availabilityConfirmedAt: fresh }).where(eq(candidate.id, availableId))
    const restored = await checkSubmissionEligibilityRecord(scope, { candidateId: availableId, requirementId })
    expect(restored.status).toBe('eligible')
  })

  it('never reads another team requirement or consultant', async () => {
    await expect(matchConsultantsForRequirementRecord(otherScope, { requirementId })).rejects.toThrow()
    await expect(checkSubmissionEligibilityRecord(otherScope, { candidateId: availableId, requirementId })).rejects.toThrow()
  })
})
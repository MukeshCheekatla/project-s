import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, team, teamMember, user } from '../../db/schema'
import { createVersionedConsultantRecord } from '../candidates/server'
import { createClientRecord, createRequirementRecord } from '../requirements/server'
import type { TeamScope } from '../teams/server'
import { buildScorePayloadFor } from './service'

const ownerId = crypto.randomUUID()
const otherId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const otherScope: TeamScope = { teamId: otherTeamId, userId: otherId, role: 'admin' }

let candidateId: string
let requirementId: string

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Score Owner', email: 'score-' + ownerId + '@example.test' },
    { id: otherId, name: 'Score Other', email: 'score2-' + otherId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Score team', createdById: ownerId },
    { id: otherTeamId, name: 'Other score team', createdById: otherId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: otherId, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values({ id: benchId, teamId, createdById: ownerId, name: 'Score bench', fields: [] })

  const consultant = await createVersionedConsultantRecord(scope, {
    benchId,
    fullName: 'Ada Lovelace',
    title: 'Java Developer',
    source: 'resume-v1.txt',
    skills: ['Java', 'Spring'],
    workAuthorization: 'H1B',
    experience: 8,
    rate: 95,
    resumeText: 'Ada Lovelace - Java - Spring',
  })
  candidateId = consultant.id

  const client = await createClientRecord(scope, { name: 'Score Client', kind: 'client' })
  const job = await createRequirementRecord(scope, {
    title: 'Senior Java Developer',
    clientId: client.id,
    source: 'jd-url',
    description: 'Java and Spring',
    keyRequirements: ['Java', 'Spring'],
    city: 'Atlanta',
    state: 'GA',
    workMode: 'hybrid',
    experienceMin: 8,
    experienceMax: 12,
    rateUsd: 100,
  })
  requirementId = job.id
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, otherId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('score payload service against PostgreSQL', () => {
  it('builds one complete payload from the current team-owned versions', async () => {
    const payload = await buildScorePayloadFor(scope, { candidateId, requirementId })

    expect(payload.schemaVersion).toBe(1)
    expect(payload.consultant.version).toBe(1)
    expect(payload.consultant.source).toBe('resume-v1.txt')
    expect(payload.consultant.skills).toEqual(['Java', 'Spring'])
    expect(payload.consultant.resumeText).toBe('Ada Lovelace - Java - Spring')
    expect(payload.requirement.title).toBe('Senior Java Developer')
    expect(payload.requirement.key_requirements).toEqual(['Java', 'Spring'])
    expect(payload.requirement.exp).toBe('8-12')
    expect(payload.requirement.work_pref).toBe('hybrid')
  })

  it('never reads a version from another team', async () => {
    await expect(buildScorePayloadFor(otherScope, { candidateId, requirementId })).rejects.toThrow()
    await expect(buildScorePayloadFor(scope, { candidateId: crypto.randomUUID(), requirementId })).rejects.toThrow()
  })
})

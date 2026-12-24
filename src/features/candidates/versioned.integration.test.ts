import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { activityEvent, bench, candidate, consultantVersion, team, teamMember, user } from '../../db/schema'
import { primaryIdentityKey, sha256Hex } from '../provenance'
import type { TeamScope } from '../teams/server'
import {
  createVersionedConsultantRecord,
  getCandidateRecord,
  getVersionedConsultantRecord,
  listConsultantVersionRecords,
  type ConsultantVersionInput,
} from './service'

const ownerId = crypto.randomUUID()
const outsiderId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const outsider: TeamScope = { teamId: otherTeamId, userId: outsiderId, role: 'admin' }

const payloadKeys = [
  'skills',
  'location',
  'workAuthorization',
  'experience',
  'availability',
  'rate',
  'resumeText',
]

const resumeText = 'Jane Doe - Java developer with 8 years of Spring experience'
const source = 'https://example.test/resumes/record-' + ownerId.slice(0, 8)

const baseInput = (fullName: string): ConsultantVersionInput => ({
  benchId,
  fullName,
  title: 'Senior Java Developer',
  source,
  skills: ['Java', 'Spring'],
  location: 'Atlanta, GA',
  workAuthorization: 'H1B',
  experience: 8,
  availability: 'available',
  rate: 95,
  resumeText,
})

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Versioned Owner', email: 'versioned-owner-' + ownerId + '@example.test' },
    { id: outsiderId, name: 'Versioned Outsider', email: 'versioned-out-' + outsiderId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Versioned team', createdById: ownerId },
    {
      id: otherTeamId,
      name: 'Other versioned team',
      createdById: outsiderId,
    },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: outsiderId, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values({
    id: benchId,
    teamId,
    createdById: ownerId,
    name: 'Versioned bench',
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, outsiderId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('versioned consultant record against PostgreSQL', () => {
  it('stores version 1, source, all seven payload keys and a SHA-256 resume hash', async () => {
    const fullName = 'Versioned Jane ' + ownerId.slice(0, 6)
    const created = await createVersionedConsultantRecord(scope, baseInput(fullName))

    expect(created.source).toBe(source)
    expect(created.version).toBe(1)
    expect(created.teamId).toBe(teamId)
    expect(created.createdById).toBe(ownerId)

    const versions = await listConsultantVersionRecords(scope, created.id)
    expect(versions).toHaveLength(1)
    expect(versions[0].version).toBe(1)
    expect(versions[0].source).toBe(source)
    expect(Object.keys(versions[0].payload).sort()).toEqual([...payloadKeys].sort())
    expect(versions[0].payload).toMatchObject({
      skills: ['Java', 'Spring'],
      location: 'Atlanta, GA',
      workAuthorization: 'H1B',
      experience: 8,
      availability: 'available',
      rate: 95,
      resumeText,
    })

    const hash = await sha256Hex(resumeText)
    expect(versions[0].resumeSha256).toBe(hash)
    expect(versions[0].resumeSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(created.identityKey).toBe(primaryIdentityKey({ resumeSha256: hash }))
    expect(created.identityKey).toBe('resume:' + hash)

    const events = await db
      .select()
      .from(activityEvent)
      .where(and(eq(activityEvent.teamId, teamId), eq(activityEvent.candidateId, created.id)))
    expect(events).toHaveLength(1)
    expect(events[0].kind).toBe('consultant.created')
  })

  it('refuses a cross-team read even when the consultant id is known', async () => {
    const fullName = 'Versioned Secret ' + outsiderId.slice(0, 6)
    const created = await createVersionedConsultantRecord(scope, baseInput(fullName))

    await expect(getVersionedConsultantRecord(outsider, created.id)).rejects.toThrow(/not found/i)
    await expect(listConsultantVersionRecords(outsider, created.id)).rejects.toThrow(/not found/i)
    expect((await getCandidateRecord(scope, created.id))?.id).toBe(created.id)
    expect(await getCandidateRecord(outsider, created.id)).toBeNull()

    const versions = await db
      .select()
      .from(consultantVersion)
      .where(eq(consultantVersion.candidateId, created.id))
    expect(versions).toHaveLength(1)
    expect(versions[0].teamId).toBe(teamId)
  })

  it('rolls back the identity row and activity event when the version insert fails', async () => {
    const fullName = 'Versioned Rolled Back ' + teamId.slice(0, 6)
    const before = await db.select().from(candidate).where(eq(candidate.fullName, fullName))
    expect(before).toHaveLength(0)

    const invalid = { ...baseInput(fullName), source: undefined } as unknown as ConsultantVersionInput
    await expect(createVersionedConsultantRecord(scope, invalid)).rejects.toThrow()

    const after = await db.select().from(candidate).where(eq(candidate.fullName, fullName))
    expect(after).toHaveLength(0)

    const orphanEvents = await db
      .select()
      .from(activityEvent)
      .where(and(eq(activityEvent.teamId, teamId), eq(activityEvent.summary, 'Created consultant ' + fullName)))
    expect(orphanEvents).toHaveLength(0)
  })
})

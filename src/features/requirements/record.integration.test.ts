import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { activityEvent, client, requirement, requirementVersion, team, teamMember, user } from '../../db/schema'
import { getJobRecord } from '../discovery/server'
import type { TeamScope } from '../teams/server'
import {
  createRequirementRecord,
  getRequirementRecord,
  listRequirementVersionRecords,
  updateRequirementRecord,
  type RequirementInput,
} from './service'

const ownerId = crypto.randomUUID()
const outsiderId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const clientId = crypto.randomUUID()
const ownerEmail = 'record-owner-' + ownerId + '@example.test'
const outsiderEmail = 'record-out-' + outsiderId + '@example.test'
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const outsider: TeamScope = { teamId: otherTeamId, userId: outsiderId, role: 'admin' }

const reaKeys = [
  'title',
  'desc',
  'key_requirements',
  'loc',
  'city',
  'state',
  'exp',
  'visas',
  'work_pref',
  'rate',
  'contract',
  'status',
  'ts',
  'source',
]

const source = 'https://example.test/jds/record-' + clientId.slice(0, 8)

const baseInput = (title: string): RequirementInput => ({
  title,
  clientId,
  source,
  description: 'Java developer with Spring Boot',
  location: 'Atlanta, GA',
  skills: ['Java', 'Spring'],
  workAuthorization: 'H1B',
  workMode: 'hybrid',
  experienceMin: 8,
  experienceMax: 12,
  rateUsd: 95,
  keyRequirements: ['Java', 'Spring'],
  city: 'Atlanta',
  state: 'GA',
  ts: '2026-11-30T10:00:00Z',
  workPref: 'remote',
  contract: 'c2c',
})

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Record Owner', email: ownerEmail },
    { id: outsiderId, name: 'Record Outsider', email: outsiderEmail },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Record team', createdById: ownerId },
    {
      id: otherTeamId,
      name: 'Other record team',
      createdById: outsiderId,
    },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: outsiderId, role: 'admin', isDefault: true },
  ])
  await db.insert(client).values({
    id: clientId,
    teamId,
    createdById: ownerId,
    name: 'Record Client',
    kind: 'client',
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, outsiderId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('versioned requirement record against PostgreSQL', () => {
  it('stores source, version 1 and one version row with all 14 REA fields', async () => {
    const title = 'Record Java Lead ' + ownerId.slice(0, 6)
    const created = await createRequirementRecord(scope, baseInput(title))

    expect(created.source).toBe(source)
    expect(created.version).toBe(1)
    expect(created.teamId).toBe(teamId)
    expect(created.createdById).toBe(ownerId)

    const versions = await listRequirementVersionRecords(scope, created.id)
    expect(versions).toHaveLength(1)
    expect(versions[0].version).toBe(1)
    expect(versions[0].source).toBe(source)
    expect(versions[0].payload).toMatchObject({
      title,
      desc: 'Java developer with Spring Boot',
      key_requirements: ['Java', 'Spring'],
      loc: 'Atlanta, GA',
      city: 'Atlanta',
      state: 'GA',
      exp: '8-12',
      visas: 'H1B',
      work_pref: 'remote',
      rate: 95,
      contract: 'c2c',
      status: 'open',
      ts: '2026-11-30T10:00:00Z',
      source,
    })
    expect(Object.keys(versions[0].payload).sort()).toEqual([...reaKeys].sort())

    const events = await db
      .select()
      .from(activityEvent)
      .where(and(eq(activityEvent.teamId, teamId), eq(activityEvent.requirementId, created.id)))
    expect(events).toHaveLength(1)
    expect(events[0].kind).toBe('requirement.created')

    const job = await getJobRecord(scope, created.id)
    expect(job?.title).toBe(title)
    expect(job?.experienceYears).toBe(8)
    expect(job?.rateUsd).toBe(95)
  })

  it('refuses a cross-team read even when the requirement id is known', async () => {
    const title = 'Record Secret Role ' + outsiderId.slice(0, 6)
    const created = await createRequirementRecord(scope, baseInput(title))

    await expect(getRequirementRecord(outsider, created.id)).rejects.toThrow(/not found/i)
    await expect(listRequirementVersionRecords(outsider, created.id)).rejects.toThrow(/not found/i)
    expect((await getRequirementRecord(scope, created.id)).id).toBe(created.id)

    const versions = await db
      .select()
      .from(requirementVersion)
      .where(eq(requirementVersion.requirementId, created.id))
    expect(versions).toHaveLength(1)
    expect(versions[0].teamId).toBe(teamId)
  })

  it('writes a new immutable version and advances the identity row on edit', async () => {
    const title = 'Record Editable Role ' + ownerId.slice(0, 6)
    const created = await createRequirementRecord(scope, baseInput(title))

    const updated = await updateRequirementRecord(scope, created.id, {
      title: title + ' v2',
      rateUsd: 110,
      keyRequirements: ['Java', 'Spring', 'PostgreSQL'],
    })

    expect(updated.requirement.version).toBe(2)
    expect(updated.requirement.title).toBe(title + ' v2')
    expect(updated.requirement.rateUsd).toBe(110)
    expect(updated.version.version).toBe(2)

    const versions = await listRequirementVersionRecords(scope, created.id)
    expect(versions).toHaveLength(2)
    expect(versions[0].version).toBe(2)
    expect(versions[0].payload).toMatchObject({
      title: title + ' v2',
      rate: 110,
      key_requirements: ['Java', 'Spring', 'PostgreSQL'],
      loc: 'Atlanta, GA',
    })
    expect(versions[1].version).toBe(1)
    expect(versions[1].payload.title).toBe(title)
    expect(versions[1].payload.rate).toBe(95)

    const job = await getJobRecord(scope, created.id)
    expect(job?.title).toBe(title + ' v2')
    expect(job?.rateUsd).toBe(110)
  })

  it('refuses a cross-team edit', async () => {
    const created = await createRequirementRecord(scope, baseInput('Record Guard ' + teamId.slice(0, 6)))
    await expect(
      updateRequirementRecord(outsider, created.id, { title: 'Hijacked' }),
    ).rejects.toThrow(/not found/i)
  })

  it('stamps publishedAt when a public requirement is created without one', async () => {
    const title = 'Record Published ' + teamId.slice(0, 6)
    const created = await createRequirementRecord(scope, { ...baseInput(title), isPublic: true })
    expect(created.isPublic).toBe(true)
    expect(created.publishedAt).not.toBeNull()
    expect(created.version).toBe(1)

    const versions = await listRequirementVersionRecords(scope, created.id)
    expect(versions).toHaveLength(1)
    expect(versions[0].version).toBe(1)

    const teamOnly = await createRequirementRecord(scope, {
      ...baseInput(title + ' team only'),
      isPublic: false,
    })
    expect(teamOnly.publishedAt).toBeNull()
  })

  it('rolls back the identity row when the version insert fails', async () => {
    const title = 'Record Rolled Back ' + teamId.slice(0, 6)
    const before = await db.select().from(requirement).where(eq(requirement.title, title))
    expect(before).toHaveLength(0)

    const invalid = { ...baseInput(title), source: undefined } as unknown as RequirementInput
    await expect(createRequirementRecord(scope, invalid)).rejects.toThrow()

    const after = await db.select().from(requirement).where(eq(requirement.title, title))
    expect(after).toHaveLength(0)

    const orphanEvents = await db
      .select()
      .from(activityEvent)
      .where(and(eq(activityEvent.teamId, teamId), eq(activityEvent.summary, 'Created requirement ' + title)))
    expect(orphanEvents).toHaveLength(0)
  })

  it('defaults recruiterEmail to the poster email when omitted on create', async () => {
    const created = await createRequirementRecord(scope, baseInput('Record Default Email ' + ownerId.slice(0, 6)))
    expect(created.recruiterEmail).toBe(ownerEmail)
  })

  it('accepts a current member recruiterEmail on create and stores it normalized', async () => {
    const created = await createRequirementRecord(scope, {
      ...baseInput('Record Member Email ' + ownerId.slice(0, 6)),
      recruiterEmail: '  ' + ownerEmail.toUpperCase() + '  ',
    })
    expect(created.recruiterEmail).toBe(ownerEmail)
  })

  it('allows an unknown desk/team mailbox recruiterEmail on create', async () => {
    const deskEmail = 'bench-' + teamId.slice(0, 8) + '@example.test'
    const created = await createRequirementRecord(scope, {
      ...baseInput('Record Desk Email ' + teamId.slice(0, 6)),
      recruiterEmail: deskEmail,
    })
    expect(created.recruiterEmail).toBe(deskEmail)
  })

  it('rejects a non-member existing user recruiterEmail on create, case-insensitively', async () => {
    const title = 'Record Outsider Email ' + outsiderId.slice(0, 6)
    await expect(
      createRequirementRecord(scope, {
        ...baseInput(title),
        recruiterEmail: outsiderEmail.toUpperCase(),
      }),
    ).rejects.toThrow('Recruiter email must belong to a current member of this company')
    expect(await db.select().from(requirement).where(eq(requirement.title, title))).toHaveLength(0)
  })

  it('rejects a non-member existing user recruiterEmail on update without writing a version', async () => {
    const created = await createRequirementRecord(scope, baseInput('Record Update Guard ' + ownerId.slice(0, 6)))
    await expect(
      updateRequirementRecord(scope, created.id, { recruiterEmail: outsiderEmail }),
    ).rejects.toThrow('Recruiter email must belong to a current member of this company')
    const current = await getRequirementRecord(scope, created.id)
    expect(current.version).toBe(1)
    expect(current.recruiterEmail).toBe(ownerEmail)
  })

  it('accepts a member or unknown desk recruiterEmail on update and honors clear semantics', async () => {
    const deskEmail = 'talent-' + teamId.slice(0, 8) + '@example.test'
    const created = await createRequirementRecord(scope, {
      ...baseInput('Record Update Email ' + ownerId.slice(0, 6)),
      recruiterEmail: deskEmail,
    })

    // Omitted patch field keeps the current value (no validation, no change).
    const kept = await updateRequirementRecord(scope, created.id, { title: created.title + ' v2' })
    expect(kept.requirement.recruiterEmail).toBe(deskEmail)

    const memberUpdated = await updateRequirementRecord(scope, created.id, {
      recruiterEmail: ' ' + ownerEmail.toUpperCase() + ' ',
    })
    expect(memberUpdated.requirement.recruiterEmail).toBe(ownerEmail)

    // Clearing: '' stores '' and null stores null, neither is validated.
    const cleared = await updateRequirementRecord(scope, created.id, { recruiterEmail: '' })
    expect(cleared.requirement.recruiterEmail).toBe('')

    const nullCleared = await updateRequirementRecord(
      scope,
      created.id,
      { recruiterEmail: null } as unknown as Partial<RequirementInput>,
    )
    expect(nullCleared.requirement.recruiterEmail).toBeNull()
  })
})

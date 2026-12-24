import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, client, requirement, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import {
  findDuplicateJobRecords,
  findSimilarJobRecords,
  listCityRecords,
  recommendConsultants,
  searchConsultantRecords,
  searchJobRecords,
  type SearchFilters,
} from './service'

const ownerId = crypto.randomUUID()
const outsiderId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const clientId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const outsider: TeamScope = { teamId: otherTeamId, userId: outsiderId, role: 'admin' }

const javaId = crypto.randomUUID()
const javaDuplicateId = crypto.randomUUID()
const gpuId = crypto.randomUUID()
const outsiderJobId = crypto.randomUUID()
const candidateId = crypto.randomUUID()

const filters = (overrides: Partial<SearchFilters> = {}): SearchFilters => ({
  q: '',
  posted: 'any',
  state: '',
  city: '',
  workMode: 'any',
  visa: '',
  status: 'all',
  availability: 'all',
  limit: 50,
  ...overrides,
})

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Discovery Owner', email: 'discovery-owner-' + ownerId + '@example.test' },
    { id: outsiderId, name: 'Discovery Outsider', email: 'discovery-out-' + outsiderId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Discovery team', createdById: ownerId },
    { id: otherTeamId, name: 'Other team', createdById: outsiderId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: outsiderId, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values({ id: benchId, teamId, createdById: ownerId, name: 'Bench', fields: [] })
  await db.insert(client).values({
    id: clientId,
    teamId,
    createdById: ownerId,
    name: 'Acme Staffing',
    kind: 'vendor',
  })
  await db.insert(requirement).values([
    {
      id: javaId,
      teamId,
      createdById: ownerId,
      clientId,
      title: 'Senior Java Developer',
      skills: ['Java', 'Spring Boot', 'Microservices'],
      location: 'Alpharetta, GA',
      workAuthorization: 'H1B, GC',
      workMode: 'hybrid',
      experienceMin: 10,
      rateUsd: 90,
      description: 'Java developer with spring boot and microservices',
      isPublic: true,
      publishedAt: new Date(),
    },
    {
      id: javaDuplicateId,
      teamId,
      createdById: ownerId,
      clientId,
      title: 'Senior Java Developer',
      skills: ['Java', 'Spring Boot', 'Microservices'],
      location: 'Alpharetta, GA',
      workAuthorization: 'H1B, GC',
      workMode: 'hybrid',
      experienceMin: 10,
      rateUsd: 92,
    },
    {
      id: gpuId,
      teamId,
      createdById: ownerId,
      clientId,
      title: 'GPU System Engineer',
      skills: ['CUDA', 'PyTorch'],
      location: 'Remote',
      workMode: 'remote',
      experienceMin: 8,
      rateUsd: 110,
    },
    {
      id: outsiderJobId,
      teamId: otherTeamId,
      createdById: outsiderId,
      clientId,
      title: 'Senior Java Developer secret',
      skills: ['Java'],
      location: 'Dallas, TX',
    },
  ])
  await db.insert(candidate).values({
    id: candidateId,
    teamId,
    benchId,
    createdById: ownerId,
    fullName: 'Ada Lovelace',
    title: 'Senior Java Developer',
    skills: ['Java', 'Spring Boot', 'Microservices'],
    location: 'Atlanta, GA',
    workAuthorization: 'H1B',
    workMode: 'hybrid',
    experienceYears: 12,
    rateUsd: 80,
    availability: 'available',
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, outsiderId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('discovery services against PostgreSQL', () => {
  it('filters jobs in SQL, honours team scope and paginates with a cursor', async () => {
    const first = await searchJobRecords(scope, filters({ q: 'java AND spring*', limit: 1 }))
    expect(first.items).toHaveLength(1)
    expect(first.items[0].title).toBe('Senior Java Developer')
    expect(first.nextCursor).toBeTruthy()

    const second = await searchJobRecords(scope, filters({ q: 'java AND spring*', limit: 1, cursor: first.nextCursor ?? undefined }))
    expect(second.items).toHaveLength(1)
    expect(second.items[0].id).not.toBe(first.items[0].id)
    expect(second.nextCursor).toBeNull()

    const gpuOnly = await searchJobRecords(scope, filters({ q: 'NOT java', workMode: 'remote' }))
    expect(gpuOnly.items.map((job) => job.id)).toEqual([gpuId])

    const otherTeam = await searchJobRecords(outsider, filters())
    expect(otherTeam.items.map((job) => job.id)).toEqual([outsiderJobId])
  })

  it('filters candidates and recommends them for a requirement', async () => {
    const found = await searchConsultantRecords(scope, filters({ q: 'java AND spring*', availability: 'available' }))
    expect(found.items.map((row) => row.id)).toEqual([candidateId])

    const recommendations = await recommendConsultants(scope, javaId, 5)
    expect(recommendations).toHaveLength(1)
    expect(recommendations[0].candidate.id).toBe(candidateId)
    expect(recommendations[0].score).toBeGreaterThan(80)
    expect(await recommendConsultants(outsider, javaId, 5)).toEqual([])
  })

  it('finds similar and duplicate requirements within the team', async () => {
    const similar = await findSimilarJobRecords(scope, javaId, 5)
    expect(similar.map((match) => match.job.id)).toContain(javaDuplicateId)
    expect(similar.map((match) => match.job.id)).not.toContain(javaId)

    const duplicates = await findDuplicateJobRecords(scope)
    // The first row of a group is its representative, so either requirement can
    // hold that slot when both are inserted in one batch.
    const group = duplicates.find(
      (candidate) =>
        candidate.representative.id === javaDuplicateId ||
        candidate.matches.some((job) => job.id === javaDuplicateId),
    )
    const ids = group ? [group.representative.id, ...group.matches.map((job) => job.id)] : []
    expect(ids).toContain(javaId)
    expect(ids).toContain(javaDuplicateId)
  })

  it('derives city options from team data only', async () => {
    const cities = await listCityRecords(scope)
    expect(cities.map((option) => option.label)).toContain('Alpharetta, GA')
    expect(cities.map((option) => option.label)).toContain('Atlanta, GA')
    expect(cities.map((option) => option.label)).not.toContain('Dallas, TX')
  })

  // Regression: scored pools must be relevance-ordered in SQL, not newest-300.
  it('ranks an older perfect match above 320 newer weak candidates', async () => {
    const perfectId = crypto.randomUUID()
    const weak = Array.from({ length: 320 }, (_, i) => ({
      id: crypto.randomUUID(),
      teamId,
      benchId,
      createdById: ownerId,
      fullName: `Weak Candidate ${i}`,
      title: 'Cook',
      skills: ['Cooking'],
      experienceYears: 1,
      rateUsd: 500,
      availability: 'available' as const,
      updatedAt: new Date(Date.now() - i * 1000),
    }))
    await db.insert(candidate).values(weak)
    await db.insert(candidate).values({
      id: perfectId,
      teamId,
      benchId,
      createdById: ownerId,
      fullName: 'Perfect Older Match',
      title: 'Senior Java Developer',
      skills: ['Java', 'Spring Boot', 'Microservices'],
      location: 'Alpharetta, GA',
      workAuthorization: 'H1B',
      workMode: 'hybrid',
      experienceYears: 20,
      rateUsd: 50,
      availability: 'available',
      updatedAt: new Date('2020-01-01T00:00:00.000Z'),
    })
    const recommendations = await recommendConsultants(scope, javaId, 5)
    expect(recommendations[0].candidate.id).toBe(perfectId)
  })

  it('returns city options beyond the old 300-distinct window', async () => {
    await db.insert(requirement).values(
      Array.from({ length: 320 }, (_, i) => ({
        id: crypto.randomUUID(),
        teamId,
        createdById: ownerId,
        clientId,
        title: `Bulk Role ${i}`,
        location: `City${i}, GA`,
      })),
    )
    const labels = (await listCityRecords(scope)).map((option) => option.label)
    expect(labels).toContain('City0, GA')
    expect(labels).toContain('City319, GA')
  })

  // Internal team views intentionally keep historical contact data: discovery
  // search is TeamScope-authenticated, so a departed assignee/poster snapshot
  // is still shown here. The current-member gate applies only to the public
  // projections (candidates/public.ts, api/public.ts).
  it('keeps departed assignee and recruiterEmail visible in team-internal search', async () => {
    const departedCandidateId = crypto.randomUUID()
    const departedJobId = crypto.randomUUID()
    const snapshotEmail = 'departed-desk-' + departedJobId + '@example.test'
    await db.insert(candidate).values({
      id: departedCandidateId,
      teamId,
      benchId,
      createdById: ownerId,
      // outsiderId is a member of the other team only: not a current member here.
      assignedToId: outsiderId,
      fullName: 'DepartedassigneeZz Person',
      title: 'Senior Java Developer',
      skills: ['Java'],
      availability: 'available',
    })
    await db.insert(requirement).values({
      id: departedJobId,
      teamId,
      createdById: outsiderId,
      clientId,
      title: 'DepartedposterZz Role',
      skills: ['Java'],
      recruiterEmail: snapshotEmail,
    })
    try {
      const found = await searchConsultantRecords(scope, filters({ q: 'DepartedassigneeZz' }))
      const row = found.items.find((item) => item.id === departedCandidateId)
      expect(row?.assigneeName).toBe('Discovery Outsider')
      expect(row?.assigneeEmail).toBe('discovery-out-' + outsiderId + '@example.test')
      const jobs = await searchJobRecords(scope, filters({ q: 'DepartedposterZz' }))
      expect(jobs.items.find((item) => item.id === departedJobId)?.recruiterEmail).toBe(
        snapshotEmail,
      )
    } finally {
      await db.delete(candidate).where(eq(candidate.id, departedCandidateId))
      await db.delete(requirement).where(eq(requirement.id, departedJobId))
    }
  })
})

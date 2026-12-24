import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, team, teamMember, user } from '../../db/schema'
import {
  getPublicConsultantRecord,
  listPublicConsultantRecordsPage,
  type PublicConsultantSort,
} from './public'
import { setConsultantPublicVisibilityRecord } from './service'

const userId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const tag = 'pubcand' + userId.slice(0, 8)
const sortTag = 'pubsort' + userId.slice(0, 8)
const availableId = crypto.randomUUID()
const busyId = crypto.randomUUID()
const outsiderId = crypto.randomUUID()
const departedId = crypto.randomUUID()
const unassignedId = crypto.randomUUID()
const unpublishedId = crypto.randomUUID()
const creatorOnlyId = crypto.randomUUID()
const memberAssignedId = crypto.randomUUID()
const sortCheapId = crypto.randomUUID()
const sortUnratedId = crypto.randomUUID()
const sortPriceyId = crypto.randomUUID()
const adminUserId = crypto.randomUUID()
const memberUserId = crypto.randomUUID()

const ownerScope = { teamId, userId, role: 'owner' as const }
const adminScope = { teamId, userId: adminUserId, role: 'admin' as const }
const memberScope = { teamId, userId: memberUserId, role: 'member' as const }
const publishedAt = new Date('2026-12-01T00:00:00Z')

const emptyFilters = {
  q: '',
  skills: '',
  mode: 'all' as const,
  visa: '',
  state: '',
  city: '',
  minRate: '',
}

beforeAll(async () => {
  await db.insert(user).values({
    id: userId,
    name: 'Public Sales Recruiter',
    email: 'sales-' + userId + '@example.test',
  })
  await db.insert(user).values({
    id: outsiderId,
    name: 'Departed Recruiter',
    email: 'departed-' + outsiderId + '@example.test',
  })
  await db.insert(user).values([
    { id: adminUserId, name: 'Public Admin', email: 'admin-' + adminUserId + '@example.test' },
    { id: memberUserId, name: 'Public Member', email: 'member-' + memberUserId + '@example.test' },
  ])
  await db.insert(team).values({ id: teamId, name: 'Public Bench Co', createdById: userId })
  await db.insert(teamMember).values([
    { teamId, userId, role: 'owner', isDefault: true },
    { teamId, userId: adminUserId, role: 'admin', isDefault: true },
    { teamId, userId: memberUserId, role: 'member', isDefault: true },
  ])
  await db.insert(bench).values({ id: benchId, teamId, createdById: userId, name: 'Bench' })
  await db.insert(candidate).values([
    {
      id: availableId,
      teamId,
      benchId,
      createdById: userId,
      assignedToId: userId,
      fullName: tag + ' Available Ada',
      title: 'Senior Java Developer',
      skills: ['Java'],
      location: 'Dallas, TX',
      workAuthorization: 'H1B',
      experienceYears: 8,
      rateUsd: 85,
      companyName: 'Acme Staffing',
      workMode: 'hybrid',
      availability: 'available',
      publicVisibleAt: publishedAt,
      notes: 'never public',
    },
    {
      id: busyId,
      teamId,
      benchId,
      createdById: userId,
      fullName: tag + ' Busy Bob',
      title: 'Java Developer',
      skills: ['Java'],
      availability: 'on_project',
    },
    {
      // Assignee exists but is not a member of this team (e.g. they left):
      // the public profile must not advertise them as the recruiter contact.
      id: departedId,
      teamId,
      benchId,
      createdById: userId,
      assignedToId: outsiderId,
      fullName: 'Departed Dana',
      title: 'Senior Java Developer',
      skills: ['Java'],
      location: 'Dallas, TX',
      availability: 'available',
      publicVisibleAt: publishedAt,
    },
    {
      id: unassignedId,
      teamId,
      benchId,
      createdById: userId,
      fullName: 'Unassigned Uma',
      title: 'Senior Java Developer',
      skills: ['Java'],
      location: 'Dallas, TX',
      availability: 'available',
      publicVisibleAt: publishedAt,
    },
    {
      // Available but never published (publicVisibleAt null): opted out by default.
      id: unpublishedId,
      teamId,
      benchId,
      createdById: userId,
      assignedToId: userId,
      fullName: tag + ' Hidden Harriet',
      title: 'Senior Java Developer',
      skills: ['Java'],
      location: 'Dallas, TX',
      availability: 'available',
    },
    {
      // Created by the unrelated member but assigned to the owner: creator-only
      // publish rights must not apply; only admin/owner may publish.
      id: creatorOnlyId,
      teamId,
      benchId,
      createdById: memberUserId,
      assignedToId: userId,
      fullName: tag + ' CreatorOnly Carla',
      title: 'Senior Java Developer',
      skills: ['Java'],
      location: 'Dallas, TX',
      availability: 'available',
    },
    {
      // Assigned to the member themself: assignee publish rights must not
      // apply either — publishing is owner/admin only.
      id: memberAssignedId,
      teamId,
      benchId,
      createdById: memberUserId,
      assignedToId: memberUserId,
      fullName: tag + ' MemberAssigned Mia',
      title: 'Senior Java Developer',
      skills: ['Java'],
      location: 'Dallas, TX',
      availability: 'available',
    },
    // Ordering fixtures: distinct rate/experience/recency, all published.
    {
      id: sortCheapId,
      teamId,
      benchId,
      createdById: userId,
      fullName: sortTag + ' Sort Cheap',
      title: 'Senior Java Developer',
      skills: ['Java'],
      experienceYears: 2,
      rateUsd: 50,
      availability: 'available',
      publicVisibleAt: publishedAt,
      updatedAt: new Date('2026-12-05T00:00:00Z'),
    },
    {
      id: sortUnratedId,
      teamId,
      benchId,
      createdById: userId,
      fullName: sortTag + ' Sort Unrated',
      title: 'Senior Java Developer',
      skills: ['Java'],
      experienceYears: 7,
      availability: 'available',
      publicVisibleAt: publishedAt,
      updatedAt: new Date('2026-12-04T00:00:00Z'),
    },
    {
      id: sortPriceyId,
      teamId,
      benchId,
      createdById: userId,
      fullName: sortTag + ' Sort Pricey',
      title: 'Senior Java Developer',
      skills: ['Java'],
      experienceYears: 12,
      rateUsd: 120,
      availability: 'available',
      publicVisibleAt: publishedAt,
      updatedAt: new Date('2026-12-03T00:00:00Z'),
    },
  ])
})

afterAll(async () => {
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, userId))
  await db.delete(user).where(eq(user.id, outsiderId))
  await db.delete(user).where(eq(user.id, adminUserId))
  await db.delete(user).where(eq(user.id, memberUserId))
})

describe('public consultant records', () => {
  it('lists available consultants across teams and finds them by keyword', async () => {
    const page = await listPublicConsultantRecordsPage({ ...emptyFilters, q: tag }, 1, 20)
    expect(page.items.map((item) => item.id)).toEqual([availableId])
  })

  it('resolves an available consultant by raw id (other-company drill-down)', async () => {
    const detail = await getPublicConsultantRecord(availableId)
    expect(detail?.fullName).toContain('Available Ada')
    expect(detail?.recruiter?.email).toBe('sales-' + userId + '@example.test')
  })

  it('hides the recruiter contact when the assignee is not a current team member', async () => {
    const detail = await getPublicConsultantRecord(departedId)
    expect(detail?.fullName).toBe('Departed Dana')
    expect(detail?.recruiter).toBeNull()
  })

  it('shows no recruiter contact for an unassigned consultant', async () => {
    const detail = await getPublicConsultantRecord(unassignedId)
    expect(detail?.recruiter).toBeNull()
  })

  it('hides available consultants that were never published', async () => {
    expect(await getPublicConsultantRecord(unpublishedId)).toBeNull()
    expect(await getPublicConsultantRecord(creatorOnlyId)).toBeNull()
    const page = await listPublicConsultantRecordsPage({ ...emptyFilters, q: tag }, 1, 20)
    expect(page.items.map((item) => item.id)).toEqual([availableId])
  })

  it('rejects publish and unpublish by a member — even the creator or the assignee', async () => {
    const message = 'Only a company admin or owner can publish a consultant publicly'
    await expect(
      setConsultantPublicVisibilityRecord(memberScope, { candidateId: unpublishedId, visible: true }),
    ).rejects.toThrow(message)
    await expect(
      setConsultantPublicVisibilityRecord(memberScope, { candidateId: creatorOnlyId, visible: true }),
    ).rejects.toThrow(message)
    await expect(
      setConsultantPublicVisibilityRecord(memberScope, { candidateId: memberAssignedId, visible: true }),
    ).rejects.toThrow(message)
    await expect(
      setConsultantPublicVisibilityRecord(memberScope, { candidateId: availableId, visible: false }),
    ).rejects.toThrow(message)
    expect(await getPublicConsultantRecord(unpublishedId)).toBeNull()
    expect(await getPublicConsultantRecord(creatorOnlyId)).toBeNull()
    expect(await getPublicConsultantRecord(memberAssignedId)).toBeNull()
    expect(await getPublicConsultantRecord(availableId)).not.toBeNull()
  })

  it('lets the owner publish, then unpublish hides the consultant again', async () => {
    const published = await setConsultantPublicVisibilityRecord(ownerScope, {
      candidateId: unpublishedId,
      visible: true,
    })
    expect(published.id).toBe(unpublishedId)
    expect(published.publicVisibleAt).not.toBeNull()
    expect(await getPublicConsultantRecord(unpublishedId)).not.toBeNull()
    const page = await listPublicConsultantRecordsPage({ ...emptyFilters, q: tag }, 1, 20)
    expect(page.items.map((item) => item.id)).toContain(unpublishedId)

    const unpublished = await setConsultantPublicVisibilityRecord(ownerScope, {
      candidateId: unpublishedId,
      visible: false,
    })
    expect(unpublished.publicVisibleAt).toBeNull()
    expect(await getPublicConsultantRecord(unpublishedId)).toBeNull()
  })

  it('lets an admin publish and unpublish a consultant assigned to someone else', async () => {
    const published = await setConsultantPublicVisibilityRecord(adminScope, {
      candidateId: creatorOnlyId,
      visible: true,
    })
    expect(published.publicVisibleAt).not.toBeNull()
    expect(await getPublicConsultantRecord(creatorOnlyId)).not.toBeNull()

    const unpublished = await setConsultantPublicVisibilityRecord(adminScope, {
      candidateId: creatorOnlyId,
      visible: false,
    })
    expect(unpublished.publicVisibleAt).toBeNull()
    expect(await getPublicConsultantRecord(creatorOnlyId)).toBeNull()
  })

  it('orders public listings by recency by default, then by the requested rate/experience sort with unrated rows last', async () => {
    const q = sortTag + ' Sort'
    const idsFor = async (sort?: PublicConsultantSort) =>
      (
        await listPublicConsultantRecordsPage(
          { ...emptyFilters, q, ...(sort ? { sort } : {}) },
          1,
          20,
        )
      ).items.map((item) => item.id)

    // No sort: historical recency order (updatedAt desc).
    expect(await idsFor()).toEqual([sortCheapId, sortUnratedId, sortPriceyId])
    expect(await idsFor('updatedAt.desc')).toEqual([sortCheapId, sortUnratedId, sortPriceyId])
    expect(await idsFor('rateUsd.asc')).toEqual([sortCheapId, sortPriceyId, sortUnratedId])
    expect(await idsFor('rateUsd.desc')).toEqual([sortPriceyId, sortCheapId, sortUnratedId])
    expect(await idsFor('experienceYears.desc')).toEqual([sortPriceyId, sortUnratedId, sortCheapId])
  })

  it('hides consultants who are not available', async () => {
    expect(await getPublicConsultantRecord(busyId)).toBeNull()
    const page = await listPublicConsultantRecordsPage({ ...emptyFilters, q: 'Busy Bob' }, 1, 20)
    expect(page.total).toBe(0)
  })
})

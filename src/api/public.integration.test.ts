import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../db'
import { client, requirement, team, teamMember, user } from '../db/schema'
import { createRequirementRecord } from '../features/requirements/server'
import {
  getPublicRequirement,
  listPublicLocations,
  listPublicRequirements,
  listPublicRequirementsPage,
  parsePublicRequirementFilters,
} from './public'

const userId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherUserId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const clientId = crypto.randomUUID()
const tag = 'pub' + teamId.slice(0, 8)
const posterEmail = 'public-' + userId + '@example.test'
const posterLinkedin = 'https://www.linkedin.com/in/public-owner-' + userId.slice(0, 8)
const companyWebsiteUrl = 'https://' + tag + '.example.test'
const companyLinkedinUrl = 'https://www.linkedin.com/company/' + tag
const preferredEmail = 'contact-' + tag + '@example.test'
const otherTeamName = 'Unrelated recruiting firm'

const ids = {
  future: crypto.randomUUID(),
  past: crypto.randomUUID(),
  noExpiry: crypto.randomUUID(),
  private: crypto.randomUUID(),
  closed: crypto.randomUUID(),
}

const day = 86_400_000

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: userId,
      name: 'Public Owner',
      email: posterEmail,
      linkedin: posterLinkedin,
    },
    {
      id: otherUserId,
      name: 'Team B Recruiter',
      email: 'team-b-' + otherUserId + '@example.test',
    },
  ])
  await db.insert(team).values([
    {
      id: teamId,
      name: 'Public team',
      createdById: userId,
      websiteUrl: companyWebsiteUrl,
      linkedinUrl: companyLinkedinUrl,
    },
    {
      id: otherTeamId,
      name: otherTeamName,
      createdById: otherUserId,
    },
  ])
  await db.insert(teamMember).values([
    { teamId, userId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: otherUserId, role: 'member', isDefault: true },
  ])
  await db.insert(client).values({
    id: clientId,
    teamId,
    createdById: userId,
    name: 'Public Client',
    kind: 'client',
  })

  const base = {
    teamId,
    createdById: userId,
    clientId,
    employmentType: 'c2c' as const,
    skills: ['Java'],
    source: 'integration',
  }
  await db.insert(requirement).values([
    {
      ...base,
      id: ids.future,
      title: tag + ' Future Role',
      isPublic: true,
      status: 'open',
      recruiterEmail: preferredEmail,
      workMode: 'remote',
      rateUsd: 90,
      location: 'Futureville, TX',
      expiresAt: new Date(Date.now() + day),
      publishedAt: new Date(),
    },
    {
      ...base,
      id: ids.past,
      title: tag + ' Past Role',
      isPublic: true,
      status: 'open',
      workMode: 'hybrid',
      rateUsd: 80,
      location: 'Pastville, TX',
      expiresAt: new Date(Date.now() - day),
      publishedAt: new Date(),
    },
    {
      ...base,
      id: ids.noExpiry,
      title: tag + ' No Expiry Role',
      isPublic: true,
      status: 'open',
      workMode: 'onsite',
      rateUsd: null,
      location: 'Neverville, TX',
      expiresAt: null,
      publishedAt: new Date(),
    },
    {
      ...base,
      id: ids.private,
      title: tag + ' Private Role',
      isPublic: false,
      status: 'open',
      location: 'Privateville, TX',
      expiresAt: new Date(Date.now() + day),
    },
    {
      ...base,
      id: ids.closed,
      title: tag + ' Closed Role',
      isPublic: true,
      status: 'closed',
      location: 'Closedville, TX',
      expiresAt: new Date(Date.now() + day),
    },
  ])
})

afterAll(async () => {
  await db.delete(team).where(eq(team.id, otherTeamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, otherUserId))
  await db.delete(user).where(eq(user.id, userId))
})

describe('public requirement visibility against PostgreSQL', () => {
  it('lists only public, open, non-expired rows and counts them consistently', async () => {
    const filters = parsePublicRequirementFilters({ q: tag })
    const rows = await listPublicRequirements(filters)
    expect(rows.map((row) => row.id).sort()).toEqual([ids.future, ids.noExpiry].sort())

    const page = await listPublicRequirementsPage(filters, 1, 20)
    expect(page.total).toBe(2)
    expect(page.items.map((row) => row.id).sort()).toEqual([ids.future, ids.noExpiry].sort())
    expect(page.pageCount).toBe(1)
    expect(page.remoteTotal).toBe(1)
    expect(page.onsiteHybridTotal).toBe(1)
    expect(page.withRateTotal).toBe(1)
  })

  it('hides past-expiry, private and closed rows from the detail read', async () => {
    expect((await getPublicRequirement(ids.future)).row?.id).toBe(ids.future)
    expect((await getPublicRequirement(ids.noExpiry)).row?.id).toBe(ids.noExpiry)
    expect((await getPublicRequirement(ids.past)).row).toBeNull()
    expect((await getPublicRequirement(ids.private)).row).toBeNull()
    expect((await getPublicRequirement(ids.closed)).row).toBeNull()
  })

  it('omits expired rows from the location facets', async () => {
    const locations = await listPublicLocations()
    const labels = locations.map((row) => row.label)
    expect(labels).toContain('Futureville, TX')
    expect(labels).toContain('Neverville, TX')
    expect(labels).not.toContain('Pastville, TX')
    expect(labels).not.toContain('Privateville, TX')
    expect(labels).not.toContain('Closedville, TX')
  })

  it("resolves another team's public requirement by raw id with poster and company contact", async () => {
    // The reader is a recruiter in a second company; the public read takes no
    // session, so the raw id must resolve without any team A membership.
    const fromTeamB = await getPublicRequirement(ids.future)
    expect(fromTeamB.row).not.toBeNull()
    expect(fromTeamB.row?.id).toBe(ids.future)
    expect(fromTeamB.row?.postedBy).toEqual({
      name: 'Public Owner',
      email: preferredEmail,
      linkedinUrl: posterLinkedin,
    })
    expect(fromTeamB.row?.postedByCompany).toEqual({
      name: 'Public team',
      websiteUrl: companyWebsiteUrl,
      linkedinUrl: companyLinkedinUrl,
    })
    expect(fromTeamB.row?.postedByCompany?.name).not.toBe(otherTeamName)
    for (const privateKey of [
      'teamId',
      'createdById',
      'ownerId',
      'notes',
      'source',
      'importKey',
      'version',
      'consent',
      'recruiterEmail',
      'status',
    ]) {
      expect(fromTeamB.row).not.toHaveProperty(privateKey)
    }
  })

  it('falls back to the poster email when a public requirement has no recruiter email', async () => {
    const { row } = await getPublicRequirement(ids.noExpiry)
    expect(row?.postedBy).toEqual({
      name: 'Public Owner',
      email: posterEmail,
      linkedinUrl: posterLinkedin,
    })
  })

  it('includes poster and company contact in the list page projection', async () => {
    const page = await listPublicRequirementsPage(
      parsePublicRequirementFilters({ q: tag }),
      1,
      20,
    )
    const row = page.items.find((item) => item.id === ids.future)
    expect(row?.postedBy).toEqual({
      name: 'Public Owner',
      email: preferredEmail,
      linkedinUrl: posterLinkedin,
    })
    expect(row?.postedByCompany).toEqual({
      name: 'Public team',
      websiteUrl: companyWebsiteUrl,
      linkedinUrl: companyLinkedinUrl,
    })
    expect(row).not.toHaveProperty('teamId')
    expect(row).not.toHaveProperty('notes')
  })

  it('defaults a new requirement recruiterEmail to the creating user email', async () => {
    const created = await createRequirementRecord(
      { teamId, userId, role: 'admin' },
      {
        title: tag + ' Default Contact Role',
        clientId,
        source: 'integration-default-contact',
        isPublic: true,
      },
    )
    try {
      expect(created.recruiterEmail).toBe(posterEmail)
      const { row } = await getPublicRequirement(created.id)
      expect(row?.postedBy?.email).toBe(posterEmail)
    } finally {
      await db.delete(requirement).where(eq(requirement.id, created.id))
    }
  })

  it('hides the poster contact when the poster is not a current member of the requirement team', async () => {
    // Poster exists as a user but has no teamMember row for this team (departed):
    // the public detail/list must not advertise them (or the recruiterEmail
    // snapshot) as the contact, mirroring candidates/public.ts.
    const departedId = crypto.randomUUID()
    const departedReqId = crypto.randomUUID()
    const departedEmail = 'departed-' + departedId + '@example.test'
    const departedRecruiterEmail = 'departed-desk-' + departedId + '@example.test'
    const departedTag = 'departed' + departedId.slice(0, 8)
    await db.insert(user).values({
      id: departedId,
      name: 'Departed Poster',
      email: departedEmail,
      linkedin: 'https://www.linkedin.com/in/departed-' + departedId.slice(0, 8),
    })
    try {
      await db.insert(requirement).values({
        id: departedReqId,
        teamId,
        createdById: departedId,
        clientId,
        title: departedTag + ' Departed Poster Role',
        employmentType: 'c2c',
        skills: ['Java'],
        source: 'integration',
        isPublic: true,
        status: 'open',
        recruiterEmail: departedRecruiterEmail,
        publishedAt: new Date(),
        expiresAt: new Date(Date.now() + day),
      })
      const { row } = await getPublicRequirement(departedReqId)
      expect(row?.id).toBe(departedReqId)
      expect(row?.postedBy).toBeNull()
      expect(row?.postedByCompany?.name).toBe('Public team')
      expect(JSON.stringify(row)).not.toContain(departedEmail)
      expect(JSON.stringify(row)).not.toContain(departedRecruiterEmail)
      const page = await listPublicRequirementsPage(
        parsePublicRequirementFilters({ q: departedTag }),
        1,
        20,
      )
      expect(page.items.find((item) => item.id === departedReqId)?.postedBy).toBeNull()
    } finally {
      await db.delete(requirement).where(eq(requirement.id, departedReqId))
      await db.delete(user).where(eq(user.id, departedId))
    }
  })
})

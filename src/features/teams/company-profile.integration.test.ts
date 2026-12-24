import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '@/db'
import { activityEvent, team, teamMember, user } from '@/db/schema'
import { resolveTeamScope, saveCompanyProfileRecord } from './service'

const adminId = crypto.randomUUID()
const recruiterId = crypto.randomUUID()
const otherAdminId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()

const adminScope = { teamId, userId: adminId, role: 'admin' as const }
const otherAdminScope = { teamId: otherTeamId, userId: otherAdminId, role: 'admin' as const }
const PROFILE_ACTIVITY_KIND = 'membership.company_profile_updated'

async function profileActivityFor(someTeamId: string) {
  return db
    .select()
    .from(activityEvent)
    .where(and(eq(activityEvent.teamId, someTeamId), eq(activityEvent.kind, PROFILE_ACTIVITY_KIND)))
}
const recruiterScope = { teamId, userId: recruiterId, role: 'member' as const }

beforeAll(async () => {
  await db.insert(user).values([
    { id: adminId, name: 'Profile Admin', email: 'profile-admin-' + adminId + '@example.test' },
    { id: recruiterId, name: 'Profile Recruiter', email: 'profile-recruiter-' + recruiterId + '@example.test' },
    { id: otherAdminId, name: 'Other Profile Admin', email: 'profile-other-' + otherAdminId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Profile team', createdById: adminId },
    { id: otherTeamId, name: 'Other profile team', createdById: otherAdminId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: adminId, role: 'admin', isDefault: true },
    { teamId, userId: recruiterId, role: 'member', isDefault: true },
    { teamId: otherTeamId, userId: otherAdminId, role: 'admin', isDefault: true },
  ])
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, adminId))
  await db.delete(user).where(eq(user.id, recruiterId))
  await db.delete(user).where(eq(user.id, otherAdminId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('company profile services against PostgreSQL', () => {
  it('resolves a fresh team with an empty profile', async () => {
    const scope = await resolveTeamScope(adminId)
    expect(scope).toMatchObject({
      teamId,
      role: 'admin',
      domain: null,
      websiteUrl: null,
      linkedinUrl: null,
      profileComplete: false,
    })
  })

  it('lets any member complete an empty profile', async () => {
    const saved = await saveCompanyProfileRecord(recruiterScope, {
      websiteUrl: 'https://acme.com',
      linkedinUrl: 'https://www.linkedin.com/company/acme',
    })
    expect(saved.profileComplete).toBe(true)

    const scope = await resolveTeamScope(recruiterId)
    expect(scope.profileComplete).toBe(true)
    expect(scope.websiteUrl).toBe('https://acme.com')
  })

  it('restricts edits to admins once the profile is complete', async () => {
    await expect(
      saveCompanyProfileRecord(recruiterScope, {
        websiteUrl: 'https://acme.com/next',
        linkedinUrl: 'https://www.linkedin.com/company/acme',
      }),
    ).rejects.toThrow(/Only a company admin/i)

    const saved = await saveCompanyProfileRecord(adminScope, {
      websiteUrl: 'https://acme.com/about',
      linkedinUrl: 'https://www.linkedin.com/company/acme',
    })
    expect(saved.websiteUrl).toBe('https://acme.com/about')
  })

  it('never changes another team', async () => {
    await saveCompanyProfileRecord(adminScope, {
      websiteUrl: 'https://acme.com/again',
      linkedinUrl: 'https://www.linkedin.com/company/acme',
    })

    const other = await resolveTeamScope(otherAdminId)
    expect(other.profileComplete).toBe(false)

    const [row] = await db
      .select({ websiteUrl: team.websiteUrl, linkedinUrl: team.linkedinUrl })
      .from(team)
      .where(eq(team.id, otherTeamId))
    expect(row).toEqual({ websiteUrl: null, linkedinUrl: null })
  })

  it('throws when the team does not exist', async () => {
    await expect(
      saveCompanyProfileRecord(
        { teamId: crypto.randomUUID(), userId: adminId, role: 'admin' },
        { websiteUrl: 'https://acme.com', linkedinUrl: 'https://www.linkedin.com/company/acme' },
      ),
    ).rejects.toThrow('Company not found')
  })

  // Audit-event cases run last and use otherTeamId (still profile-less at
  // this point), so first-completion previous hosts are genuinely null.
  it('writes an audit activity on first completion with previous hosts null and completedProfile true', async () => {
    expect(await profileActivityFor(otherTeamId)).toHaveLength(0)

    const saved = await saveCompanyProfileRecord(otherAdminScope, {
      websiteUrl: 'https://acme.com',
      linkedinUrl: 'https://www.linkedin.com/company/acme',
    })
    expect(saved.profileComplete).toBe(true)

    const events = await profileActivityFor(otherTeamId)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      teamId: otherTeamId,
      actorId: otherAdminId,
      createdById: otherAdminId,
      kind: PROFILE_ACTIVITY_KIND,
      summary: 'Updated company profile',
      metadata: {
        websiteHost: 'acme.com',
        linkedinHost: 'www.linkedin.com',
        previousWebsiteHost: null,
        previousLinkedinHost: null,
        completedProfile: true,
      },
    })
  })

  it('writes an audit activity on overwrite with previous hosts and new hosts (hosts only, no full URLs)', async () => {
    const saved = await saveCompanyProfileRecord(otherAdminScope, {
      websiteUrl: 'https://newco.example.org/about',
      linkedinUrl: 'https://linkedin.com/company/newco',
    })
    expect(saved.profileComplete).toBe(true)

    const events = await profileActivityFor(otherTeamId)
    expect(events).toHaveLength(2)
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: otherAdminId,
          metadata: {
            websiteHost: 'newco.example.org',
            linkedinHost: 'linkedin.com',
            previousWebsiteHost: 'acme.com',
            previousLinkedinHost: 'www.linkedin.com',
            completedProfile: true,
          },
        }),
      ]),
    )
    // Hosts only: no path-bearing URL should appear anywhere in metadata.
    for (const event of events) {
      expect(JSON.stringify(event.metadata ?? '')).not.toContain('/company/')
      expect(JSON.stringify(event.metadata ?? '')).not.toContain('/about')
    }
  })

  it('records completedProfile false for a service-level incomplete save (boundary schema requires both fields)', async () => {
    // companyProfileInputSchema requires both URLs, so an incomplete save is
    // only reachable by calling the service directly with an empty value.
    const saved = await saveCompanyProfileRecord(otherAdminScope, {
      websiteUrl: '',
      linkedinUrl: 'https://www.linkedin.com/company/acme',
    })
    expect(saved.profileComplete).toBe(false)

    const events = await profileActivityFor(otherTeamId)
    expect(events).toHaveLength(3)
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metadata: {
            websiteHost: null,
            linkedinHost: 'www.linkedin.com',
            previousWebsiteHost: 'newco.example.org',
            previousLinkedinHost: 'linkedin.com',
            completedProfile: false,
          },
        }),
      ]),
    )
  })
})

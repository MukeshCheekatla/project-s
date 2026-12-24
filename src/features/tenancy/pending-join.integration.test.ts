import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'

import { db } from '@/db'
import { team, teamMember, user } from '@/db/schema'
import {
  ensureFirstCompanyMembership,
  getPendingCompanyForUser,
} from './company-signup'

const createdUserIds: string[] = []

async function makeUser(
  productRole: 'bsr' | 'tr' | null,
  opts?: { emailVerified?: boolean; domain?: string; email?: string },
) {
  const id = crypto.randomUUID()
  const domain = opts?.domain ?? 'domain-' + id.slice(0, 8) + '.test'
  const email = opts?.email ?? 'signup-' + id.slice(0, 8) + '@' + domain
  await db.insert(user).values({
    id,
    name: 'Pending Join',
    email,
    productRole,
    emailVerified: opts?.emailVerified ?? false,
  })
  createdUserIds.push(id)
  return { id, email }
}

async function completeCompanyProfile(teamId: string) {
  await db
    .update(team)
    .set({
      websiteUrl: 'https://example.com',
      linkedinUrl: 'https://www.linkedin.com/company/example',
    })
    .where(eq(team.id, teamId))
}

async function membershipsFor(userId: string) {
  return db
    .select({ teamId: teamMember.teamId, role: teamMember.role })
    .from(teamMember)
    .where(eq(teamMember.userId, userId))
}

afterEach(async () => {
  for (const id of createdUserIds.splice(0)) {
    await db.delete(user).where(eq(user.id, id))
  }
})

describe('getPendingCompanyForUser', () => {
  it('returns the pending join for an unverified signup at a completed company', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    const company = await ensureFirstCompanyMembership({ ...owner, emailVerified: true })
    await completeCompanyProfile(company.teamId)

    const pending = await makeUser('tr', { domain: owner.email.split('@')[1] })
    await ensureFirstCompanyMembership({ ...pending, emailVerified: false })
    expect(await membershipsFor(pending.id)).toHaveLength(0)

    await expect(getPendingCompanyForUser(pending.id)).resolves.toEqual({
      companyName: company.name,
      domain: owner.email.split('@')[1],
      profileComplete: true,
      emailVerified: false,
      email: pending.email,
      pendingOwner: false,
    })
  })

  it('returns the pending owner for the creator of an incomplete-profile company', async () => {
    const creator = await makeUser('bsr', { emailVerified: false })
    const company = await ensureFirstCompanyMembership({ ...creator, emailVerified: false })
    expect(await membershipsFor(creator.id)).toHaveLength(0)

    await expect(getPendingCompanyForUser(creator.id)).resolves.toEqual({
      companyName: company.name,
      domain: creator.email.split('@')[1],
      profileComplete: false,
      emailVerified: false,
      email: creator.email,
      pendingOwner: true,
    })
  })

  it('returns null once the user is already a member of the domain company', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    const company = await ensureFirstCompanyMembership({ ...owner, emailVerified: true })
    await completeCompanyProfile(company.teamId)

    const member = await makeUser('tr', { domain: owner.email.split('@')[1] })
    await ensureFirstCompanyMembership({ ...member, emailVerified: false })
    // Membership present while still unverified: the membership guard wins.
    await db.insert(teamMember).values({
      teamId: company.teamId,
      userId: member.id,
      role: 'member',
      isDefault: true,
    })

    await expect(getPendingCompanyForUser(member.id)).resolves.toBeNull()
  })

  it('returns null for a verified non-member (contract: pending means unverified)', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    const company = await ensureFirstCompanyMembership({ ...owner, emailVerified: true })
    await completeCompanyProfile(company.teamId)

    const verified = await makeUser('tr', { domain: owner.email.split('@')[1] })
    await ensureFirstCompanyMembership({ ...verified, emailVerified: false })
    // Flip verified without the join hook: no membership, still not pending.
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, verified.id))

    await expect(getPendingCompanyForUser(verified.id)).resolves.toBeNull()
  })

  it('returns null while the existing company profile is incomplete', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    await ensureFirstCompanyMembership({ ...owner, emailVerified: true })

    const pending = await makeUser('tr', { domain: owner.email.split('@')[1] })

    await expect(getPendingCompanyForUser(pending.id)).resolves.toBeNull()
  })

  it('returns null when no company exists for the domain', async () => {
    const lone = await makeUser('bsr')

    await expect(getPendingCompanyForUser(lone.id)).resolves.toBeNull()
  })

  it('returns null for an unknown user and for a personal-mailbox account', async () => {
    await expect(getPendingCompanyForUser(crypto.randomUUID())).resolves.toBeNull()

    const personal = await makeUser('bsr', {
      email: 'pending-' + crypto.randomUUID().slice(0, 8) + '@gmail.com',
    })

    await expect(getPendingCompanyForUser(personal.id)).resolves.toBeNull()
  })
})
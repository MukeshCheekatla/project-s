import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'

import { db } from '@/db'
import { team, teamMember, user } from '@/db/schema'
import { bearerHeaders, resolveMcpActor } from '@/mcp/auth'
import { issueFirstCompanyToken } from '@/mcp/signup-token'
import {
  addCompanyDomainRecord,
  createCompanyMemberRecord,
  removeCompanyDomainRecord,
  resolveTeamScope,
} from '@/features/teams/server'
import {
  EXISTING_WORKSPACE_MESSAGE,
  assertCompanySignupAllowed,
  ensureFirstCompanyMembership,
  getPendingCompanyForUser,
  joinExistingCompanyOnEmailVerified,
  reconcileVerifiedCompanyMembership,
  resolveTeamIdForEmailDomain,
} from './company-signup'

const createdUserIds: string[] = []

async function makeUser(
  productRole: 'bsr' | 'tr' | null,
  opts?: { emailVerified?: boolean; domain?: string },
) {
  const id = crypto.randomUUID()
  const domain = opts?.domain ?? 'domain-' + id.slice(0, 8) + '.test'
  const email = 'signup-' + id.slice(0, 8) + '@' + domain
  await db.insert(user).values({ id, name: 'Company Signup', email, productRole, emailVerified: opts?.emailVerified ?? false })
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
    .select({ teamId: teamMember.teamId, role: teamMember.role, isDefault: teamMember.isDefault })
    .from(teamMember)
    .where(eq(teamMember.userId, userId))
}

afterEach(async () => {
  for (const id of createdUserIds.splice(0)) {
    await db.delete(user).where(eq(user.id, id))
  }
})

async function makeVerifiedOwner() {
  const owner = await makeUser('bsr', { emailVerified: true })
  const company = await ensureFirstCompanyMembership({ ...owner, emailVerified: true })
  return { owner, company }
}

describe('company signup', () => {
  it('joins the domain company as its owner and issues a scoped first token', async () => {
    const account = await makeUser('bsr', { emailVerified: true })
    const company = await ensureFirstCompanyMembership({ ...account, emailVerified: true })

    const [companyRow] = await db
      .select({ domain: team.domain })
      .from(team)
      .where(eq(team.id, company.teamId))
    expect(companyRow?.domain).toBe(account.email.split('@')[1])

    const token = await issueFirstCompanyToken(account.id)

    const [membership] = await db
      .select({ role: teamMember.role })
      .from(teamMember)
      .where(eq(teamMember.userId, account.id))
    expect(membership?.role).toBe('owner')
    expect(token.role).toBe('bsr')

    const actor = await resolveMcpActor(bearerHeaders(token.token))
    expect(actor.teamId).toBe(company.teamId)
    expect(actor.role).toBe('bsr')
  })

  it('issues an employer (both-desks) first token when the account has no desk', async () => {
    const account = await makeUser(null, { emailVerified: true })
    await ensureFirstCompanyMembership({ ...account, emailVerified: true })

    const token = await issueFirstCompanyToken(account.id)
    expect(token.role).toBe('employer')
    expect(token.token).toMatch(/^projects_/)
  })

  it('lets a verified second signup join the completed company as a member, never owner', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    const company = await ensureFirstCompanyMembership({ ...owner, emailVerified: true })
    await completeCompanyProfile(company.teamId)

    const second = await makeUser('tr', { emailVerified: true, domain: owner.email.split('@')[1] })
    const joined = await ensureFirstCompanyMembership({ ...second, emailVerified: true })

    expect(joined.teamId).toBe(company.teamId)
    expect(joined.name).toBe(company.name)

    const memberships = await membershipsFor(second.id)
    expect(memberships).toHaveLength(1)
    expect(memberships[0]?.role).toBe('member')
    expect(memberships[0]?.teamId).toBe(company.teamId)
    expect(memberships[0]?.isDefault).toBe(true)

    const [ownerMembership] = await membershipsFor(owner.id)
    expect(ownerMembership?.role).toBe('owner')
  })

  it('refuses signup while the existing company profile is incomplete, allows it once complete', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    const company = await ensureFirstCompanyMembership({ ...owner, emailVerified: true })
    const candidate = 'second@' + owner.email.split('@')[1]

    await expect(assertCompanySignupAllowed(candidate)).rejects.toThrow(
      EXISTING_WORKSPACE_MESSAGE,
    )

    await completeCompanyProfile(company.teamId)

    await expect(assertCompanySignupAllowed(candidate)).resolves.toMatchObject({
      teamId: company.teamId,
    })
  })

  it('keeps an unverified auto-join signup without membership and does not delete the account', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    const company = await ensureFirstCompanyMembership({ ...owner, emailVerified: true })
    await completeCompanyProfile(company.teamId)

    const pending = await makeUser('tr', { domain: owner.email.split('@')[1] })
    const result = await ensureFirstCompanyMembership({ ...pending, emailVerified: false })

    expect(result.teamId).toBe(company.teamId)
    expect(await membershipsFor(pending.id)).toHaveLength(0)

    const [account] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, pending.id))
    expect(account?.id).toBe(pending.id)
  })

  it('inserts the member membership on the verification path once the mailbox is verified', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    const company = await ensureFirstCompanyMembership({ ...owner, emailVerified: true })
    await completeCompanyProfile(company.teamId)

    const pending = await makeUser('bsr', { domain: owner.email.split('@')[1] })
    await ensureFirstCompanyMembership({ ...pending, emailVerified: false })
    expect(await membershipsFor(pending.id)).toHaveLength(0)

    // Hook path before the verified flip lands: still a no-op.
    await expect(joinExistingCompanyOnEmailVerified(pending)).resolves.toBeNull()
    expect(await membershipsFor(pending.id)).toHaveLength(0)

    // Simulate the verification click: Better Auth flips emailVerified,
    // then calls afterEmailVerification (joinExistingCompanyOnEmailVerified).
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, pending.id))
    const joined = await joinExistingCompanyOnEmailVerified(pending)

    expect(joined?.teamId).toBe(company.teamId)
    const memberships = await membershipsFor(pending.id)
    expect(memberships).toHaveLength(1)
    expect(memberships[0]?.role).toBe('member')
    expect(memberships[0]?.teamId).toBe(company.teamId)
    expect(memberships[0]?.isDefault).toBe(true)
  })

  it('deletes a just-created signup that lost the first-signup race (incomplete team)', async () => {
    const owner = await makeUser('bsr', { emailVerified: true })
    await ensureFirstCompanyMembership({ ...owner, emailVerified: true })

    const loser = await makeUser('tr', { domain: owner.email.split('@')[1] })
    await expect(ensureFirstCompanyMembership(loser)).rejects.toThrow(
      EXISTING_WORKSPACE_MESSAGE,
    )

    const [account] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, loser.id))
    expect(account).toBeUndefined()
  })
  it('creates the team without membership for an unverified first signup, then grants owner on verification', async () => {
    const claimer = await makeUser('bsr')
    const result = await ensureFirstCompanyMembership({ ...claimer, emailVerified: false })

    expect(result.pendingOwner).toBe(true)
    expect(await membershipsFor(claimer.id)).toHaveLength(0)

    const [teamRow] = await db.select({ domain: team.domain }).from(team).where(eq(team.id, result.teamId))
    expect(teamRow?.domain).toBe(claimer.email.split('@')[1])

    await db.update(user).set({ emailVerified: true }).where(eq(user.id, claimer.id))
    const joined = await joinExistingCompanyOnEmailVerified(claimer)

    expect(joined?.teamId).toBe(result.teamId)
    const memberships = await membershipsFor(claimer.id)
    expect(memberships).toHaveLength(1)
    expect(memberships[0]?.role).toBe('owner')
    expect(memberships[0]?.isDefault).toBe(true)
  })

  it('allows a second unverified signup while the first is only a pending owner', async () => {
    const first = await makeUser('bsr')
    const company = await ensureFirstCompanyMembership({ ...first, emailVerified: false })
    expect(company.pendingOwner).toBe(true)

    const second = await makeUser('tr', { domain: first.email.split('@')[1] })
    await expect(assertCompanySignupAllowed(second.email)).resolves.toMatchObject({
      teamId: company.teamId,
    })

    const result = await ensureFirstCompanyMembership({ ...second, emailVerified: false })
    expect(result.pendingOwner).toBe(true)
    expect(await membershipsFor(second.id)).toHaveLength(0)

    const [account] = await db.select({ id: user.id }).from(user).where(eq(user.id, second.id))
    expect(account?.id).toBe(second.id)
  })

  it('lets the second claimer become owner by verifying first; the first claimer then no-ops', async () => {
    const first = await makeUser('bsr')
    await ensureFirstCompanyMembership({ ...first, emailVerified: false })

    const second = await makeUser('tr', { domain: first.email.split('@')[1] })
    await ensureFirstCompanyMembership({ ...second, emailVerified: false })
    expect(await membershipsFor(second.id)).toHaveLength(0)

    await db.update(user).set({ emailVerified: true }).where(eq(user.id, second.id))
    const joined = await joinExistingCompanyOnEmailVerified(second)
    expect(joined?.teamId).toBeTruthy()
    const secondMemberships = await membershipsFor(second.id)
    expect(secondMemberships[0]?.role).toBe('owner')

    await db.update(user).set({ emailVerified: true }).where(eq(user.id, first.id))
    await expect(joinExistingCompanyOnEmailVerified(first)).resolves.toBeNull()
    expect(await membershipsFor(first.id)).toHaveLength(0)

    const [firstAccount] = await db.select({ id: user.id }).from(user).where(eq(user.id, first.id))
    expect(firstAccount?.id).toBe(first.id)
  })

  it('resolves an alias domain to the company for signup, pending state, scope domains, and member creation', async () => {
    const { owner, company } = await makeVerifiedOwner()
    await completeCompanyProfile(company.teamId)
    const primary = owner.email.split('@')[1] as string

    const scope = await resolveTeamScope(owner.id)
    expect(scope.domains).toEqual([primary])

    const alias = 'alias-' + crypto.randomUUID().slice(0, 8) + '.test'
    await addCompanyDomainRecord(scope, { domain: alias })

    await expect(resolveTeamIdForEmailDomain(alias)).resolves.toBe(company.teamId)
    expect((await resolveTeamScope(owner.id)).domains).toEqual([primary, alias])

    const created = await createCompanyMemberRecord(scope, {
      name: 'Alias Member',
      email: 'member@' + alias,
      password: 'Password123!',
      productRole: 'tr',
    })
    createdUserIds.push(created.userId)
    const createdMemberships = await membershipsFor(created.userId)
    expect(createdMemberships[0]?.role).toBe('member')
    expect(createdMemberships[0]?.teamId).toBe(company.teamId)

    const joiner = await makeUser('tr', { emailVerified: true, domain: alias })
    await expect(assertCompanySignupAllowed(joiner.email)).resolves.toMatchObject({
      teamId: company.teamId,
    })
    const joined = await ensureFirstCompanyMembership({ ...joiner, emailVerified: true })
    expect(joined.teamId).toBe(company.teamId)
    expect((await membershipsFor(joiner.id))[0]?.role).toBe('member')

    const pending = await makeUser('bsr', { domain: alias })
    await ensureFirstCompanyMembership({ ...pending, emailVerified: false })
    expect(await membershipsFor(pending.id)).toHaveLength(0)
    await expect(getPendingCompanyForUser(pending.id)).resolves.toEqual({
      companyName: company.name,
      domain: alias,
      profileComplete: true,
      emailVerified: false,
      email: pending.email,
      pendingOwner: false,
    })
  })

  it('rejects taken, own, and free-provider alias domains, non-admin adds, and primary removal', async () => {
    const { owner, company } = await makeVerifiedOwner()
    const primary = owner.email.split('@')[1] as string
    const scope = await resolveTeamScope(owner.id)

    const alias = 'taken-' + crypto.randomUUID().slice(0, 8) + '.test'
    await addCompanyDomainRecord(scope, { domain: alias })

    await expect(addCompanyDomainRecord(scope, { domain: alias })).rejects.toThrow(
      /already belongs to this company/,
    )
    await expect(addCompanyDomainRecord(scope, { domain: primary })).rejects.toThrow(
      /primary email domain/,
    )
    await expect(addCompanyDomainRecord(scope, { domain: 'gmail.com' })).rejects.toThrow(
      /personal mailbox/,
    )

    const other = await makeVerifiedOwner()
    const otherScope = await resolveTeamScope(other.owner.id)
    await expect(addCompanyDomainRecord(otherScope, { domain: alias })).rejects.toThrow(
      /another company/,
    )
    await expect(addCompanyDomainRecord(otherScope, { domain: primary })).rejects.toThrow(
      /another company/,
    )

    const memberScope = { teamId: company.teamId, userId: owner.id, role: 'member' as const }
    await expect(
      addCompanyDomainRecord(memberScope, {
        domain: 'sneaky-' + crypto.randomUUID().slice(0, 8) + '.test',
      }),
    ).rejects.toThrow(/admin/)

    await expect(removeCompanyDomainRecord(scope, { domain: primary })).rejects.toThrow(
      /primary domain/,
    )

    await removeCompanyDomainRecord(scope, { domain: alias })
    await expect(resolveTeamIdForEmailDomain(alias)).resolves.toBeNull()
    await expect(removeCompanyDomainRecord(scope, { domain: alias })).rejects.toThrow(/not an alias/)
  })
})

describe('reconcileVerifiedCompanyMembership (verified but membership-less)', () => {
  it('inserts a member for a verified non-member of a completed company; resolveTeamScope then returns the member scope', async () => {
    const { owner, company } = await makeVerifiedOwner()
    await completeCompanyProfile(company.teamId)

    // Verified after the flip but the one-shot auto-join insert never landed.
    const stuck = await makeUser('tr', { domain: owner.email.split('@')[1] })
    await ensureFirstCompanyMembership({ ...stuck, emailVerified: false })
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, stuck.id))
    expect(await membershipsFor(stuck.id)).toHaveLength(0)

    await expect(reconcileVerifiedCompanyMembership(stuck.id)).resolves.toBe(true)
    const memberships = await membershipsFor(stuck.id)
    expect(memberships).toHaveLength(1)
    expect(memberships[0]).toMatchObject({ teamId: company.teamId, role: 'member', isDefault: true })

    const scope = await resolveTeamScope(stuck.id)
    expect(scope).toMatchObject({ teamId: company.teamId, userId: stuck.id, role: 'member' })
  })

  it('inserts the owner for a verified claimer when the profile is incomplete and no owner exists yet', async () => {
    const claimer = await makeUser('bsr')
    const company = await ensureFirstCompanyMembership({ ...claimer, emailVerified: false })
    expect(company.pendingOwner).toBe(true)
    expect(await membershipsFor(claimer.id)).toHaveLength(0)

    await db.update(user).set({ emailVerified: true }).where(eq(user.id, claimer.id))
    await expect(reconcileVerifiedCompanyMembership(claimer.id)).resolves.toBe(true)

    const memberships = await membershipsFor(claimer.id)
    expect(memberships).toHaveLength(1)
    expect(memberships[0]).toMatchObject({ teamId: company.teamId, role: 'owner', isDefault: true })
  })

  it('no-ops when the profile is incomplete and an owner already exists; resolveTeamScope still throws', async () => {
    const { owner } = await makeVerifiedOwner()
    // Profile deliberately left incomplete: the owner membership exists.

    const stuck = await makeUser('tr', { domain: owner.email.split('@')[1] })
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, stuck.id))
    expect(await membershipsFor(stuck.id)).toHaveLength(0)

    await expect(reconcileVerifiedCompanyMembership(stuck.id)).resolves.toBe(false)
    expect(await membershipsFor(stuck.id)).toHaveLength(0)
    await expect(resolveTeamScope(stuck.id)).rejects.toThrow(/No company membership found/)
  })

  it('no-ops for an unverified account and for an unknown user', async () => {
    const { owner, company } = await makeVerifiedOwner()
    await completeCompanyProfile(company.teamId)

    const pending = await makeUser('tr', { domain: owner.email.split('@')[1] })
    await ensureFirstCompanyMembership({ ...pending, emailVerified: false })
    expect(await membershipsFor(pending.id)).toHaveLength(0)

    await expect(reconcileVerifiedCompanyMembership(pending.id)).resolves.toBe(false)
    expect(await membershipsFor(pending.id)).toHaveLength(0)
    await expect(reconcileVerifiedCompanyMembership(crypto.randomUUID())).resolves.toBe(false)
  })

  it('no-ops when already a member, without duplicating the membership', async () => {
    const { owner } = await makeVerifiedOwner()
    expect(await membershipsFor(owner.id)).toHaveLength(1)

    await expect(reconcileVerifiedCompanyMembership(owner.id)).resolves.toBe(false)
    expect(await membershipsFor(owner.id)).toHaveLength(1)
  })

  it('lets resolveTeamScope succeed via reconcile when verification flipped but the auto-join insert was skipped', async () => {
    const { owner, company } = await makeVerifiedOwner()
    await completeCompanyProfile(company.teamId)
    const domain = owner.email.split('@')[1] as string

    const stuck = await makeUser('tr', { domain })
    await ensureFirstCompanyMembership({ ...stuck, emailVerified: false })
    // Flip verified WITHOUT joinExistingCompanyOnEmailVerified (lost insert).
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, stuck.id))
    expect(await membershipsFor(stuck.id)).toHaveLength(0)

    const scope = await resolveTeamScope(stuck.id)
    expect(scope).toMatchObject({ teamId: company.teamId, userId: stuck.id, role: 'member' })
    expect(scope.domains).toEqual([domain])
    expect(await membershipsFor(stuck.id)).toHaveLength(1)
  })
})
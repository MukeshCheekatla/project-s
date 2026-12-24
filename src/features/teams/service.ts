import { createHash, randomBytes } from 'node:crypto'

import { hashPassword } from 'better-auth/crypto'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'

import { db } from '../../db'
import { account, candidate, mcpToken, team, teamDomain, teamJoinRequest, teamMember, user } from '../../db/schema'
import { appendActivity } from '../activity/server'
import { assertCompanyEmail, normalizeEmail } from '../tenancy'
import { reconcileVerifiedCompanyMembership, resolveTeamIdForEmailDomain } from '../tenancy/server'
import { isCompanyProfileComplete } from './company-profile'

export type TeamRole = 'owner' | 'admin' | 'member'

/** Everything a service needs to authorize and attribute a write. `teamId` is never client supplied. */
export type TeamScope = {
  teamId: string
  userId: string
  role: TeamRole
}

export type CompanySummary = {
  id: string
  name: string
  role: TeamRole
  isDefault: boolean
}

export type TeamMemberSummary = {
  userId: string
  name: string
  email: string
  role: TeamRole
  productRole: string | null
  isCreator: boolean
  joinedAt: Date
  assignedConsultants: number
  openSubmissions: number
}

export async function makeDefault(userId: string, teamId: string) {
  await db.transaction(async (tx) => {
    await tx.update(teamMember).set({ isDefault: false }).where(eq(teamMember.userId, userId))
    await tx
      .update(teamMember)
      .set({ isDefault: true })
      .where(and(eq(teamMember.userId, userId), eq(teamMember.teamId, teamId)))
  })
}

/** A resolved membership plus the shared company profile fields every route may read. */
export type ResolvedTeamScope = TeamScope & {
  teamName: string
  domain: string | null
  /** Primary domain first, then alias domains. Optional so scope fixtures stay valid. */
  domains?: string[]
  websiteUrl: string | null
  linkedinUrl: string | null
  profileComplete: boolean
  /** Platform review state: pending companies have no workspace access until verified. */
  teamStatus?: 'pending' | 'verified' | 'suspended'
}

const teamScopeSelect = {
  teamId: teamMember.teamId,
  role: teamMember.role,
  teamName: team.name,
  domain: team.domain,
  websiteUrl: team.websiteUrl,
  linkedinUrl: team.linkedinUrl,
  status: team.status,
}

function toResolvedScope(
  userId: string,
  row: {
    teamId: string
    role: TeamRole
    teamName: string
    domain: string | null
    websiteUrl: string | null
    linkedinUrl: string | null
    status: 'pending' | 'verified' | 'suspended'
  },
  domains?: string[],
): ResolvedTeamScope {
  return {
    teamId: row.teamId,
    userId,
    role: row.role,
    teamName: row.teamName,
    domain: row.domain,
    ...(domains ? { domains } : {}),
    websiteUrl: row.websiteUrl,
    linkedinUrl: row.linkedinUrl,
    profileComplete: isCompanyProfileComplete(row),
    teamStatus: row.status,
  }
}

/** Primary domain first, then this team's alias domains in creation order. */
async function domainsForTeam(teamId: string, primary: string | null): Promise<string[]> {
  const aliases = await db
    .select({ domain: teamDomain.domain })
    .from(teamDomain)
    .where(eq(teamDomain.teamId, teamId))
    .orderBy(asc(teamDomain.createdAt))
  const aliasDomains = aliases.map((row) => row.domain).filter((domain) => domain !== primary)
  return primary ? [primary, ...aliasDomains] : aliasDomains
}

/**
 * Resolve the company the user belongs to. Membership is created only by company
 * signup (`ensureFirstCompanyMembership`); this function never creates a team.
 * On a no-membership miss it once reconciles a verified account whose one-shot
 * auto-join insert was lost (membership only, never a team) and retries once.
 */
export async function resolveTeamScope(userId: string): Promise<ResolvedTeamScope> {
  const [active] = await db
    .select(teamScopeSelect)
    .from(teamMember)
    .innerJoin(team, eq(team.id, teamMember.teamId))
    .where(and(eq(teamMember.userId, userId), eq(teamMember.isDefault, true)))
    .limit(1)

  if (active) {
    return toResolvedScope(userId, active, await domainsForTeam(active.teamId, active.domain))
  }

  const oldestMembership = async () => {
    const [row] = await db
      .select(teamScopeSelect)
      .from(teamMember)
      .innerJoin(team, eq(team.id, teamMember.teamId))
      .where(eq(teamMember.userId, userId))
      .orderBy(asc(teamMember.joinedAt))
      .limit(1)
    return row
  }

  let fallback = await oldestMembership()

  if (!fallback) {
    // Verified auto-join fires once (afterEmailVerification); if that insert
    // was lost the account is verified but membership-less. Reconcile once
    // and retry the lookup once — never a loop.
    const reconciled = await reconcileVerifiedCompanyMembership(userId).catch(() => false)
    if (reconciled) fallback = await oldestMembership()
  }

  if (!fallback) {
    throw new Error('No company membership found. Sign up again with your company email.')
  }

  await makeDefault(userId, fallback.teamId)
  return toResolvedScope(userId, fallback, await domainsForTeam(fallback.teamId, fallback.domain))
}

export async function requireMember(scope: TeamScope, userId: string) {
  const [member] = await db
    .select({ userId: teamMember.userId, role: teamMember.role, name: user.name, productRole: user.productRole })
    .from(teamMember)
    .innerJoin(user, eq(user.id, teamMember.userId))
    .where(and(eq(teamMember.teamId, scope.teamId), eq(teamMember.userId, userId)))
  if (!member) throw new Error('That person is not a member of this company')
  return member
}

/** Organizational control: owner and admin. Daily recruiting work needs only membership. */
export function requireAdmin(scope: TeamScope) {
  if (scope.role !== 'owner' && scope.role !== 'admin') {
    throw new Error('Only a company admin or the owner can do that')
  }
}

/** Owner-only powers: promote/demote admins, transfer ownership, delete the company. */
export function requireOwner(scope: TeamScope) {
  if (scope.role !== 'owner') {
    throw new Error('Only the company owner can do that')
  }
}

export type TeamJoinRequestSummary = {
  id: string
  userId: string
  name: string
  email: string
  createdAt: Date
}

/** Owner/admin queue of verified company-domain signups waiting for approval. */
export async function listJoinRequestsRecord(scope: TeamScope): Promise<TeamJoinRequestSummary[]> {
  requireAdmin(scope)
  const rows = await db
    .select({
      id: teamJoinRequest.id,
      userId: teamJoinRequest.userId,
      name: user.name,
      email: user.email,
      createdAt: teamJoinRequest.createdAt,
    })
    .from(teamJoinRequest)
    .innerJoin(user, eq(user.id, teamJoinRequest.userId))
    .where(and(eq(teamJoinRequest.teamId, scope.teamId), eq(teamJoinRequest.status, 'pending')))
    .orderBy(asc(teamJoinRequest.createdAt))
  return rows
}

/** Approve a pending join request: adds membership (never owner/admin) and marks it approved. */
export async function approveJoinRequestRecord(scope: TeamScope, input: { id: string }) {
  requireAdmin(scope)
  return db.transaction(async (tx) => {
    const [request] = await tx
      .update(teamJoinRequest)
      .set({ status: 'approved', decidedById: scope.userId, decidedAt: new Date() })
      .where(
        and(
          eq(teamJoinRequest.id, input.id),
          eq(teamJoinRequest.teamId, scope.teamId),
          eq(teamJoinRequest.status, 'pending'),
        ),
      )
      .returning({ userId: teamJoinRequest.userId })
    if (!request) throw new Error('Join request not found')

    const [existingDefault] = await tx
      .select({ teamId: teamMember.teamId })
      .from(teamMember)
      .where(and(eq(teamMember.userId, request.userId), eq(teamMember.isDefault, true)))
      .limit(1)
    await tx
      .insert(teamMember)
      .values({
        teamId: scope.teamId,
        userId: request.userId,
        role: 'member',
        isDefault: !existingDefault,
      })
      .onConflictDoNothing()
    await appendActivity(scope, {
      kind: 'member.joined',
      summary: 'Approved a company join request',
      metadata: { userId: request.userId },
    }, tx)
    return { id: input.id, userId: request.userId }
  })
}

/** Reject a pending join request. The account stays, but gets no membership. */
export async function rejectJoinRequestRecord(scope: TeamScope, input: { id: string }) {
  requireAdmin(scope)
  const [row] = await db
    .update(teamJoinRequest)
    .set({ status: 'rejected', decidedById: scope.userId, decidedAt: new Date() })
    .where(
      and(
        eq(teamJoinRequest.id, input.id),
        eq(teamJoinRequest.teamId, scope.teamId),
        eq(teamJoinRequest.status, 'pending'),
      ),
    )
    .returning({ id: teamJoinRequest.id })
  if (!row) throw new Error('Join request not found')
  return { id: row.id }
}

/** Companies this account belongs to. Domain signup makes this exactly one. */
export async function listTeamsForUser(userId: string): Promise<CompanySummary[]> {
  return db
    .select({
      id: team.id,
      name: team.name,
      role: teamMember.role,
      isDefault: teamMember.isDefault,
    })
    .from(teamMember)
    .innerJoin(team, eq(team.id, teamMember.teamId))
    .where(eq(teamMember.userId, userId))
    .orderBy(asc(teamMember.joinedAt))
}

export async function listTeamMembers(scope: TeamScope): Promise<TeamMemberSummary[]> {
  const rows = await db
    .select({
      userId: teamMember.userId,
      name: user.name,
      email: user.email,
      role: teamMember.role,
      productRole: user.productRole,
      isCreator: sql<boolean>`(${teamMember.userId} = (select "createdById" from "team" where "team"."id" = ${teamMember.teamId}))`,
      joinedAt: teamMember.joinedAt,
      assignedConsultants: sql<number>`(
        select count(*) from "candidate"
        where "candidate"."assignedToId" = ${teamMember.userId}
          and "candidate"."teamId" = ${scope.teamId}
      )`,
      openSubmissions: sql<number>`(
        select count(*) from "submission"
        where "submission"."teamId" = ${scope.teamId}
          and "submission"."status" in ('submitted', 'reviewing', 'interview')
          and (
            "submission"."recruiterId" = ${teamMember.userId}
            -- Rows recorded before recruiter ids were stored keep only the name snapshot.
            or (
              "submission"."recruiterId" is null
              and lower(trim("submission"."recruiterName")) = lower(trim(${user.name}))
            )
          )
      )`,
    })
    .from(teamMember)
    .innerJoin(user, eq(user.id, teamMember.userId))
    .where(eq(teamMember.teamId, scope.teamId))
    .orderBy(asc(teamMember.joinedAt))

  return rows.map((row) => ({
    ...row,
    assignedConsultants: Number(row.assignedConsultants),
    openSubmissions: Number(row.openSubmissions),
  }))
}

/** Create a team with the caller as its owner; becomes their default team. User-scoped: no current team yet. */
export async function createTeamRecord(userId: string, input: { name: string }) {
  const name = input.name.trim()
  if (!name || name.length > 80) throw new Error('Team name must be 1–80 characters')
  const teamId = crypto.randomUUID()
  await db.transaction(async (tx) => {
    // One default team per user (partial unique index): clear the old default
    // before inserting the new membership as default, atomically.
    await tx.update(teamMember).set({ isDefault: false }).where(eq(teamMember.userId, userId))
    await tx.insert(team).values({ id: teamId, name, createdById: userId })
    await tx.insert(teamMember).values({ teamId, userId, role: 'owner', isDefault: true })
  })
  await makeDefault(userId, teamId)
  return { id: teamId, name }
}

/** Rename the caller's current team. Owner/admin only. */
export async function renameTeamRecord(scope: TeamScope, input: { name: string }) {
  requireAdmin(scope)
  const name = input.name.trim()
  if (!name || name.length > 80) throw new Error('Team name must be 1–80 characters')
  const [row] = await db
    .update(team)
    .set({ name, updatedAt: new Date() })
    .where(eq(team.id, scope.teamId))
    .returning()
  return row
}

/** Hostname for an audit-metadata field; null when unset or unparseable. */
function urlHost(value: string | null): string | null {
  if (!value) return null
  try {
    return new URL(value).hostname || null
  } catch {
    return null
  }
}

/**
 * Save the shared company profile. The first completion is open to any member
 * (bootstrap); editing an already-complete profile is admin-only (O6). Every
 * save appends a membership.company_profile_updated activity (hosts only, no
 * full URLs) in the same transaction as the update.
 */
export async function saveCompanyProfileRecord(
  scope: TeamScope,
  input: { websiteUrl: string; linkedinUrl: string },
) {
  const [current] = await db
    .select({ websiteUrl: team.websiteUrl, linkedinUrl: team.linkedinUrl })
    .from(team)
    .where(eq(team.id, scope.teamId))
    .limit(1)
  if (!current) throw new Error('Company not found')

  if (isCompanyProfileComplete(current)) requireAdmin(scope)

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(team)
      .set({
        websiteUrl: input.websiteUrl,
        linkedinUrl: input.linkedinUrl,
        updatedAt: new Date(),
      })
      .where(eq(team.id, scope.teamId))
      .returning({ domain: team.domain, websiteUrl: team.websiteUrl, linkedinUrl: team.linkedinUrl })
    if (!row) throw new Error('Company not found')

    await appendActivity(
      scope,
      {
        kind: 'membership.company_profile_updated',
        summary: 'Updated company profile',
        metadata: {
          websiteHost: urlHost(row.websiteUrl),
          linkedinHost: urlHost(row.linkedinUrl),
          previousWebsiteHost: urlHost(current.websiteUrl),
          previousLinkedinHost: urlHost(current.linkedinUrl),
          completedProfile: isCompanyProfileComplete(row),
        },
      },
      tx,
    )

    return { ...row, profileComplete: isCompanyProfileComplete(row) }
  })
}

/** Make one of the caller's teams the default (active) team. User-scoped: acts on the caller's memberships. */
export async function switchTeamRecord(userId: string, input: { teamId: string }) {
  const [member] = await db
    .select({ userId: teamMember.userId })
    .from(teamMember)
    .where(and(eq(teamMember.teamId, input.teamId), eq(teamMember.userId, userId)))
    .limit(1)
  if (!member) throw new Error('You are not a member of that team')
  await makeDefault(userId, input.teamId)
  return { teamId: input.teamId }
}

/**
 * Promote or demote an admin. Owner only: this is the company's organizational
 * control. The owner role itself never changes here; use transferOwnershipRecord.
 */
export async function updateMemberRoleRecord(
  scope: TeamScope,
  input: { userId: string; role: 'admin' | 'member' },
) {
  requireOwner(scope)
  if (input.userId === scope.userId) throw new Error('You cannot change your own role')
  const member = await requireMember(scope, input.userId)
  if (member.role === 'owner') throw new Error('The owner role changes only by transferring ownership')

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(teamMember)
      .set({ role: input.role })
      .where(and(eq(teamMember.teamId, scope.teamId), eq(teamMember.userId, member.userId)))
      .returning()
    await appendActivity(
      scope,
      {
        kind: 'membership.role_changed',
        summary: `Changed ${member.name}'s role from ${member.role} to ${input.role}`,
        metadata: { userId: member.userId, from: member.role, to: input.role },
      },
      tx,
    )
    return row
  })
}

/**
 * Assign a member's desk (their productRole): Bench Sales ('bsr'), Technical
 * Recruiting ('tr'), or null for an employer on every desk. Admin/owner only;
 * nobody changes their own desk here. The owner member row keeps its role
 * powers untouched - desk is orthogonal to membership role.
 */
export async function updateMemberDeskRecord(
  scope: TeamScope,
  input: { userId: string; desk: 'bsr' | 'tr' | null },
) {
  requireAdmin(scope)
  if (input.userId === scope.userId) throw new Error('You cannot change your own desk')
  const member = await requireMember(scope, input.userId)
  const deskName = (desk: string | null) =>
    desk === 'bsr'
      ? 'Bench Sales desk'
      : desk === 'tr'
        ? 'Technical Recruiting desk'
        : 'Employer (all desks)'

  return db.transaction(async (tx) => {
    await tx.update(user).set({ productRole: input.desk }).where(eq(user.id, member.userId))
    await appendActivity(
      scope,
      {
        kind: 'membership.desk_changed',
        summary: `Changed ${member.name}'s desk from ${deskName(member.productRole)} to ${deskName(input.desk)}`,
        metadata: { userId: member.userId, from: member.productRole, to: input.desk },
      },
      tx,
    )
    return { userId: member.userId, desk: input.desk }
  })
}

/**
 * Remove another person from the company. Owner/admin only.
 * Invariants: the owner can never be removed, and only the owner can remove an
 * admin. A member who wants out of the company uses leaveTeamRecord.
 */
export async function removeTeamMemberRecord(scope: TeamScope, input: { userId: string }) {
  requireAdmin(scope)
  if (input.userId === scope.userId) throw new Error('Use leave company to remove yourself')
  const member = await requireMember(scope, input.userId)
  if (member.role === 'owner') throw new Error('The company owner cannot be removed')
  if (member.role === 'admin' && scope.role !== 'owner') {
    throw new Error('Only the owner can remove an admin')
  }

  await db.transaction(async (tx) => {
    // Handover: consultants this BSR was marketing become unassigned in the
    // same transaction, so no bench row keeps pointing at a departed member.
    const unassigned = await tx
      .update(candidate)
      .set({ assignedToId: null, updatedAt: new Date() })
      .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.assignedToId, input.userId)))
      .returning({ id: candidate.id })
    await tx
      .delete(teamMember)
      .where(and(eq(teamMember.teamId, scope.teamId), eq(teamMember.userId, input.userId)))
    // A removed member must lose MCP access immediately, not at token expiry:
    // revoke every live token they hold in this company.
    await tx
      .update(mcpToken)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(mcpToken.teamId, scope.teamId),
          eq(mcpToken.userId, input.userId),
          isNull(mcpToken.revokedAt),
        ),
      )
    await appendActivity(
      scope,
      {
        kind: 'membership.removed',
        summary: `Removed ${member.name} (${member.role}) from the company`,
        metadata: { userId: member.userId, role: member.role, reassignedUnassigned: unassigned.length },
      },
      tx,
    )
  })
  return { removed: true }
}

/**
 * Hand the owner role to another member. Owner only. The previous owner becomes
 * an admin, so the company keeps exactly one owner.
 */
export async function transferOwnershipRecord(scope: TeamScope, input: { userId: string }) {
  requireOwner(scope)
  if (input.userId === scope.userId) throw new Error('You are already the owner')
  const member = await requireMember(scope, input.userId)
  if (member.role === 'owner') throw new Error('That person is already the owner')

  await db.transaction(async (tx) => {
    await tx
      .update(teamMember)
      .set({ role: 'admin' })
      .where(and(eq(teamMember.teamId, scope.teamId), eq(teamMember.userId, scope.userId)))
    await tx
      .update(teamMember)
      .set({ role: 'owner' })
      .where(and(eq(teamMember.teamId, scope.teamId), eq(teamMember.userId, member.userId)))
    await appendActivity(
      scope,
      {
        kind: 'membership.ownership_transferred',
        summary: `Transferred company ownership to ${member.name}`,
        metadata: { fromUserId: scope.userId, toUserId: member.userId },
      },
      tx,
    )
  })
  return { ownerId: member.userId }
}

/**
 * Leave the company. Any member may leave, but the last owner cannot:
 * ownership must be transferred first. Leaving revokes the leaver's tokens.
 */
export async function leaveTeamRecord(scope: TeamScope) {
  const member = await requireMember(scope, scope.userId)
  if (member.role === 'owner') {
    const owners = await db
      .select({ userId: teamMember.userId })
      .from(teamMember)
      .where(and(eq(teamMember.teamId, scope.teamId), eq(teamMember.role, 'owner')))
    if (owners.length <= 1) throw new Error('Transfer ownership before leaving the company')
  }

  await db.transaction(async (tx) => {
    const [membership] = await tx
      .select({ isDefault: teamMember.isDefault })
      .from(teamMember)
      .where(and(eq(teamMember.teamId, scope.teamId), eq(teamMember.userId, scope.userId)))
      .limit(1)
    // Handover: consultants this BSR was marketing become unassigned in the
    // same transaction, so no bench row keeps pointing at a departed member.
    const unassigned = await tx
      .update(candidate)
      .set({ assignedToId: null, updatedAt: new Date() })
      .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.assignedToId, scope.userId)))
      .returning({ id: candidate.id })
    await tx
      .delete(teamMember)
      .where(and(eq(teamMember.teamId, scope.teamId), eq(teamMember.userId, scope.userId)))
    await tx
      .update(mcpToken)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(mcpToken.teamId, scope.teamId),
          eq(mcpToken.userId, scope.userId),
          isNull(mcpToken.revokedAt),
        ),
      )
    await appendActivity(
      scope,
      {
        kind: 'membership.left',
        summary: `${member.name} left the company`,
        metadata: { userId: scope.userId, role: member.role, reassignedUnassigned: unassigned.length },
      },
      tx,
    )
    // Keep one active company for the account: promote the oldest remaining
    // membership when the one they left was their default.
    if (membership?.isDefault) {
      const [next] = await tx
        .select({ teamId: teamMember.teamId })
        .from(teamMember)
        .where(eq(teamMember.userId, scope.userId))
        .orderBy(asc(teamMember.joinedAt))
        .limit(1)
      if (next) {
        await tx
          .update(teamMember)
          .set({ isDefault: true })
          .where(and(eq(teamMember.userId, scope.userId), eq(teamMember.teamId, next.teamId)))
      }
    }
  })
  return { left: true }
}

/** Normalize a bare domain (or a mailbox) through the company-email rule. */
function normalizeCompanyDomain(input: string): string {
  const raw = input.trim().toLowerCase()
  const domainPart = raw.includes('@') ? raw.slice(raw.lastIndexOf('@') + 1) : raw.replace(/^@/, '')
  return assertCompanyEmail(`x@${domainPart.replace(/\.$/, '')}`)
}

/**
 * Add an alias email domain to the caller's company. Owner/admin only.
 * The domain must not resolve to any team yet (another company's primary
 * or alias, or this company's own primary/alias, are all rejected with
 * distinct messages); free-provider domains fail the company-email rule.
 */
export async function addCompanyDomainRecord(scope: TeamScope, input: { domain: string }) {
  requireAdmin(scope)
  const domain = normalizeCompanyDomain(input.domain)

  const [ownTeam] = await db
    .select({ domain: team.domain })
    .from(team)
    .where(eq(team.id, scope.teamId))
    .limit(1)
  if (!ownTeam) throw new Error('Company not found')
  if (ownTeam.domain === domain) {
    throw new Error("That is already this company's primary email domain")
  }

  const resolvedTeamId = await resolveTeamIdForEmailDomain(domain)
  if (resolvedTeamId === scope.teamId) {
    throw new Error('That email domain already belongs to this company')
  }
  if (resolvedTeamId) {
    throw new Error('That email domain already belongs to another company')
  }

  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(teamDomain)
      .values({ id: crypto.randomUUID(), teamId: scope.teamId, domain, createdById: scope.userId })
      .onConflictDoNothing()
      .returning({ id: teamDomain.id })
    if (!inserted) {
      // Unique race: the domain was claimed between the check and the insert.
      throw new Error('That email domain already belongs to another company')
    }
    await appendActivity(
      scope,
      {
        kind: 'membership.domain_added',
        summary: `Added email domain ${domain}`,
        metadata: { domain },
      },
      tx,
    )
    return { domain }
  })
}

/**
 * Remove an alias email domain from the caller's company. Owner/admin only.
 * Deletes alias rows only: the primary domain lives on team.domain and can
 * never be removed here.
 */
export async function removeCompanyDomainRecord(scope: TeamScope, input: { domain: string }) {
  requireAdmin(scope)
  const domain = normalizeCompanyDomain(input.domain)

  const [ownTeam] = await db
    .select({ domain: team.domain })
    .from(team)
    .where(eq(team.id, scope.teamId))
    .limit(1)
  if (!ownTeam) throw new Error('Company not found')
  if (ownTeam.domain === domain) {
    throw new Error('The primary domain cannot be removed')
  }

  return db.transaction(async (tx) => {
    const [removed] = await tx
      .delete(teamDomain)
      .where(and(eq(teamDomain.teamId, scope.teamId), eq(teamDomain.domain, domain)))
      .returning({ id: teamDomain.id })
    if (!removed) throw new Error('That email domain is not an alias of this company')
    await appendActivity(
      scope,
      {
        kind: 'membership.domain_removed',
        summary: `Removed email domain ${domain}`,
        metadata: { domain },
      },
      tx,
    )
    return { domain, removed: true }
  })
}

/**
 * The ingest domain for auto-post-by-email, read server-side only. Unset or
 * malformed (no dot, contains '@' or whitespace) means not configured.
 */
function inboundEmailSecretReady(): boolean {
  return Boolean(process.env.EMAIL_INGEST_SECRET?.trim())
}

function inboundEmailDomain(): string | null {
  const raw = process.env.EMAIL_INGEST_DOMAIN?.trim().toLowerCase()
  if (!raw) return null
  if (!raw.includes('.') || raw.includes('@') || /\s/.test(raw)) return null
  return raw
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export type InboundEmailRecord = {
  configured: boolean
  /** Plaintext secret address, revealed only when it is generated/rotated. */
  address: string | null
  hasAddress: boolean
}

/**
 * The company secret auto-post address (req-<token>@<domain>).
 * Owner/admin only. Only sha256(token) is stored (team.inboundEmailTokenHash),
 * so the plaintext can be shown only at generation: the first call creates the
 * token and returns the address once; later calls return address: null with
 * hasAddress: true until the owner rotates (which reveals a new address).
 */
export async function getInboundEmailRecord(scope: TeamScope): Promise<InboundEmailRecord> {
  requireAdmin(scope)
  const domain = inboundEmailDomain()
  if (!domain) return { configured: false, address: null, hasAddress: false }
  // The endpoint also needs the shared ingest secret; without it every
  // delivery 503s, so generating/revealing an address would look ready
  // while mail silently dies.
  if (!inboundEmailSecretReady()) return { configured: false, address: null, hasAddress: false }

  const [current] = await db
    .select({ hash: team.inboundEmailTokenHash })
    .from(team)
    .where(eq(team.id, scope.teamId))
    .limit(1)
  if (!current) throw new Error('Company not found')
  if (current.hash) return { configured: true, address: null, hasAddress: true }

  // Lowercase hex only: mail routes may lowercase the localpart, and the
  // stored hash must still match (see requirements/email-ingest lookup).
  const token = randomBytes(18).toString('hex')
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(team)
      .set({ inboundEmailTokenHash: sha256Hex(token), updatedAt: new Date() })
      .where(and(eq(team.id, scope.teamId), isNull(team.inboundEmailTokenHash)))
      .returning({ id: team.id })
    if (!updated) {
      // Generated concurrently; that plaintext was revealed to that caller only.
      return { configured: true, address: null, hasAddress: true }
    }
    await appendActivity(
      scope,
      {
        kind: 'membership.inbound_email_created',
        summary: 'Created the auto-post email address',
        metadata: {},
      },
      tx,
    )
    return { configured: true, address: 'req-' + token + '@' + domain, hasAddress: true }
  })
}

/**
 * Rotate the secret auto-post address. Owner only. Stores sha256 of the new
 * token and returns the new plaintext address once; the old address stops
 * working immediately. Never writes the token or address to activity.
 */
export async function rotateInboundEmailRecord(scope: TeamScope): Promise<InboundEmailRecord> {
  requireOwner(scope)
  const domain = inboundEmailDomain()
  if (!domain) return { configured: false, address: null, hasAddress: false }
  if (!inboundEmailSecretReady()) return { configured: false, address: null, hasAddress: false }

  const token = randomBytes(18).toString('hex')
  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(team)
      .set({ inboundEmailTokenHash: sha256Hex(token), updatedAt: new Date() })
      .where(eq(team.id, scope.teamId))
      .returning({ id: team.id })
    if (!updated) throw new Error('Company not found')
    await appendActivity(
      scope,
      {
        kind: 'membership.inbound_email_rotated',
        summary: 'Rotated the auto-post email address',
        metadata: {},
      },
      tx,
    )
  })
  return { configured: true, address: 'req-' + token + '@' + domain, hasAddress: true }
}

/**
 * Create a real login account for a person in the caller's company. Owner/admin
 * only: this is the web company-admin permission enforced server-side. The email
 * must belong to the company domain (the same rule web signup enforces), so the
 * new account joins this company and no other. Returns the account facts only;
 * credential material (temporary password, first MCP token) is handled by the
 * MCP adapter that calls this, never persisted here. An omitted productRole
 * stores null: an all-desk employer member (the desk is only a label).
 */
export async function createCompanyMemberRecord(
  scope: TeamScope,
  input: { name: string; email: string; password: string; productRole?: 'bsr' | 'tr' },
) {
  requireAdmin(scope)
  const email = normalizeEmail(input.email)
  const domain = assertCompanyEmail(email)
  if ((await resolveTeamIdForEmailDomain(domain)) !== scope.teamId) {
    throw new Error('Member email must belong to this company domain')
  }
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1)
  if (existing) throw new Error('An account with this email already exists')
  const name = input.name.trim()
  if (!name) throw new Error('Member name is required')
  const userId = crypto.randomUUID()
  const passwordHash = await hashPassword(input.password)
  await db.transaction(async (tx) => {
    await tx.insert(user).values({ id: userId, name, email, emailVerified: true, productRole: input.productRole ?? null })
    await tx.insert(account).values({
      id: crypto.randomUUID(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: passwordHash,
    })
    // Membership for the caller's team, never the domain-bootstrap path:
    // signup auto-join is gone, and this adapter already knows its team.
    // Accounts created by an admin join as ordinary members.
    await tx.insert(teamMember).values({ teamId: scope.teamId, userId, role: 'member', isDefault: false })
    await appendActivity(
      scope,
      {
        kind: 'membership.added',
        summary: `Added ${name} as a member`,
        metadata: { userId, productRole: input.productRole ?? null, role: 'member' },
      },
      tx,
    )
  })
  return { userId, email, name, productRole: input.productRole ?? null, role: 'member' as const }
}

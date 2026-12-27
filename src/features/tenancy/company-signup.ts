import { createHash } from 'node:crypto'
import { and, eq } from 'drizzle-orm'

import { db } from '@/db'
import { team, teamDomain, teamJoinRequest, teamMember, user } from '@/db/schema'

import { assertCompanyEmail, companyNameFromDomain, normalizeEmail, skipEmailVerification } from './company-email'

/** One message for both the pre-check and the lost-race path: no account-state oracle. */
export const EXISTING_WORKSPACE_MESSAGE =
  'Your company already has a Project S workspace. Ask your manager for an invite.'

export const SIGNUP_PRODUCT_ROLES = ['bsr', 'tr'] as const
export type SignupProductRole = (typeof SIGNUP_PRODUCT_ROLES)[number]

export type CompanyProfile = {
  companyId: string
  companyName: string
  role: 'owner' | 'admin' | 'member'
  productRole: SignupProductRole | null
  /** Display name/email for the MCP profile tool; never used as identity. */
  name: string
  email: string
}

/**
 * One Employer account: signup carries NO desk/product choice. Absent means
 * an employer member with every desk (null). A legacy client may still send
 * bsr/tr (their desk); anything else is rejected — never a free-form role.
 */
export function parseSignupProductRole(value: unknown): SignupProductRole | null {
  if (value === undefined || value === null || value === '') return null
  if (value === 'bsr' || value === 'tr') return value
  throw new Error('Invalid desk: use bsr (bench sales) or tr (technical recruiting), or leave it blank')
}

/** Legacy strict variant (valid-format check for bsr/tr). Prefer parseSignupProductRole. */
export function assertSignupProductRole(value: unknown): SignupProductRole {
  const role = parseSignupProductRole(value)
  if (role) return role
  throw new Error('Choose a desk: bsr (bench sales) or tr (technical recruiting)')
}

// tenancy/server.ts and auth.ts import from this module; re-export the parser there via index if needed.

/** One company per email domain: the first signup creates it and becomes its owner. */
export function companyIdForDomain(domain: string): string {
  return 'company_' + createHash('sha256').update(domain).digest('hex').slice(0, 24)
}

/**
 * Local copy of the profile-completeness rule in teams/company-profile.ts
 * (isCompanyProfileComplete): both URLs trim non-empty. Duplicated here
 * because teams imports tenancy, so tenancy -> teams would be a cycle.
 */
function isCompanyProfileCompleteLocal(profile: {
  websiteUrl: string | null
  linkedinUrl: string | null
}): boolean {
  return Boolean(profile.websiteUrl?.trim() && profile.linkedinUrl?.trim())
}

async function findTeamForDomain(teamId: string) {
  const [row] = await db
    .select({
      id: team.id,
      name: team.name,
      websiteUrl: team.websiteUrl,
      linkedinUrl: team.linkedinUrl,
      status: team.status,
      createdById: team.createdById,
    })
    .from(team)
    .where(eq(team.id, teamId))
    .limit(1)
  return row ?? null
}

/**
 * Insert a membership row in an existing company. Default only when the
 * user has no default membership yet (the partial unique index allows at
 * most one); re-joining the same team is a no-op.
 */
async function insertMembership(userId: string, teamId: string, role: 'member' | 'owner') {
  const [existingDefault] = await db
    .select({ teamId: teamMember.teamId })
    .from(teamMember)
    .where(and(eq(teamMember.userId, userId), eq(teamMember.isDefault, true)))
    .limit(1)
  await db
    .insert(teamMember)
    .values({ teamId, userId, role, isDefault: !existingDefault })
    .onConflictDoNothing()
}

/** Whether any owner membership exists for the team (verified-owner bootstrap). */
async function hasOwnerMembership(teamId: string): Promise<boolean> {
  const [owner] = await db
    .select({ userId: teamMember.userId })
    .from(teamMember)
    .where(and(eq(teamMember.teamId, teamId), eq(teamMember.role, 'owner')))
    .limit(1)
  return Boolean(owner)
}

/**
 * Resolve the team a mailbox domain belongs to: alias domains
 * (teamDomain) first, then the deterministic primary-domain team id when
 * that team row exists. Null when no team claims the domain yet.
 */
export async function resolveTeamIdForEmailDomain(domain: string): Promise<string | null> {
  const normalized = domain.trim().toLowerCase()
  const [alias] = await db
    .select({ teamId: teamDomain.teamId })
    .from(teamDomain)
    .where(eq(teamDomain.domain, normalized))
    .limit(1)
  if (alias) return alias.teamId
  const teamId = companyIdForDomain(normalized)
  const existing = await findTeamForDomain(teamId)
  return existing ? teamId : null
}

/**
 * Better Auth user.create.before: a company mailbox is required. A domain
 * with no workspace yet may sign up (owner bootstrap). A domain whose
 * workspace profile is complete may also sign up: the account is created but
 * only joins the company once the mailbox is verified (see
 * joinExistingCompanyOnEmailVerified), so an unverified signup can never
 * claim someone else's mailbox. A domain whose workspace exists but is
 * still incomplete is refused only once a verified owner exists; while a
 * team is merely claimed by an unverified signup (no owner), later signups
 * stay allowed so a real employee who verifies first can still claim it.
 */
export async function assertCompanySignupAllowed(rawEmail: string): Promise<{
  email: string
  domain: string
  teamId: string
}> {
  const email = normalizeEmail(rawEmail)
  const domain = assertCompanyEmail(email)
  const resolvedTeamId = await resolveTeamIdForEmailDomain(domain)
  if (resolvedTeamId) {
    const existing = await findTeamForDomain(resolvedTeamId)
    if (existing?.status === 'suspended') {
      throw new Error('This company workspace is suspended. Contact Project S support.')
    }
    if (
      existing &&
      !isCompanyProfileCompleteLocal(existing) &&
      (await hasOwnerMembership(resolvedTeamId))
    ) {
      throw new Error(EXISTING_WORKSPACE_MESSAGE)
    }
    return { email, domain, teamId: resolvedTeamId }
  }
  return { email, domain, teamId: companyIdForDomain(domain) }
}

/**
 * Better Auth user.create.after. Despite the historical name it now also
 * handles verified auto-join; callers pass the created user's verified
 * state (omitted means unverified, the safe default):
 * - Team absent, verified: create the company, user becomes owner.
 * - Team absent, unverified: create the company but NO membership
 *   (pendingOwner): typing a domain alone can no longer claim ownership;
 *   the owner membership lands on the verification click.
 * - Team present (primary or alias), profile complete, verified: join as
 *   member (never owner).
 * - Team present, profile complete, unverified: NO membership and the
 *   account is kept; membership lands when the verification click fires
 *   joinExistingCompanyOnEmailVerified.
 * - Team present, profile incomplete, no owner yet: keep the account, no
 *   membership, pendingOwner (a claimer/pending owner, not a lost race).
 * - Team present, profile incomplete, owner exists: the team was just
 *   created by a concurrent first signup, so delete this just-created user
 *   and throw (lost race, no half-bootstrapped account remains).
 */
export async function ensureFirstCompanyMembership(userInput: {
  id: string
  email: string
  emailVerified?: boolean
}): Promise<{
  teamId: string
  domain: string
  name: string
  pendingOwner?: boolean
}> {
  const email = normalizeEmail(userInput.email)
  const domain = assertCompanyEmail(email)
  const teamId = companyIdForDomain(domain)
  const verified = userInput.emailVerified === true

  const resolvedTeamId = await resolveTeamIdForEmailDomain(domain)
  if (resolvedTeamId) {
    const existing = await findTeamForDomain(resolvedTeamId)
    if (existing) {
      if (existing.status === 'suspended') {
        await db.delete(user).where(eq(user.id, userInput.id))
        throw new Error('This company workspace is suspended. Contact Project S support.')
      }
      if (!isCompanyProfileCompleteLocal(existing)) {
        if (await hasOwnerMembership(resolvedTeamId)) {
          // Lost the first-signup race: remove this user (cascades).
          await db.delete(user).where(eq(user.id, userInput.id))
          throw new Error(EXISTING_WORKSPACE_MESSAGE)
        }
        return { teamId: resolvedTeamId, domain, name: existing.name, pendingOwner: true }
      }
      if (verified) await insertMembership(userInput.id, resolvedTeamId, 'member')
      return { teamId: resolvedTeamId, domain, name: existing.name }
    }
  }

  const name = companyNameFromDomain(domain) || domain
  const [created] = await db
    .insert(team)
    .values({ id: teamId, name, domain, status: 'pending', createdById: userInput.id })
    .onConflictDoNothing()
    .returning({ id: team.id })

  if (!created) {
    // Race between the lookup above and the insert: re-read and apply the
    // existing-team rules (join pending/verified, pending owner, or lose).
    const raced = await findTeamForDomain(teamId)
    if (raced && isCompanyProfileCompleteLocal(raced)) {
      if (verified) await insertMembership(userInput.id, teamId, 'member')
      return { teamId, domain, name: raced.name }
    }
    if (raced && !(await hasOwnerMembership(teamId))) {
      return { teamId, domain, name: raced.name, pendingOwner: true }
    }
    await db.delete(user).where(eq(user.id, userInput.id))
    throw new Error(EXISTING_WORKSPACE_MESSAGE)
  }

  if (!verified) {
    return { teamId, domain, name, pendingOwner: true }
  }

  await insertMembership(userInput.id, teamId, 'owner')

  return { teamId, domain, name }
}

/**
 * Better Auth emailVerification.afterEmailVerification handler: the
 * verification click has already flipped emailVerified to true. Every
 * check is re-run against current DB state (domain resolved through
 * primary or alias); never deletes the user, never creates a team:
 * - Already a member: no-op.
 * - Profile complete: join as member (pending auto-join signup).
 * - Profile incomplete, no owner yet: insert the OWNER membership. This
 *   covers a pending owner verifying, and the first verified claimer when
 *   an unverified squatter never verifies.
 * - Profile incomplete, owner exists: no-op (the invite path remains).
 */
export async function joinExistingCompanyOnEmailVerified(
  userInput: {
    id: string
    email: string
  },
  opts: { allowUnverified?: boolean } = {},
): Promise<{
  teamId: string
  domain: string
  name: string
} | null> {
  const email = normalizeEmail(userInput.email)
  const domain = assertCompanyEmail(email)

  const [account] = await db
    .select({ emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, userInput.id))
    .limit(1)
  if (!account?.emailVerified && !opts.allowUnverified) return null

  const teamId = await resolveTeamIdForEmailDomain(domain)
  if (!teamId) return null

  const existing = await findTeamForDomain(teamId)
  if (!existing) return null

  const [membership] = await db
    .select({ teamId: teamMember.teamId })
    .from(teamMember)
    .where(and(eq(teamMember.userId, userInput.id), eq(teamMember.teamId, teamId)))
    .limit(1)
  if (membership) return null

  if (isCompanyProfileCompleteLocal(existing)) {
    await insertMembership(userInput.id, teamId, 'member')
    return { teamId, domain, name: existing.name }
  }

  if (await hasOwnerMembership(teamId)) return null

  await insertMembership(userInput.id, teamId, 'owner')
  return { teamId, domain, name: existing.name }
}

/**
 * Self-healing retry of the verified auto-join for an account that is
 * verified but membership-less — e.g. the one-shot afterEmailVerification
 * insert failed, or verification landed while the profile was incomplete.
 * Semantics mirror joinExistingCompanyOnEmailVerified exactly (verified,
 * domain resolves, not already a member -> member when the profile is
 * complete, owner when incomplete with no owner yet, otherwise no-op) and
 * never creates a team. Returns true only when a membership was inserted.
 * Never throws: any DB/validation error returns false so the auth path
 * (resolveTeamScope) keeps its existing no-membership failure instead of
 * masking it with a transient reconcile error.
 */
export async function reconcileVerifiedCompanyMembership(userId: string): Promise<boolean> {
  try {
    const [account] = await db
      .select({ email: user.email, emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1)
    // Testing mode (PROJECTS_SKIP_EMAIL_VERIFICATION): accounts created
    // before the flip are unverified + membership-less; treat them as
    // verified so plain email+password login lands them in the company.
    const allowUnverified = skipEmailVerification()
    if (!account?.emailVerified && !allowUnverified) return false
    const joined = await joinExistingCompanyOnEmailVerified(
      { id: userId, email: account.email },
      { allowUnverified },
    )
    return joined !== null
  } catch {
    return false
  }
}

export type PendingCompanyJoin = {
  companyName: string
  domain: string
  profileComplete: boolean
  emailVerified: boolean
  email: string
  /** True when the user created this (still incomplete) company and must
   * verify their mailbox to claim ownership of it. */
  pendingOwner: boolean
}

/**
 * Pending auto-join lookup backing the app-shell gate: an account that
 * signed up at a completed-profile company domain but has not verified its
 * mailbox yet has no membership, so team-context resolution throws. This
 * read-only check reports that exact state (and nothing else) so the shell
 * can show a verification-waiting screen instead of bouncing to
 * /onboarding, which itself requires a membership. Non-null only when the
 * user row exists, the mailbox is unverified, the email is a company email,
 * the domain-derived team exists, the user is not already a member of that
 * team, and either the company profile is complete (pending auto-join
 * member) or the user created the team (pending owner who claims ownership
 * by verifying). DB read only; never creates rows.
 */
export async function getPendingCompanyForUser(
  userId: string,
): Promise<PendingCompanyJoin | null> {
  const [account] = await db
    .select({ email: user.email, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  if (!account) return null
  const emailVerified = account.emailVerified === true
  if (emailVerified) return null

  let domain: string
  try {
    domain = assertCompanyEmail(normalizeEmail(account.email))
  } catch {
    return null
  }
  const teamId = await resolveTeamIdForEmailDomain(domain)
  if (!teamId) return null

  const [membership] = await db
    .select({ teamId: teamMember.teamId })
    .from(teamMember)
    .where(and(eq(teamMember.userId, userId), eq(teamMember.teamId, teamId)))
    .limit(1)
  if (membership) return null

  const existing = await findTeamForDomain(teamId)
  if (!existing) return null

  const profileComplete = isCompanyProfileCompleteLocal(existing)
  const pendingOwner = !profileComplete && existing.createdById === userId
  if (!profileComplete && !pendingOwner) return null

  return {
    companyName: existing.name,
    domain,
    profileComplete,
    emailVerified,
    email: account.email,
    pendingOwner,
  }
}

/** Pending owner/admin approval for a verified company-domain signup with no membership yet. */
export async function getPendingJoinRequestForUser(
  userId: string,
): Promise<{ companyName: string; domain: string | null } | null> {
  const [row] = await db
    .select({ companyName: team.name, domain: team.domain })
    .from(teamJoinRequest)
    .innerJoin(team, eq(team.id, teamJoinRequest.teamId))
    .where(and(eq(teamJoinRequest.userId, userId), eq(teamJoinRequest.status, 'pending')))
    .limit(1)
  return row ?? null
}

/** The signed-in account's company, used by signup token issuance and whoami. */
export async function getCompanyProfileForUser(userId: string): Promise<CompanyProfile | null> {
  const [row] = await db
    .select({
      companyId: team.id,
      companyName: team.name,
      role: teamMember.role,
      productRole: user.productRole,
      name: user.name,
      email: user.email,
    })
    .from(teamMember)
    .innerJoin(team, eq(team.id, teamMember.teamId))
    .innerJoin(user, eq(user.id, teamMember.userId))
    .where(and(eq(teamMember.userId, userId), eq(teamMember.isDefault, true)))
    .limit(1)

  return row ?? null
}
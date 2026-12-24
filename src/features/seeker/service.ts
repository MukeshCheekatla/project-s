import { hashPassword } from 'better-auth/crypto'
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm'

import { db } from '@/db'
import { account, candidate, individualProfile, jobApplication, requirement, teamMember, user } from '@/db/schema'
import { joinName } from '@/features/candidates/profile'
import {
  getClaimedConsultantProfileRecord,
  updateClaimedConsultantProfileRecord,
  type ClaimedProfileInput,
} from '@/features/candidates/server'
import type { TeamScope } from '@/features/teams/server'

import type { JobApplicant, JobApplyState, MyApplication, MyProfile } from './index'

const DUPLICATE_EMAIL_MESSAGE = 'An account with this email already exists. Log in instead.'

/**
 * Public individual signup (no session). Creates the Better Auth user +
 * credential account with the consultant-facing profile in one transaction,
 * mirroring the claim flow: no team membership and no desk. Returns the new
 * user id; the caller signs in through Better Auth afterwards.
 */
export async function createIndividualAccountRecord(input: {
  firstName: string
  lastName: string
  email: string
  password: string
  title: string
}): Promise<{ userId: string }> {
  const email = input.email.trim().toLowerCase()
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1)
  if (existing) throw new Error(DUPLICATE_EMAIL_MESSAGE)

  const passwordHash = await hashPassword(input.password)
  const userId = crypto.randomUUID()
  const name =
    joinName({ firstName: input.firstName, lastName: input.lastName }) ||
    email.split('@')[0] ||
    'Individual'

  try {
    await db.transaction(async (tx) => {
      await tx.insert(user).values({
        id: userId,
        name,
        email,
        emailVerified: true,
        productRole: null,
      })
      await tx.insert(account).values({
        id: crypto.randomUUID(),
        accountId: userId,
        providerId: 'credential',
        userId,
        password: passwordHash,
      })
      await tx.insert(individualProfile).values({
        userId,
        firstName: input.firstName,
        lastName: input.lastName,
        title: input.title,
      })
    })
  } catch (error) {
    if ((error as { code?: unknown })?.code === '23505') throw new Error(DUPLICATE_EMAIL_MESSAGE)
    throw error
  }
  return { userId }
}

async function accountProfileKind(userId: string): Promise<'claimed' | 'individual' | null> {
  const [claimed] = await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(eq(candidate.claimedById, userId))
    .limit(1)
  if (claimed) return 'claimed'
  const [individual] = await db
    .select({ userId: individualProfile.userId })
    .from(individualProfile)
    .where(eq(individualProfile.userId, userId))
    .limit(1)
  return individual ? 'individual' : null
}

/** The signed-in individual's profile: claimed candidate first, then self-created profile. */
export async function getMyProfileRecord(userId: string): Promise<MyProfile | null> {
  const claimed = await getClaimedConsultantProfileRecord(userId)
  if (claimed) {
    return {
      kind: 'claimed',
      fullName: claimed.fullName,
      title: claimed.title,
      skills: claimed.skills,
      location: claimed.location,
      workAuthorization: claimed.workAuthorization,
      experienceYears: claimed.experienceYears,
      rateUsd: claimed.rateUsd,
      availability: claimed.availability,
      workMode: claimed.workMode,
      email: claimed.email,
      phone: claimed.phone,
      linkedinUrl: claimed.linkedinUrl,
      updatedAt: claimed.updatedAt,
    }
  }

  const [row] = await db
    .select({
      firstName: individualProfile.firstName,
      lastName: individualProfile.lastName,
      title: individualProfile.title,
      skills: individualProfile.skills,
      location: individualProfile.location,
      workAuthorization: individualProfile.workAuthorization,
      experienceYears: individualProfile.experienceYears,
      rateUsd: individualProfile.rateUsd,
      availability: individualProfile.availability,
      workMode: individualProfile.workMode,
      phone: individualProfile.phone,
      linkedinUrl: individualProfile.linkedinUrl,
      updatedAt: individualProfile.updatedAt,
      userName: user.name,
      userEmail: user.email,
    })
    .from(individualProfile)
    .innerJoin(user, eq(user.id, individualProfile.userId))
    .where(eq(individualProfile.userId, userId))
    .limit(1)
  if (!row) return null
  return {
    kind: 'individual',
    fullName: joinName({ firstName: row.firstName, lastName: row.lastName }) || row.userName,
    title: row.title,
    skills: row.skills,
    location: row.location,
    workAuthorization: row.workAuthorization,
    experienceYears: row.experienceYears,
    rateUsd: row.rateUsd,
    availability: row.availability,
    workMode: row.workMode,
    email: row.userEmail,
    phone: row.phone,
    linkedinUrl: row.linkedinUrl,
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Update the signed-in individual's profile in whichever store owns it. */
export async function updateMyProfileRecord(
  userId: string,
  input: ClaimedProfileInput,
): Promise<'claimed' | 'individual'> {
  const updatedClaimed = await updateClaimedConsultantProfileRecord(userId, input)
  if (updatedClaimed) return 'claimed'

  const now = new Date()
  const [row] = await db
    .update(individualProfile)
    .set({
      title: input.title,
      skills: input.skills,
      location: input.location,
      workAuthorization: input.workAuthorization,
      experienceYears: input.experienceYears,
      rateUsd: input.rateUsd,
      availability: input.availability,
      workMode: input.workMode,
      phone: input.phone,
      linkedinUrl: input.linkedinUrl,
      updatedAt: now,
    })
    .where(eq(individualProfile.userId, userId))
    .returning({ userId: individualProfile.userId })
  if (!row) throw new Error('Profile not found for this account')
  return 'individual'
}

/**
 * Apply the signed-in individual to one public, open, non-expired job.
 * The unique (requirementId, userId) index makes repeat clicks idempotent
 * errors instead of duplicate rows.
 */
export async function applyToJobRecord(
  userId: string,
  input: { requirementId: string; note: string | null },
): Promise<{ applicationId: string }> {
  const kind = await accountProfileKind(userId)
  if (!kind) throw new Error('Create an individual account first to apply.')

  const now = new Date()
  const [job] = await db
    .select({ id: requirement.id })
    .from(requirement)
    .where(
      and(
        eq(requirement.id, input.requirementId),
        eq(requirement.isPublic, true),
        eq(requirement.status, 'open'),
        or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now)),
      ),
    )
    .limit(1)
  if (!job) throw new Error('This job is not open for applications.')

  const applicationId = crypto.randomUUID()
  const [inserted] = await db
    .insert(jobApplication)
    .values({
      id: applicationId,
      requirementId: input.requirementId,
      userId,
      note: input.note,
    })
    .onConflictDoNothing()
    .returning({ id: jobApplication.id })
  if (!inserted) throw new Error('You already applied to this job.')
  return { applicationId }
}

/** Jobs the signed-in individual applied to, newest first. */
export async function listMyApplicationsRecord(userId: string): Promise<MyApplication[]> {
  const rows = await db
    .select({
      id: jobApplication.id,
      requirementId: requirement.id,
      title: requirement.title,
      slug: requirement.slug,
      status: requirement.status,
      note: jobApplication.note,
      createdAt: jobApplication.createdAt,
    })
    .from(jobApplication)
    .innerJoin(requirement, eq(requirement.id, jobApplication.requirementId))
    .where(eq(jobApplication.userId, userId))
    .orderBy(desc(jobApplication.createdAt))
  return rows.map((row) => ({
    id: row.id,
    requirementId: row.requirementId,
    title: row.title,
    slug: row.slug,
    status: row.status,
    note: row.note,
    appliedAt: row.createdAt.toISOString(),
  }))
}

/** What the job detail page needs to choose the right action for this viewer. */
export async function getJobApplyStateRecord(
  userId: string | null,
  requirementId: string,
): Promise<JobApplyState> {
  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(jobApplication)
    .where(eq(jobApplication.requirementId, requirementId))
  const appliedCount = Number(countRow?.count ?? 0)
  if (!userId) return { accountKind: null, applied: false, appliedCount }

  const [membership] = await db
    .select({ teamId: teamMember.teamId })
    .from(teamMember)
    .where(eq(teamMember.userId, userId))
    .limit(1)
  if (membership) return { accountKind: 'employer', applied: false, appliedCount }

  const kind = await accountProfileKind(userId)
  if (!kind) return { accountKind: null, applied: false, appliedCount }
  const [appliedRow] = await db
    .select({ id: jobApplication.id })
    .from(jobApplication)
    .where(and(eq(jobApplication.userId, userId), eq(jobApplication.requirementId, requirementId)))
    .limit(1)
  return { accountKind: 'individual', applied: Boolean(appliedRow), appliedCount }
}

/** Team-scoped applicant inbox: applications to this employer's own jobs only. */
export async function listJobApplicantsRecord(
  scope: TeamScope,
  input: { requirementId?: string | null } = {},
): Promise<JobApplicant[]> {
  const conditions = [eq(requirement.teamId, scope.teamId)]
  if (input.requirementId) conditions.push(eq(jobApplication.requirementId, input.requirementId))

  const rows = await db
    .select({
      id: jobApplication.id,
      applicantName: user.name,
      applicantEmail: user.email,
      requirementId: requirement.id,
      jobTitle: requirement.title,
      jobSlug: requirement.slug,
      note: jobApplication.note,
      createdAt: jobApplication.createdAt,
    })
    .from(jobApplication)
    .innerJoin(requirement, eq(requirement.id, jobApplication.requirementId))
    .innerJoin(user, eq(user.id, jobApplication.userId))
    .where(and(...conditions))
    .orderBy(desc(jobApplication.createdAt))
    .limit(200)
  return rows.map((row) => ({
    id: row.id,
    applicantName: row.applicantName,
    applicantEmail: row.applicantEmail,
    requirementId: row.requirementId,
    jobTitle: row.jobTitle,
    jobSlug: row.jobSlug,
    note: row.note,
    appliedAt: row.createdAt.toISOString(),
  }))
}

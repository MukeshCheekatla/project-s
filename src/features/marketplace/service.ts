import { and, desc, eq, gt, ilike, isNull, ne, or, sql } from 'drizzle-orm'

import { db } from '../../db'
import { escapeLike } from '../../lib/like'
import { candidate, client, consultantVersion, requirement, submission, team } from '../../db/schema'
import { findActiveAuthorization } from '../authorization/server'
import {
  requiredSkillTokens,
  scoreCandidateForJob,
  skillTokenOverlap,
  type ConsultantProfile,
  type JobProfile,
  type MatchScore,
} from '../discovery'
import { appendActivity } from '../activity/server'
import { appendEvent, checkSubmissionHold } from '../provenance/server'
import { submissionReviewed } from '../provenance'
import { createSubmissionRecord } from '../submissions/server'
import { canTransition, type SubmissionStatus } from '../submissions'
import type { TeamScope } from '../teams/server'
import { MarketplaceError } from './errors'

/**
 * The C2C boundary between two companies. A BSR (bench company) can see open,
 * public requirements and submit its own consultant; a TR (requirement company)
 * can review submissions addressed to its own requirements and read the resume
 * that came with them. No company can browse another company's bench directly.
 */

function jobProfile(row: {
  id: string
  title: string
  skills: string[]
  location: string | null
  workMode: 'onsite' | 'remote' | 'hybrid' | null
  workAuthorization: string | null
  experienceMin: number | null
  experienceMax: number | null
  rateUsd: number | null
  description: string | null
  employmentType: 'c2c' | 'w2' | 'c2h' | 'fulltime'
}): JobProfile {
  return {
    id: row.id,
    title: row.title,
    skills: row.skills,
    location: row.location,
    workMode: row.workMode,
    workAuthorization: row.workAuthorization,
    experienceYears: row.experienceMin ?? row.experienceMax ?? null,
    rateUsd: row.rateUsd,
    description: row.description,
    employmentType: row.employmentType,
  }
}

function consultantProfile(row: typeof candidate.$inferSelect): ConsultantProfile {
  return {
    id: row.id,
    fullName: row.fullName,
    title: row.title,
    skills: row.skills,
    location: row.location,
    workMode: row.workMode,
    workAuthorization: row.workAuthorization,
    experienceYears: row.experienceYears,
    rateUsd: row.rateUsd,
    availability: row.availability,
  }
}

export type RequirementMatch = JobProfile & {
  employmentType: 'c2c' | 'w2' | 'c2h' | 'fulltime'
  clientName: string
  companyName: string
  expiresAt: Date | null
  match: MatchScore | null
}

/** Open requirements from other companies, optionally ranked for one consultant. */
export async function findRequirementsForConsultant(
  scope: TeamScope,
  input: { candidateId?: string; q?: string; limit?: number },
): Promise<RequirementMatch[]> {
  let consultant: ConsultantProfile | null = null
  if (input.candidateId) {
    const [row] = await db
      .select()
      .from(candidate)
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
      .limit(1)
    if (!row) {
      throw new MarketplaceError('consultant_not_found', 'Consultant not found for this company')
    }
    consultant = consultantProfile(row)
  }

  const now = new Date()
  const query = input.q?.trim().toLowerCase()
  const conditions = [
    eq(requirement.isPublic, true),
    eq(requirement.status, 'open'),
    ne(requirement.teamId, scope.teamId),
    or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now))!,
  ]
  if (query) {
    const pattern = '%' + escapeLike(query) + '%'
    const match = or(
      ilike(requirement.title, pattern),
      ilike(client.name, pattern),
      ilike(team.name, pattern),
      sql`exists (select 1 from jsonb_array_elements_text(${requirement.skills}) as skill_name where skill_name ilike ${pattern})`,
    )
    if (match) conditions.push(match)
  }
  const rows = await db
    .select({
      id: requirement.id,
      title: requirement.title,
      skills: requirement.skills,
      location: requirement.location,
      workMode: requirement.workMode,
      workAuthorization: requirement.workAuthorization,
      experienceMin: requirement.experienceMin,
      experienceMax: requirement.experienceMax,
      rateUsd: requirement.rateUsd,
      description: requirement.description,
      employmentType: requirement.employmentType,
      expiresAt: requirement.expiresAt,
      clientName: client.name,
      companyName: team.name,
    })
    .from(requirement)
    .innerJoin(client, eq(client.id, requirement.clientId))
    .innerJoin(team, eq(team.id, requirement.teamId))
    .where(and(...conditions))
    .orderBy(
      ...(consultant
        ? [
            sql`${skillTokenOverlap(requirement.skills, requiredSkillTokens(consultant.skills))} desc`,
            sql`case when ${requirement.experienceMin} is null or ${consultant.experienceYears}::int >= ${requirement.experienceMin} then 1 else 0 end desc`,
            sql`case when ${consultant.rateUsd}::int is null or ${requirement.rateUsd} is null or ${consultant.rateUsd}::int <= ${requirement.rateUsd} then 1 else 0 end desc`,
            desc(requirement.createdAt),
            desc(requirement.id),
          ]
        : [desc(requirement.createdAt), desc(requirement.id)]),
    )
    .limit(consultant ? 500 : 200)

  const matches = rows
    .filter((row) =>
      query
        ? [row.title, row.clientName, row.companyName, row.skills.join(' ')]
            .join(' ')
            .toLowerCase()
            .includes(query)
        : true,
    )
    .map((row) => ({
      ...jobProfile(row),
      employmentType: row.employmentType,
      clientName: row.clientName,
      companyName: row.companyName,
      expiresAt: row.expiresAt,
      match: consultant ? scoreCandidateForJob(jobProfile(row), consultant) : null,
    }))

  if (consultant) matches.sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
  return matches.slice(0, input.limit ?? 25)
}

/** A BSR submits its own consultant to another company's open requirement. */
export async function submitToOpenRequirement(
  scope: TeamScope,
  input: {
    candidateId: string
    requirementId: string
    rateUsd?: number | null
    note?: string
    holdOverrideReason?: string
  },
) {
  const [consultant] = await db
    .select({ id: candidate.id, identityKey: candidate.identityKey })
    .from(candidate)
    .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
    .limit(1)
  if (!consultant) {
    throw new MarketplaceError('consultant_not_found', 'Consultant not found for this company')
  }

  const now = new Date()
  const [job] = await db
    .select({
      id: requirement.id,
      title: requirement.title,
      rateUsd: requirement.rateUsd,
      teamId: requirement.teamId,
      clientName: client.name,
    })
    .from(requirement)
    .innerJoin(client, eq(client.id, requirement.clientId))
    .where(
      and(
        eq(requirement.id, input.requirementId),
        eq(requirement.isPublic, true),
        eq(requirement.status, 'open'),
        or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now)),
      ),
    )
    .limit(1)

  if (!job) {
    throw new MarketplaceError('requirement_unavailable', 'That open job is no longer available')
  }
  if (job.teamId === scope.teamId) {
    throw new MarketplaceError(
      'own_requirement',
      'Use create_submission for your own company requirements',
    )
  }

  const recipient = job.clientName.trim()
  const rateUsd = input.rateUsd ?? job.rateUsd ?? null
  if (rateUsd === null || rateUsd <= 0) {
    throw new MarketplaceError('rate_required', 'A positive agreed rate is required before submitting')
  }

  const authorization = await findActiveAuthorization(scope, {
    candidateId: input.candidateId,
    clientName: recipient,
    rateUsd,
  })
  if (!authorization) {
    throw new MarketplaceError(
      'authorization_missing',
      'No active authorization for ' + recipient + ' at this rate. Record authorization before submitting.',
    )
  }

  if (consultant.identityKey) {
    const hold = await checkSubmissionHold(scope, {
      identityKey: consultant.identityKey,
      clientName: recipient,
      requirementKey: job.title,
    })
    if (hold.held && !input.holdOverrideReason) {
      throw new MarketplaceError(
        'hold',
        'Consultant is held for ' + recipient + ' until ' + (hold.until?.toISOString() ?? 'unknown') +
          '. Provide an override reason to proceed.',
      )
    }
  }

  const note = [input.note, input.holdOverrideReason ? 'Hold override: ' + input.holdOverrideReason : null]
    .filter(Boolean)
    .join(' | ')

  return createSubmissionRecord(scope, {
    candidateId: input.candidateId,
    requirementId: job.id,
    consentEventId: authorization.id,
    recipient,
    rateUsd,
    clientName: recipient,
    technology: job.title,
    note: note || undefined,
    externalRequirementTeamId: job.teamId,
  })
}

/** Submissions other companies sent to this company's requirements. */
export async function listIncomingSubmissions(
  scope: TeamScope,
  input: { status?: SubmissionStatus | 'all'; limit?: number } = {},
) {
  return db
    .select({
      id: submission.id,
      candidateId: submission.candidateId,
      candidateName: submission.candidateName,
      technology: submission.technology,
      rateUsd: submission.rateUsd,
      rateNote: submission.rateNote,
      status: submission.status,
      note: submission.note,
      feedback: submission.feedback,
      submittedAt: submission.submittedAt,
      requirementId: submission.requirementId,
      requirementTitle: requirement.title,
      sourceCompany: team.name,
    })
    .from(submission)
    .innerJoin(requirement, eq(requirement.id, submission.requirementId))
    .innerJoin(team, eq(team.id, submission.teamId))
    .where(
      and(
        eq(requirement.teamId, scope.teamId),
        ne(submission.teamId, scope.teamId),
        input.status && input.status !== 'all' ? eq(submission.status, input.status) : undefined,
      ),
    )
    .orderBy(desc(submission.submittedAt))
    .limit(input.limit ?? 100)
}

/** The resume that came with a submission, visible only to the requirement owner. */
export async function getSubmissionResume(scope: TeamScope, submissionId: string) {
  const [row] = await db
    .select({
      submissionId: submission.id,
      candidateId: submission.candidateId,
      candidateName: submission.candidateName,
      status: submission.status,
      rateUsd: submission.rateUsd,
      requirementTitle: requirement.title,
      sourceCompany: team.name,
    })
    .from(submission)
    .innerJoin(requirement, eq(requirement.id, submission.requirementId))
    .innerJoin(team, eq(team.id, submission.teamId))
    .where(and(eq(submission.id, submissionId), eq(requirement.teamId, scope.teamId)))
    .limit(1)

  if (!row) throw new Error('Submission not found for this company')
  if (row.status === 'withdrawn') throw new Error('That submission was withdrawn')
  if (!row.candidateId) throw new Error('This submission has no stored resume')

  const [version] = await db
    .select()
    .from(consultantVersion)
    .where(eq(consultantVersion.candidateId, row.candidateId))
    .orderBy(desc(consultantVersion.version))
    .limit(1)
  if (!version) throw new Error('No resume version for this submission')

  return {
    ...row,
    skills: version.payload.skills,
    location: version.payload.location,
    workAuthorization: version.payload.workAuthorization,
    experienceYears: version.payload.experience,
    resumeText: version.payload.resumeText,
  }
}

/** A TR moves an incoming submission through its own pipeline. */
export async function updateIncomingSubmissionStatus(
  scope: TeamScope,
  input: { submissionId: string; status: SubmissionStatus; note?: string; feedback?: string },
) {
  const [current] = await db
    .select({
      id: submission.id,
      teamId: submission.teamId,
      status: submission.status,
      candidateId: submission.candidateId,
      requirementId: submission.requirementId,
    })
    .from(submission)
    .innerJoin(requirement, eq(requirement.id, submission.requirementId))
    .where(and(eq(submission.id, input.submissionId), eq(requirement.teamId, scope.teamId)))
    .limit(1)

  if (!current) throw new Error('Submission not found for this company')
  if (!canTransition(current.status as SubmissionStatus, input.status)) {
    throw new Error('Illegal submission transition: ' + current.status + ' -> ' + input.status)
  }

  const [updated] = await db
    .update(submission)
    .set({
      status: input.status,
      feedback: input.feedback ?? undefined,
      note: input.note ?? undefined,
      closedAt: ['placed', 'rejected', 'withdrawn'].includes(input.status) ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(submission.id, input.submissionId))
    .returning()

  await appendActivity(scope, {
    candidateId: current.candidateId,
    submissionId: current.id,
    requirementId: current.requirementId,
    kind: 'status',
    summary: 'Incoming submission moved from ' + current.status + ' to ' + input.status,
    metadata: { submissionId: current.id, from: current.status, to: input.status },
  })

  await appendEvent(
    scope,
    submissionReviewed({
      submissionId: current.id,
      from: current.status,
      to: input.status,
      sourceSubmissionTeamId: current.teamId,
    }),
  )

  return updated
}

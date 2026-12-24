import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../db'
import { candidate, consentEvent, submission } from '../../db/schema'
import { hasActiveAuthorization, isActiveAt, type AuthorizationRecord } from '../authorization'
import { getJobRecord, type JobSearchItem } from '../discovery/server'
import { rankCandidates, requiredSkillTokens, skillTokenOverlap, type ConsultantProfile } from '../discovery'
import { checkSubmissionHold } from '../provenance/server'
import { buildScorePayloadFor } from '../scoring/server'
import type { TeamScope } from '../teams/server'

import { evaluateEligibility, matchedSkills, type EligibilityFacts } from './domain'

const id = () => z.string().trim().min(1)

export const matchConsultantsSchema = z.strictObject({
  requirementId: id(),
  limit: z.number().int().min(1).max(50).optional().default(20),
  includeUnavailable: z.boolean().optional().default(false),
  minScore: z.number().int().min(0).max(100).optional().default(1),
})

export const eligibilitySchema = z.strictObject({
  candidateId: id(),
  requirementId: id(),
  rateUsd: z.number().int().positive().max(100_000).nullable().optional(),
  requireLocal: z.boolean().optional().default(false),
  requiredExperienceYears: z.number().int().positive().max(60).nullable().optional(),
})

export type MatchConsultantsInput = z.input<typeof matchConsultantsSchema>
export type EligibilityInput = z.input<typeof eligibilitySchema>

type ConsentRow = typeof consentEvent.$inferSelect
type CandidateRow = typeof candidate.$inferSelect

function toAuthorizationRecord(row: ConsentRow): AuthorizationRecord {
  return {
    scope: row.scope,
    clientName: row.recipient,
    rateUsd: row.rateUsd,
    validFrom: row.validFrom,
    validUntil: row.validUntil,
    revokedAt: row.revokedAt,
  }
}

function findAuthorization(rows: ConsentRow[], clientName: string, rateUsd: number | null, at: Date) {
  if (rateUsd === null || rateUsd <= 0) return null
  const records = rows
    .filter((row) => row.recipient.trim().toLowerCase() === clientName.trim().toLowerCase())
    .map(toAuthorizationRecord)
  if (!hasActiveAuthorization(records, { clientName, rateUsd, at })) return null
  return (
    rows.find(
      (row) =>
        row.scope === 'submission' &&
        row.recipient.trim().toLowerCase() === clientName.trim().toLowerCase() &&
        isActiveAt(toAuthorizationRecord(row), at) &&
        (row.rateUsd === null || row.rateUsd === rateUsd),
    ) ??
    rows.find(
      (row) =>
        row.recipient.trim().toLowerCase() === clientName.trim().toLowerCase() &&
        isActiveAt(toAuthorizationRecord(row), at) &&
        (row.rateUsd === null || row.rateUsd === rateUsd),
    ) ??
    null
  )
}

async function loadJob(scope: TeamScope, requirementId: string): Promise<JobSearchItem> {
  const job = await getJobRecord(scope, requirementId)
  if (!job) throw new Error('Job not found for this team')
  return job
}

function requirementSummary(job: JobSearchItem) {
  return {
    id: job.id,
    title: job.title,
    clientName: job.clientName,
    status: job.status,
    employmentType: job.employmentType,
    skills: job.skills,
    location: job.location,
    workAuthorization: job.workAuthorization,
    workMode: job.workMode,
    rateUsd: job.rateUsd,
    experienceMin: job.experienceYears,
    experienceMax: job.experienceMax,
  }
}

function candidateSummary(row: CandidateRow) {
  return {
    id: row.id,
    fullName: row.fullName,
    title: row.title,
    skills: row.skills,
    location: row.location,
    relocateTo: row.relocateTo,
    anywhereUs: row.anywhereUs,
    remoteOnly: row.remoteOnly,
    interviewRemoteOk: row.interviewRemoteOk,
    interviewOnsiteOk: row.interviewOnsiteOk,
    workAuthorization: row.workAuthorization,
    experienceYears: row.experienceYears,
    rateUsd: row.rateUsd,
    availability: row.availability,
    workMode: row.workMode,
  }
}

async function eligibilityFor(
  scope: TeamScope,
  job: JobSearchItem,
  row: CandidateRow,
  effectiveRateUsd: number | null,
  authorization: ConsentRow | null,
  now: Date,
  options?: { requireLocal?: boolean; requiredExperienceYears?: number | null },
) {
  const [hold, duplicates] = await Promise.all([
    row.identityKey && job.clientName
      ? checkSubmissionHold(scope, { identityKey: row.identityKey, clientName: job.clientName, requirementKey: job.title })
      : Promise.resolve({ held: false, until: null, count: 0 }),
    db
      .select({ id: submission.id })
      .from(submission)
      .where(
        and(
          eq(submission.teamId, scope.teamId),
          eq(submission.candidateId, row.id),
          eq(submission.requirementId, job.id),
          inArray(submission.status, ['submitted', 'reviewing', 'interview']),
        ),
      )
      .limit(1),
  ])

  const facts: EligibilityFacts = {
    candidateAvailability: row.availability,
    candidateRateUsd: row.rateUsd,
    candidateWorkAuthorization: row.workAuthorization,
    availabilityConfirmedAt: row.availabilityConfirmedAt,
    rateConfirmedAt: row.rateConfirmedAt,
    workAuthorizationConfirmedAt: row.workAuthorizationConfirmedAt,
    now,
    requirementStatus: job.status,
    requirementEmploymentType: job.employmentType,
    requirementRateUsd: job.rateUsd,
    requirementWorkAuthorization: job.workAuthorization,
    recipient: job.clientName,
    effectiveRateUsd,
    hasActiveAuthorization: Boolean(authorization),
    authorizationScope: authorization?.scope ?? null,
    isHeld: hold.held,
    hasOpenDuplicate: duplicates.length > 0,
    candidateExperienceYears: row.experienceYears,
    requiredExperienceYears: options?.requiredExperienceYears ?? job.experienceYears ?? null,
    requireLocal: options?.requireLocal ?? false,
    candidateLocation: row.location,
    candidateRelocateTo: row.relocateTo ?? [],
    candidateAnywhereUS: row.anywhereUs,
    candidateRemoteOnly: row.remoteOnly,
    requirementWorkMode: job.workMode,
    requirementLocations: job.location ? [job.location] : [],
    requirementLocation: job.location,
  }
  return evaluateEligibility(facts)
}

/**
 * Rank consultants for one requirement, then attach a separate submission
 * eligibility decision. A high match score never implies consent, availability
 * at a rate, or freedom from a duplicate/hold.
 */
export async function matchConsultantsForRequirementRecord(scope: TeamScope, input: MatchConsultantsInput) {
  const parsed = matchConsultantsSchema.parse(input)
  const job = await loadJob(scope, parsed.requirementId)
  const conditions = [eq(candidate.teamId, scope.teamId)]
  if (!parsed.includeUnavailable) conditions.push(eq(candidate.availability, 'available'))

  const rows = await db
    .select()
    .from(candidate)
    .where(and(...conditions))
    .orderBy(
      sql`${skillTokenOverlap(candidate.skills, requiredSkillTokens(job.skills))} desc`,
      sql`case when ${job.experienceYears}::int is null or ${candidate.experienceYears} >= ${job.experienceYears}::int then 1 else 0 end desc`,
      sql`case when ${job.rateUsd}::int is null or ${candidate.rateUsd} is null or ${candidate.rateUsd} <= ${job.rateUsd}::int then 1 else 0 end desc`,
      desc(candidate.updatedAt),
      desc(candidate.id),
    )
    .limit(500)

  const profiles: ConsultantProfile[] = rows.map((row) => ({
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
  }))
  const ranked = rankCandidates(job, profiles, 300, parsed.minScore)
  if (!ranked.length) return { requirement: requirementSummary(job), matches: [] }

  const rowById = new Map(rows.map((row) => [row.id, row]))
  const candidateIds = ranked.map((match) => match.candidate.id)
  const consentRows = await db
    .select()
    .from(consentEvent)
    .where(and(eq(consentEvent.teamId, scope.teamId), inArray(consentEvent.candidateId, candidateIds)))
    .orderBy(desc(consentEvent.validFrom))
  const consentByCandidate = new Map<string, ConsentRow[]>()
  for (const row of consentRows) {
    const list = consentByCandidate.get(row.candidateId) ?? []
    list.push(row)
    consentByCandidate.set(row.candidateId, list)
  }
  const now = new Date()
  const enriched = await Promise.all(ranked.map(async (match) => {
    const row = rowById.get(match.candidate.id)
    if (!row) return null
    const effectiveRateUsd = row.rateUsd ?? job.rateUsd
    const authorization = job.clientName
      ? findAuthorization(consentByCandidate.get(row.id) ?? [], job.clientName, effectiveRateUsd, now)
      : null
    const eligibility = await eligibilityFor(scope, job, row, effectiveRateUsd, authorization, now)
    return {
      candidateId: row.id,
      fullName: row.fullName,
      title: row.title,
      skills: row.skills,
      location: row.location,
      rateUsd: row.rateUsd,
      workAuthorization: row.workAuthorization,
      availability: row.availability,
      score: match.score,
      reasons: match.reasons,
      gaps: match.gaps,
      matchedSkills: matchedSkills(job.skills, row.skills),
      eligibility,
    }
  }))

  return {
    requirement: requirementSummary(job),
    matches: enriched.flatMap((row) => (row ? [row] : [])).slice(0, parsed.limit),
  }
}

/** Check one consultant/requirement pair without creating a submission. */
export async function checkSubmissionEligibilityRecord(scope: TeamScope, input: EligibilityInput) {
  const parsed = eligibilitySchema.parse(input)
  const [job, rows] = await Promise.all([
    loadJob(scope, parsed.requirementId),
    db
      .select()
      .from(candidate)
      .where(and(eq(candidate.id, parsed.candidateId), eq(candidate.teamId, scope.teamId)))
      .limit(1),
  ])
  const row = rows[0]
  if (!row) throw new Error('Consultant not found for this team')

  const effectiveRateUsd = parsed.rateUsd ?? row.rateUsd ?? job.rateUsd ?? null
  const consentRows = await db
    .select()
    .from(consentEvent)
    .where(and(eq(consentEvent.teamId, scope.teamId), eq(consentEvent.candidateId, row.id)))
    .orderBy(desc(consentEvent.validFrom))
  const authorization = job.clientName
    ? findAuthorization(consentRows, job.clientName, effectiveRateUsd, new Date())
    : null
  const eligibility = await eligibilityFor(scope, job, row, effectiveRateUsd, authorization, new Date(), {
    requireLocal: parsed.requireLocal,
    requiredExperienceYears: parsed.requiredExperienceYears ?? job.experienceYears ?? null,
  })

  return {
    eligible: eligibility.eligible,
    status: eligibility.status,
    reasonCodes: eligibility.reasonCodes,
    blockers: eligibility.blockers,
    warnings: eligibility.warnings,
    nextActions: eligibility.nextActions,
    effectiveRateUsd,
    recipient: job.clientName,
    authorizationId: authorization?.id ?? null,
    candidate: candidateSummary(row),
    requirement: requirementSummary(job),
  }
}

/**
 * Prepare the exact package a BSR would submit: eligibility, the proposed
 * submission and, when versioned records exist, the score payload. This never
 * writes a submission; execute it through the existing gated submission service.
 */
export async function prepareSubmissionPackageRecord(scope: TeamScope, input: EligibilityInput) {
  const parsed = eligibilitySchema.parse(input)
  const eligibility = await checkSubmissionEligibilityRecord(scope, parsed)
  let scorePayload: Awaited<ReturnType<typeof buildScorePayloadFor>> | null = null
  try {
    scorePayload = await buildScorePayloadFor(scope, { candidateId: parsed.candidateId, requirementId: parsed.requirementId })
  } catch {
    scorePayload = null
  }

  const nextActions = [...eligibility.nextActions]
  if (!scorePayload) nextActions.push('attach_versioned_resume_or_jd')
  if (eligibility.eligible && scorePayload) nextActions.push('create_submission')

  return {
    readyToSubmit: eligibility.eligible,
    status: eligibility.status,
    reasonCodes: eligibility.reasonCodes,
    blockers: eligibility.blockers,
    warnings: eligibility.warnings,
    nextActions: [...new Set(nextActions)],
    recipient: eligibility.recipient,
    effectiveRateUsd: eligibility.effectiveRateUsd,
    authorizationId: eligibility.authorizationId,
    proposedSubmission: eligibility.eligible
      ? {
          candidateId: parsed.candidateId,
          requirementId: parsed.requirementId,
          recipient: eligibility.recipient,
          rateUsd: eligibility.effectiveRateUsd,
          consentEventId: eligibility.authorizationId,
        }
      : null,
    scorePayloadReady: scorePayload !== null,
    scorePayload,
    candidate: eligibility.candidate,
    requirement: eligibility.requirement,
  }
}
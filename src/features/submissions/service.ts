import { and, eq, inArray, sql } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, consentEvent, requirement, submission, user } from '../../db/schema'
import { canTransition, consentAllowsSubmission, type SubmissionStatus } from './domain'
import { appendActivity } from '../activity/server'
import { appendEvent } from '../provenance/server'
import { submissionCreated, submissionDeleted, submissionStatusChanged } from '../provenance'
import { requireMember, type TeamScope } from '../teams/server'
import { defaultSubmissionDate } from './dates'
import type { CreateSubmissionInput } from './types'

export type {
  CreateSubmissionInput,
  DuplicateWarning,
  SubmissionFilters,
  SubmissionSheetPatch,
  VendorChain,
} from './types'
export {
  listDuplicateWarnings,
  listSubmissionMonths,
  listSubmissionRecords,
  listSubmissionRecordsPage,
  type SubmissionSheetRow,
} from './queries'
export {
  exportSubmissionsWorkbook,
  importSubmissionWorkbook,
  previewSubmissionImport,
  type SubmissionImportPreview,
  type SubmissionImportResult,
} from './import'
export { updateSubmissionSheetRecord } from './sheet'

const TERMINAL_STATUSES: readonly SubmissionStatus[] = ['placed', 'rejected', 'withdrawn']

async function resolveConsultant(scope: TeamScope, input: CreateSubmissionInput) {
  if (input.candidateId) {
    const [row] = await db
      .select({ id: candidate.id, fullName: candidate.fullName, title: candidate.title })
      .from(candidate)
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
    if (!row) throw new Error('Consultant not found for this team')
    return { id: row.id, name: input.candidateName || row.fullName, title: row.title }
  }

  const name = input.candidateName?.trim()
  if (!name) throw new Error('A consultant name is required for an outside submission')

  // Typed names are how the sheet works; link them to the bench when they match exactly.
  const [match] = await db
    .select({ id: candidate.id, title: candidate.title })
    .from(candidate)
    .where(
      and(
        eq(candidate.teamId, scope.teamId),
        sql`lower(trim(${candidate.fullName})) = ${name.toLowerCase()}`,
      ),
    )
    .limit(1)

  return { id: match?.id ?? null, name, title: match?.title }
}

export async function createSubmissionRecord(scope: TeamScope, input: CreateSubmissionInput) {
  const consultant = await resolveConsultant(scope, input)

  let recruiterName = input.recruiterName ?? null
  if (input.recruiterId) {
    const member = await requireMember(scope, input.recruiterId)
    void member
    if (!recruiterName) {
      const [row] = await db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, input.recruiterId))
      recruiterName = row?.name ?? null
    }
  } else if (!recruiterName) {
    const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, scope.userId))
    recruiterName = row?.name ?? null
  }

  if (input.requirementId) {
    const [requirementRow] = await db
      .select({ id: requirement.id })
      .from(requirement)
      .where(
        input.externalRequirementTeamId
          ? and(
              eq(requirement.id, input.requirementId),
              eq(requirement.teamId, input.externalRequirementTeamId),
              eq(requirement.isPublic, true),
              eq(requirement.status, 'open'),
            )
          : and(eq(requirement.id, input.requirementId), eq(requirement.teamId, scope.teamId)),
      )
    if (!requirementRow) {
      throw new Error(
        input.externalRequirementTeamId
          ? 'That open job is no longer available'
          : 'Job not found for this team',
      )
    }
  }

  return db.transaction(async (tx) => {
    let consentEventId: string | null = null
    let consentSummary: string | null = null

    if (input.consentEventId) {
      const [consent] = await tx
        .select()
        .from(consentEvent)
        .where(and(eq(consentEvent.id, input.consentEventId), eq(consentEvent.teamId, scope.teamId)))
      if (!consent) throw new Error('Consent event not found for this team')
      if (consultant.id && consent.candidateId !== consultant.id) {
        throw new Error('Consent event does not belong to this candidate')
      }

      let effectiveConsent = consent
      let derivedConsentId: string | null = null

      if (consent.scope === 'representation') {
        // Representation is the prerequisite; the commercial submission is a separate event.
        const [derived] = await tx
          .insert(consentEvent)
          .values({
            id: crypto.randomUUID(),
            teamId: scope.teamId,
            createdById: scope.userId,
            candidateId: consent.candidateId,
            requirementId: input.requirementId ?? consent.requirementId,
            recipient: consent.recipient,
            rateUsd: consent.rateUsd,
            validFrom: consent.validFrom,
            validUntil: consent.validUntil,
            scope: 'submission',
            note: `Commercial submission consent derived from representation consent ${consent.id}`,
          })
          .returning()
        effectiveConsent = derived
        derivedConsentId = derived.id
      }

      const allowed = consentAllowsSubmission(effectiveConsent, {
        recipient: input.recipient,
        rateUsd: input.rateUsd ?? 0,
        at: input.submittedAt ?? new Date(),
      })
      if (!allowed) {
        throw new Error(
          'Consent does not allow this submission (recipient, rate or validity window mismatch)',
        )
      }

      consentEventId = effectiveConsent.id
      consentSummary = derivedConsentId
        ? `Submission consent ${derivedConsentId} recorded from representation consent ${consent.id} for ${input.recipient}`
        : `Submission consent ${consent.id} recorded for ${input.recipient}`
    }

    // A new submission records the day it happened, not an arbitrary clock time.
    const at = input.submittedAt ?? defaultSubmissionDate()
    const status = input.status ?? 'submitted'
    const isTerminal = TERMINAL_STATUSES.includes(status)

    const [row] = await tx
      .insert(submission)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        // The creator is the recruiter unless a caller named someone else explicitly.
        recruiterId: input.recruiterId ?? (input.recruiterName ? null : scope.userId),
        recruiterName,
        candidateId: consultant.id,
        candidateName: consultant.name,
        requirementId: input.requirementId ?? null,
        consentEventId,
        recipient: input.recipient,
        chain: input.chain ?? 'client_imp_v',
        technology: input.technology || consultant.title || null,
        vendorCompany: input.vendorCompany || null,
        implementationPartner: input.implementationPartner || null,
        clientName: input.clientName || null,
        rateUsd: input.rateUsd ?? null,
        rateNote: input.rateNote || null,
        location: input.location || null,
        status,
        feedback: input.feedback || null,
        note: input.note || null,
        customFields: input.customFields ?? {},
        submittedAt: at,
        closedAt: isTerminal ? at : null,
      })
      .returning()

    if (consentSummary) {
      await appendActivity(
        scope,
        {
          candidateId: consultant.id,
          submissionId: row.id,
          requirementId: input.requirementId ?? null,
          kind: 'consent',
          summary: consentSummary,
          metadata: {
            consentEventId,
            recipient: input.recipient,
            rateUsd: input.rateUsd ?? null,
          },
        },
        tx,
      )
    }

    await appendActivity(
      scope,
      {
        candidateId: consultant.id,
        submissionId: row.id,
        requirementId: input.requirementId ?? null,
        kind: 'submission',
        summary: `Submitted ${consultant.name} to ${input.recipient}`,
        metadata: {
          submissionId: row.id,
          status,
          recipient: input.recipient,
          rateUsd: input.rateUsd ?? null,
          recruiterId: input.recruiterId ?? null,
        },
      },
      tx,
    )

    await appendEvent(
      scope,
      submissionCreated({
        submissionId: row.id,
        candidateId: row.candidateId,
        requirementId: row.requirementId,
        recipient: row.recipient,
        rateUsd: row.rateUsd,
        status: row.status,
        consentEventId: row.consentEventId,
      }),
      tx,
    )

    return row
  })
}

export async function updateSubmissionStatusRecord(
  scope: TeamScope,
  id: string,
  to: SubmissionStatus,
  changes: { note?: string; feedback?: string } = {},
) {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(submission)
      .where(and(eq(submission.id, id), eq(submission.teamId, scope.teamId)))

    if (!current) {
      throw new Error('Submission not found for this team')
    }
    if (!canTransition(current.status as SubmissionStatus, to)) {
      throw new Error(`Illegal submission transition: ${current.status} -> ${to}`)
    }

    const isTerminal = TERMINAL_STATUSES.includes(to)
    const [updated] = await tx
      .update(submission)
      .set({
        status: to,
        feedback: changes.feedback ?? current.feedback,
        note: changes.note ?? current.note,
        closedAt: isTerminal ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(and(eq(submission.id, id), eq(submission.teamId, scope.teamId)))
      .returning()

    await appendActivity(
      scope,
      {
        candidateId: current.candidateId,
        submissionId: current.id,
        requirementId: current.requirementId,
        kind: 'status',
        summary: `Submission status changed from ${current.status} to ${to}`,
        metadata: { submissionId: current.id, from: current.status, to },
      },
      tx,
    )

    await appendEvent(
      scope,
      submissionStatusChanged({ submissionId: current.id, from: current.status, to, note: changes.note ?? null }),
      tx,
    )

    return updated
  })
}

/**
 * Remove submission records from the workspace sheet. Team scope comes only
 * from the session; IDs from another team are ignored (never deleted).
 * Each removed row leaves a submission.deleted provenance tombstone before
 * the rows are deleted, in one transaction.
 */
export async function deleteSubmissionRecords(scope: TeamScope, ids: string[]) {
  const uniqueIds = [...new Set(ids)]
  if (uniqueIds.length === 0) return { deleted: 0, ids: [] as string[] }

  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: submission.id })
      .from(submission)
      .where(and(eq(submission.teamId, scope.teamId), inArray(submission.id, uniqueIds)))
    const foundIds = rows.map((row) => row.id)
    if (foundIds.length === 0) return { deleted: 0, ids: [] as string[] }

    for (const id of foundIds) {
      await appendEvent(scope, submissionDeleted({ submissionId: id }), tx)
    }

    await appendActivity(
      scope,
      {
        kind: 'import',
        summary: `Removed ${foundIds.length} submission${foundIds.length === 1 ? '' : 's'} from the sheet`,
        metadata: { submissionIds: foundIds, count: foundIds.length },
      },
      tx,
    )

    await tx.delete(submission).where(and(eq(submission.teamId, scope.teamId), inArray(submission.id, foundIds)))
    return { deleted: foundIds.length, ids: foundIds }
  })
}


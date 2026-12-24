import { and, eq, inArray } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, client, consentEvent, requirement, submission } from '../../db/schema'
import { findActiveAuthorization } from '../authorization/server'
import { recordMetricEvents } from '../observability/server'
import { checkSubmissionHold, createConsentProofRecord } from '../provenance/server'
import type { TeamScope } from '../teams/server'
import { createSubmissionRecord } from './service'

export type SubmitToRequirementInput = {
  candidateId: string
  requirementId: string
  consentEventId?: string | null
  rateUsd?: number | null
  note?: string
  holdOverrideReason?: string
}

/**
 * One authorized call for the core two-sided workflow: verify the 90-day hold,
 * write the submission (which verifies consent in its own transaction), then
 * record portable provenance. Every id is checked against the caller's team.
 */
export async function submitToRequirementRecord(scope: TeamScope, input: SubmitToRequirementInput) {
  const [[consultant], [job], [jobClient]] = await Promise.all([
    db
      .select({ id: candidate.id, identityKey: candidate.identityKey })
      .from(candidate)
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
      .limit(1),
    db
      .select({ id: requirement.id, title: requirement.title, rateUsd: requirement.rateUsd })
      .from(requirement)
      .where(and(eq(requirement.id, input.requirementId), eq(requirement.teamId, scope.teamId)))
      .limit(1),
    db
      .select({ name: client.name })
      .from(client)
      .innerJoin(requirement, eq(requirement.clientId, client.id))
      .where(and(eq(requirement.id, input.requirementId), eq(requirement.teamId, scope.teamId)))
      .limit(1),
  ])

  if (!consultant || !job) throw new Error('Consultant or job not found for this team')
  const recipient = jobClient?.name?.trim()
  if (!recipient) throw new Error('The job has no client to submit to')

  const rateUsd = input.rateUsd ?? job.rateUsd ?? null
  if (rateUsd === null || rateUsd <= 0) {
    throw new Error('A positive agreed rate is required before submitting')
  }

  // Consent comes first: an explicit consent event, or the recorded authorization
  // for this consultant and client at this rate. No submission bypasses this gate.
  let consentEventId = input.consentEventId ?? null
  if (consentEventId) {
    const [consent] = await db
      .select({ id: consentEvent.id, revokedAt: consentEvent.revokedAt })
      .from(consentEvent)
      .where(and(eq(consentEvent.id, consentEventId), eq(consentEvent.teamId, scope.teamId)))
      .limit(1)
    if (!consent) throw new Error('Consent event not found for this team')
    if (consent.revokedAt) throw new Error('That authorization has been revoked')
  } else {
    const authorization = await findActiveAuthorization(scope, {
      candidateId: input.candidateId,
      clientName: recipient,
      rateUsd,
    })
    if (!authorization) {
      throw new Error(
        'No active authorization for ' + recipient + ' at this rate. Record authorization before submitting.',
      )
    }
    consentEventId = authorization.id
  }

  if (consultant.identityKey) {
    const hold = await checkSubmissionHold(scope, {
      identityKey: consultant.identityKey,
      clientName: recipient,
      requirementKey: job.title,
    })
    if (hold.held && !input.holdOverrideReason) {
      throw new Error(
        'Consultant is held for ' + recipient + ' until ' + (hold.until?.toISOString() ?? 'unknown') +
          '. Provide an override reason to proceed.',
      )
    }
  }

  const [openDuplicate] = await db
    .select({ id: submission.id })
    .from(submission)
    .where(
      and(
        eq(submission.teamId, scope.teamId),
        eq(submission.candidateId, input.candidateId),
        eq(submission.requirementId, input.requirementId),
        inArray(submission.status, ['submitted', 'reviewing', 'interview']),
      ),
    )
    .limit(1)

  if (openDuplicate && !input.holdOverrideReason) {
    throw new Error(
      'An open submission already exists for this consultant and job. Provide an override reason to submit again.',
    )
  }

  const notes = [input.note, input.holdOverrideReason ? 'Hold override: ' + input.holdOverrideReason : null]
    .filter(Boolean)
    .join(' | ')

  const created = await createSubmissionRecord(scope, {
    candidateId: input.candidateId,
    requirementId: input.requirementId,
    consentEventId,
    recipient,
    rateUsd,
    clientName: recipient,
    technology: job.title,
    note: notes || undefined,
  })

  if (consultant.identityKey) {
    await createConsentProofRecord(scope, {
      candidateId: input.candidateId,
      consentEventId,
      identityKey: consultant.identityKey,
      clientName: recipient,
      requirementKey: job.title,
      rateUsd,
      scope: 'submission',
      validFrom: new Date(),
      sourceLabel: 'This team',
    })
  }

  await recordMetricEvents([
    {
      kind: 'submission.created',
      teamId: scope.teamId,
      userId: scope.userId,
      metadata: { recipient, requirementId: input.requirementId, rateUsd },
    },
  ]).catch(() => 0)

  return created
}

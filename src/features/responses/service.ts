import { and, desc, eq, getTableColumns } from 'drizzle-orm'
import { db } from '../../db'
import { candidate, marketingCampaign, marketingRecipient, responseEvent, submission } from '../../db/schema'
import { appendActivity } from '../activity/server'
import { appendEvent } from '../provenance/server'
import { responseLogged } from '../provenance'
import type { TeamScope } from '../teams/server'

export type ResponseChannel = 'email' | 'whatsapp' | 'telegram' | 'group' | 'manual'
export type ResponseDirection = 'inbound' | 'outbound'
export type ResponseOutcome = 'positive' | 'negative' | 'neutral' | 'callback' | 'info'

export type LogResponseInput = {
  submissionId?: string | null
  candidateId?: string | null
  requirementId?: string | null
  campaignId?: string | null
  recipientId?: string | null
  channel: ResponseChannel
  direction: ResponseDirection
  outcome?: ResponseOutcome
  occurredAt?: Date
  rawRef?: string
  note?: string
}

export type ResponseFilters = {
  submissionId?: string
  candidateId?: string
  campaignId?: string
  recipientId?: string
}

type ResolvedResponse = {
  submissionId: string | null
  candidateId: string | null
  requirementId: string | null
  campaignId: string | null
  recipientId: string | null
}

async function assertCampaign(scope: TeamScope, campaignId: string) {
  const [row] = await db
    .select({ id: marketingCampaign.id })
    .from(marketingCampaign)
    .where(and(eq(marketingCampaign.id, campaignId), eq(marketingCampaign.teamId, scope.teamId)))
    .limit(1)
  if (!row) throw new Error('Campaign not found for this team')
  return row
}

async function resolveRecipient(scope: TeamScope, recipientId: string, campaignId?: string | null) {
  const [row] = await db
    .select({
      id: marketingRecipient.id,
      campaignId: marketingRecipient.campaignId,
      consultantId: marketingRecipient.consultantId,
      requirementId: marketingRecipient.requirementId,
    })
    .from(marketingRecipient)
    .where(and(eq(marketingRecipient.id, recipientId), eq(marketingRecipient.teamId, scope.teamId)))
    .limit(1)
  if (!row) throw new Error('Campaign recipient not found for this team')
  if (campaignId && row.campaignId !== campaignId) {
    throw new Error('Campaign recipient does not belong to this campaign')
  }
  await assertCampaign(scope, row.campaignId)
  return row
}

async function assertCandidate(scope: TeamScope, candidateId: string) {
  const [row] = await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
    .limit(1)
  if (!row) throw new Error('Consultant not found for this team')
  return row
}

/** Resolve the submission a response belongs to, always inside the caller's team. */
async function resolveSubmission(scope: TeamScope, input: LogResponseInput) {
  const columns = {
    submissionId: submission.id,
    candidateId: submission.candidateId,
    requirementId: submission.requirementId,
  }

  if (input.submissionId) {
    const [row] = await db
      .select(columns)
      .from(submission)
      .where(and(eq(submission.id, input.submissionId), eq(submission.teamId, scope.teamId)))
      .limit(1)
    if (!row) throw new Error('Submission not found for this team')
    return row
  }

  if (!input.candidateId) {
    throw new Error('Provide a submission id, consultant id, or campaign recipient')
  }

  const conditions = [
    eq(submission.teamId, scope.teamId),
    eq(submission.candidateId, input.candidateId),
  ]
  if (input.requirementId) conditions.push(eq(submission.requirementId, input.requirementId))

  const [row] = await db
    .select(columns)
    .from(submission)
    .where(and(...conditions))
    .orderBy(desc(submission.submittedAt))
    .limit(1)

  if (!row) throw new Error('No submission found for this consultant and job')
  return row
}

async function resolveResponseTarget(scope: TeamScope, input: LogResponseInput): Promise<ResolvedResponse> {
  const target: ResolvedResponse = {
    submissionId: input.submissionId ?? null,
    candidateId: input.candidateId ?? null,
    requirementId: input.requirementId ?? null,
    campaignId: input.campaignId ?? null,
    recipientId: input.recipientId ?? null,
  }

  if (input.recipientId) {
    const recipient = await resolveRecipient(scope, input.recipientId, input.campaignId)
    target.campaignId = recipient.campaignId
    target.candidateId ??= recipient.consultantId
    target.requirementId ??= recipient.requirementId
  } else if (input.campaignId) {
    await assertCampaign(scope, input.campaignId)
  }

  if (input.submissionId) {
    const resolved = await resolveSubmission(scope, input)
    target.submissionId = resolved.submissionId
    target.candidateId = resolved.candidateId
    target.requirementId = resolved.requirementId
  } else if (input.candidateId && !input.recipientId && !input.campaignId) {
    const resolved = await resolveSubmission(scope, input)
    target.submissionId = resolved.submissionId
    target.candidateId = resolved.candidateId
    target.requirementId = resolved.requirementId
  } else if (input.candidateId) {
    await assertCandidate(scope, input.candidateId)
  }

  if (!target.submissionId && !target.campaignId && !target.recipientId) {
    throw new Error('Provide a submission id, consultant id, or campaign recipient')
  }
  return target
}

async function findByRawRef(scope: TeamScope, rawRef: string | undefined) {
  if (!rawRef) return null
  const [row] = await db
    .select()
    .from(responseEvent)
    .where(and(eq(responseEvent.teamId, scope.teamId), eq(responseEvent.rawRef, rawRef)))
    .limit(1)
  return row ?? null
}

/**
 * Record one inbound or outbound response against a submission or a bench-sales
 * campaign recipient. Every id is checked against the caller's team. A raw
 * provider reference is idempotent, so retries never create duplicate replies.
 */
export async function logResponse(scope: TeamScope, input: LogResponseInput) {
  const existing = await findByRawRef(scope, input.rawRef)
  if (existing) return existing

  const target = await resolveResponseTarget(scope, input)
  const occurredAt = input.occurredAt ?? new Date()
  const outcome = input.outcome ?? 'neutral'

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(responseEvent)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        campaignId: target.campaignId,
        recipientId: target.recipientId,
        submissionId: target.submissionId,
        channel: input.channel,
        direction: input.direction,
        outcome,
        body: input.note ?? null,
        rawRef: input.rawRef ?? null,
        occurredAt,
      })
      .returning()

    if (target.recipientId && input.direction === 'inbound') {
      const status = outcome === 'positive' ? 'responded_positive' : outcome === 'negative' ? 'responded_negative' : 'responded'
      await tx
        .update(marketingRecipient)
        .set({ status, responseAt: occurredAt })
        .where(and(eq(marketingRecipient.id, target.recipientId), eq(marketingRecipient.teamId, scope.teamId)))
    }

    await appendActivity(
      scope,
      {
        submissionId: target.submissionId,
        candidateId: target.candidateId,
        requirementId: target.requirementId,
        kind: 'response.logged',
        summary: `${input.direction} ${input.channel} response recorded`,
        metadata: {
          channel: input.channel,
          direction: input.direction,
          outcome,
          campaignId: target.campaignId,
          recipientId: target.recipientId,
          rawRef: input.rawRef ?? null,
        },
      },
      tx,
    )

    await appendEvent(
      scope,
      responseLogged({
        subjectType: target.submissionId ? 'submission' : target.campaignId ? 'campaign' : 'consultant',
        subjectId: target.submissionId ?? target.campaignId ?? target.candidateId ?? target.recipientId ?? row.id,
        channel: input.channel,
        direction: input.direction,
        outcome,
        campaignId: target.campaignId,
        recipientId: target.recipientId,
        submissionId: target.submissionId,
        rawRef: input.rawRef ?? null,
        occurredAt,
        idempotencyKey: input.rawRef ? 'response.logged:raw:' + input.rawRef : 'response.logged:' + row.id,
      }),
      tx,
    )

    return row
  })
}

/** Full response history for a submission, consultant or campaign. */
export async function listResponses(scope: TeamScope, filters: ResponseFilters = {}) {
  const conditions = [eq(responseEvent.teamId, scope.teamId)]
  if (filters.submissionId) conditions.push(eq(responseEvent.submissionId, filters.submissionId))
  if (filters.campaignId) conditions.push(eq(responseEvent.campaignId, filters.campaignId))
  if (filters.recipientId) conditions.push(eq(responseEvent.recipientId, filters.recipientId))
  if (filters.candidateId) conditions.push(eq(submission.candidateId, filters.candidateId))

  return db
    .select({
      ...getTableColumns(responseEvent),
      candidateId: submission.candidateId,
      requirementId: submission.requirementId,
    })
    .from(responseEvent)
    .leftJoin(submission, eq(submission.id, responseEvent.submissionId))
    .where(and(...conditions))
    .orderBy(desc(responseEvent.occurredAt))
    .limit(200)
}
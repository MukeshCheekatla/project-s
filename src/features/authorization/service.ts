import { and, asc, desc, eq, gte, isNotNull, isNull, lte, or } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, consentEvent, identityClaim, rateRecord, submission } from '../../db/schema'
import { appendEvent } from '../provenance/server'
import {
  authorizationRecorded,
  authorizationRevoked,
  identityClaimed,
  rateConfirmed,
} from '../provenance'
import type { TeamScope } from '../teams/server'
import {
  AUTHORIZATION_EXPIRING_SOON_DAYS,
  daysUntilExpiry,
  isActiveAt,
  isExpiringSoon,
  validRateAt,
  type AuthorizationRecord,
  type AuthorizationScope,
} from './domain'

export type AuthorizationInput = {
  candidateId?: string
  identityKey?: string
  requirementId?: string | null
  clientName: string
  rateUsd?: number | null
  scope: AuthorizationScope
  validFrom: Date
  validUntil?: Date | null
  note?: string | null
}

export type AuthorizationFilters = {
  candidateId?: string
  activeOnly?: boolean
  at?: Date
}

async function resolveCandidateId(
  scope: TeamScope,
  candidateId: string | undefined,
  identityKey: string | undefined,
): Promise<string> {
  if (candidateId) {
    await assertCandidate(scope, candidateId)
    return candidateId
  }
  const key = identityKey?.trim()
  if (!key) throw new Error('A consultant id or identity key is required')
  const [row] = await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.identityKey, key)))
    .limit(1)
  if (!row) throw new Error('Consultant not found for this team')
  return row.id
}

async function assertCandidate(scope: TeamScope, candidateId: string) {
  const [row] = await db
    .select({ id: candidate.id, identityKey: candidate.identityKey })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
    .limit(1)
  if (!row) throw new Error('Consultant not found for this team')
  return row
}

/**
 * Record representation or commercial-submission authorization for one consultant.
 * The team and actor come from the scope; `validFrom` is the business time of the
 * consent, not the server clock.
 */
export async function recordAuthorizationRecord(scope: TeamScope, input: AuthorizationInput) {
  const candidateId = await resolveCandidateId(scope, input.candidateId, input.identityKey)
  const clientName = input.clientName.trim()
  if (!clientName) throw new Error('A client name is required for authorization')
  if (input.scope === 'submission' && (input.rateUsd ?? 0) <= 0) {
    throw new Error('A commercial submission authorization needs a positive rate')
  }
  if (input.validUntil && input.validUntil.getTime() < input.validFrom.getTime()) {
    throw new Error('The validity window ends before it starts')
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(consentEvent)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        candidateId,
        requirementId: input.requirementId ?? null,
        recipient: clientName,
        rateUsd: input.rateUsd ?? null,
        validFrom: input.validFrom,
        validUntil: input.validUntil ?? null,
        scope: input.scope,
        note: input.note?.trim() || null,
      })
      .returning()

    await appendEvent(
      scope,
      authorizationRecorded({
        candidateId,
        authorizationId: row.id,
        clientName: row.recipient,
        scope: row.scope,
        rateUsd: row.rateUsd,
        validFrom: row.validFrom,
        validUntil: row.validUntil,
      }),
      tx,
    )

    return row
  })
}

export async function listAuthorizationRecords(
  scope: TeamScope,
  filters: AuthorizationFilters = {},
) {
  const conditions = [eq(consentEvent.teamId, scope.teamId)]
  if (filters.candidateId) conditions.push(eq(consentEvent.candidateId, filters.candidateId))
  if (filters.activeOnly) {
    const at = filters.at ?? new Date()
    conditions.push(isNull(consentEvent.revokedAt))
    conditions.push(lte(consentEvent.validFrom, at))
    // Active means inside the whole window: an end date in the past is expired
    // even when never revoked (same rule isActiveAt applies at submission time).
    conditions.push(or(isNull(consentEvent.validUntil), gte(consentEvent.validUntil, at))!)
  }

  return db
    .select()
    .from(consentEvent)
    .where(and(...conditions))
    .orderBy(desc(consentEvent.validFrom))
    .limit(200)
}

/**
 * Recorded authorizations whose window ends within the warning window,
 * soonest first, so a bench can re-confirm consent before it lapses.
 * This only surfaces dates the team recorded itself: Project S grants and
 * verifies no consent, it stores the note (see GLOSSARY Consent).
 */
export async function listExpiringAuthorizationRecords(
  scope: TeamScope,
  filters: { candidateId?: string; withinDays?: number; at?: Date } = {},
) {
  const withinDays = filters.withinDays ?? AUTHORIZATION_EXPIRING_SOON_DAYS
  if (!Number.isInteger(withinDays) || withinDays < 0 || withinDays > 365) {
    throw new Error('withinDays must be a whole number between 0 and 365')
  }
  const at = filters.at ?? new Date()
  const windowEnd = new Date(at.getTime() + withinDays * 24 * 60 * 60 * 1000)

  const conditions = [
    eq(consentEvent.teamId, scope.teamId),
    isNull(consentEvent.revokedAt),
    lte(consentEvent.validFrom, at),
    isNotNull(consentEvent.validUntil),
    gte(consentEvent.validUntil, at),
    lte(consentEvent.validUntil, windowEnd),
  ]
  if (filters.candidateId) conditions.push(eq(consentEvent.candidateId, filters.candidateId))

  const rows = await db
    .select()
    .from(consentEvent)
    .where(and(...conditions))
    .orderBy(asc(consentEvent.validUntil), asc(consentEvent.id))
    .limit(200)

  return rows
    .map((row) => {
      const record: AuthorizationRecord = {
        scope: row.scope,
        clientName: row.recipient,
        rateUsd: row.rateUsd,
        validFrom: row.validFrom,
        validUntil: row.validUntil,
        revokedAt: row.revokedAt,
      }
      return { row, record }
    })
    .filter(({ record }) => isExpiringSoon(record, at, withinDays))
    .map(({ row, record }) => ({ ...row, daysUntilExpiry: daysUntilExpiry(record, at) }))
}

/** Withdrawal keeps the row; it only records that the authorization stopped. */
export async function revokeAuthorizationRecord(scope: TeamScope, id: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(consentEvent)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(consentEvent.id, id), eq(consentEvent.teamId, scope.teamId)))
      .returning()
    if (!row) throw new Error('Authorization not found for this team')

    await appendEvent(
      scope,
      authorizationRevoked({
        candidateId: row.candidateId,
        authorizationId: row.id,
        clientName: row.recipient,
        scope: row.scope,
      }),
      tx,
    )

    return row
  })
}

/**
 * The authorization that lets a submission proceed right now. Both representation
 * and submission scopes qualify; the submission service derives the commercial
 * event when only representation was recorded.
 */
export async function findActiveAuthorization(
  scope: TeamScope,
  input: { candidateId: string; clientName: string; rateUsd: number; at?: Date },
) {
  const at = input.at ?? new Date()
  const rows = await db
    .select()
    .from(consentEvent)
    .where(
      and(
        eq(consentEvent.teamId, scope.teamId),
        eq(consentEvent.candidateId, input.candidateId),
        isNull(consentEvent.revokedAt),
      ),
    )
    .orderBy(desc(consentEvent.validFrom))
    .limit(200)

  const eligible = rows.filter((row) => {
    const record: AuthorizationRecord = {
      scope: row.scope,
      clientName: row.recipient,
      rateUsd: row.rateUsd,
      validFrom: row.validFrom,
      validUntil: row.validUntil,
      revokedAt: row.revokedAt,
    }
    return (
      isActiveAt(record, at) &&
      row.recipient.trim().toLowerCase() === input.clientName.trim().toLowerCase() &&
      (row.rateUsd === null || row.rateUsd === input.rateUsd)
    )
  })
  if (eligible.length === 0) return null

  // Prefer an explicit submission authorization over a derived one, but only
  // among rows that actually qualify for this client, rate and instant.
  return eligible.find((row) => row.scope === 'submission') ?? eligible[0] ?? null
}

export type IdentityClaimInput = {
  candidateId: string
  claimType: 'name' | 'visa' | 'employer' | 'experience' | 'location' | 'availability' | 'other'
  value: string
  channel: 'resume' | 'email' | 'phone' | 'linkedin' | 'manual' | 'import'
  assertedAt?: Date
  evidenceRef?: string | null
}

/** Claims are assertions, never badges: the channel and evidence are always kept. */
export async function recordIdentityClaim(scope: TeamScope, input: IdentityClaimInput) {
  await assertCandidate(scope, input.candidateId)
  const value = input.value.trim()
  if (!value) throw new Error('A claim value is required')

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(identityClaim)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        candidateId: input.candidateId,
        assertedById: scope.userId,
        claimType: input.claimType,
        value,
        channel: input.channel,
        assertedAt: input.assertedAt ?? new Date(),
        evidenceRef: input.evidenceRef?.trim() || null,
      })
      .returning()

    await appendEvent(
      scope,
      identityClaimed({
        candidateId: input.candidateId,
        claimId: row.id,
        claimType: row.claimType,
        channel: row.channel,
        evidenceRef: row.evidenceRef,
      }),
      tx,
    )

    return row
  })
}

export type RateConfirmationInput = {
  submissionId?: string | null
  candidateId?: string | null
  rateType: string
  amount: number
  currency?: string
  rateUnit?: string
  source: string
  sourceMessageId?: string | null
  supersedesId?: string | null
  effectiveFrom?: Date | null
  effectiveUntil?: Date | null
  note?: string | null
}

/** Every rate keeps its source and the confirmation it supersedes. */
export async function confirmRateRecord(scope: TeamScope, input: RateConfirmationInput) {
  if (!input.submissionId && !input.candidateId) {
    throw new Error('A submission id or a consultant id is required')
  }
  if (!Number.isInteger(input.amount) || input.amount < 0) {
    throw new Error('A non-negative whole-number rate is required')
  }
  const source = input.source.trim()
  if (!source) throw new Error('A rate source is required')

  let candidateId = input.candidateId ?? null
  if (input.submissionId) {
    const [row] = await db
      .select({ id: submission.id, candidateId: submission.candidateId })
      .from(submission)
      .where(and(eq(submission.id, input.submissionId), eq(submission.teamId, scope.teamId)))
      .limit(1)
    if (!row) throw new Error('Submission not found for this team')
    if (candidateId && row.candidateId !== candidateId) {
      throw new Error('The submission does not belong to this consultant')
    }
    candidateId = row.candidateId
  }
  if (candidateId) await assertCandidate(scope, candidateId)

  if (input.supersedesId) {
    const [previous] = await db
      .select({ id: rateRecord.id })
      .from(rateRecord)
      .where(and(eq(rateRecord.id, input.supersedesId), eq(rateRecord.teamId, scope.teamId)))
      .limit(1)
    if (!previous) throw new Error('The superseded rate record is not in this team')
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(rateRecord)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        consultantId: candidateId,
        submissionId: input.submissionId ?? null,
        rateType: input.rateType,
        amount: input.amount,
        currency: input.currency?.trim().toUpperCase() || 'USD',
        rateUnit: input.rateUnit ?? 'hour',
        effectiveFrom: input.effectiveFrom ?? new Date(),
        effectiveUntil: input.effectiveUntil ?? null,
        source,
        sourceMessageId: input.sourceMessageId?.trim() || null,
        supersedesId: input.supersedesId ?? null,
        note: input.note?.trim() || null,
      })
      .returning()

    await appendEvent(
      scope,
      rateConfirmed({
        subjectType: row.submissionId ? 'submission' : 'consultant',
        subjectId: row.submissionId ?? row.consultantId ?? row.id,
        rateId: row.id,
        rateType: row.rateType,
        amount: row.amount,
        currency: row.currency,
        source: row.source,
        supersedesId: row.supersedesId,
      }),
      tx,
    )

    return row
  })
}

export async function listRateRecords(
  scope: TeamScope,
  filters: { submissionId?: string; candidateId?: string } = {},
) {
  const conditions = [eq(rateRecord.teamId, scope.teamId)]
  if (filters.submissionId) conditions.push(eq(rateRecord.submissionId, filters.submissionId))
  if (filters.candidateId) conditions.push(eq(rateRecord.consultantId, filters.candidateId))
  return db
    .select()
    .from(rateRecord)
    .where(and(...conditions))
    .orderBy(desc(rateRecord.createdAt))
    .limit(200)
}

/** The latest rate in force for a submission (or consultant) at a chosen instant. */
export async function latestRateRecord(
  scope: TeamScope,
  input: { submissionId?: string; candidateId?: string; at?: Date },
) {
  const records = await listRateRecords(scope, input)
  return validRateAt(
    records.map((row) => ({
      ...row,
      amount: Number(row.amount),
    })),
    input.at ?? new Date(),
  )
}

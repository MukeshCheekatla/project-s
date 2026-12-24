import { and, desc, eq, isNull, sql } from 'drizzle-orm'

import { db } from '../../db'
import { fingerprintShare, legalHold, retentionPolicy } from '../../db/schema'
import {
  appendEvent,
  exportBundle,
  listProvenanceEventRecords,
  verifyChain,
} from '../provenance/server'
import { legalHoldPlaced, legalHoldReleased, retentionPolicySet } from '../provenance'
import { requireAdmin, type TeamScope } from '../teams/server'

export type LegalHoldInput = {
  subjectType: string
  subjectId: string
  reason: string
}

export type RetentionPolicyInput = {
  eventType: string
  retainDays: number
  action?: 'archive' | 'anonymize' | 'delete'
}

/** Place a legal hold. Retention must never act on a held subject. */
export async function placeLegalHoldRecord(scope: TeamScope, input: LegalHoldInput) {
  requireAdmin(scope)
  const subjectType = input.subjectType.trim()
  const subjectId = input.subjectId.trim()
  const reason = input.reason.trim()
  if (!subjectType || !subjectId) throw new Error('A subject type and id are required')
  if (!reason) throw new Error('A reason is required for a legal hold')

  const [existing] = await db
    .select({ id: legalHold.id })
    .from(legalHold)
    .where(
      and(
        eq(legalHold.teamId, scope.teamId),
        eq(legalHold.subjectType, subjectType),
        eq(legalHold.subjectId, subjectId),
        isNull(legalHold.releasedAt),
      ),
    )
    .limit(1)
  if (existing) return existing

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(legalHold)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        subjectType,
        subjectId,
        reason,
        placedById: scope.userId,
      })
      .returning()

    await appendEvent(
      scope,
      legalHoldPlaced({ subjectType, subjectId, holdId: row.id, reason }),
      tx,
    )

    return row
  })
}

export async function releaseLegalHoldRecord(scope: TeamScope, id: string) {
  requireAdmin(scope)
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(legalHold)
      .set({ releasedAt: new Date(), releasedById: scope.userId })
      .where(
        and(
          eq(legalHold.id, id),
          eq(legalHold.teamId, scope.teamId),
          isNull(legalHold.releasedAt),
        ),
      )
      .returning()
    if (!row) throw new Error('Active legal hold not found for this team')

    await appendEvent(
      scope,
      legalHoldReleased({ subjectType: row.subjectType, subjectId: row.subjectId, holdId: row.id }),
      tx,
    )

    return row
  })
}

export async function listLegalHoldRecords(
  scope: TeamScope,
  filters: { activeOnly?: boolean } = {},
) {
  const conditions = [eq(legalHold.teamId, scope.teamId)]
  if (filters.activeOnly) conditions.push(isNull(legalHold.releasedAt))
  return db
    .select()
    .from(legalHold)
    .where(and(...conditions))
    .orderBy(desc(legalHold.placedAt))
    .limit(200)
}

/** One rule per event family; setting it again updates the rule. */
export async function setRetentionPolicyRecord(scope: TeamScope, input: RetentionPolicyInput) {
  requireAdmin(scope)
  const eventType = input.eventType.trim()
  if (!eventType) throw new Error('An event type is required')
  if (!Number.isInteger(input.retainDays) || input.retainDays < 0) {
    throw new Error('Retention days must be a non-negative whole number')
  }
  const action = input.action ?? 'archive'

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(retentionPolicy)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        eventType,
        retainDays: input.retainDays,
        action,
        createdById: scope.userId,
      })
      .onConflictDoUpdate({
        target: [retentionPolicy.teamId, retentionPolicy.eventType],
        set: { retainDays: input.retainDays, action, updatedAt: new Date() },
      })
      .returning()

    await appendEvent(
      scope,
      retentionPolicySet({ policyId: row.id, retentionEventType: eventType, retainDays: row.retainDays, action: row.action }),
      tx,
    )

    return row
  })
}

export async function listRetentionPolicyRecords(scope: TeamScope) {
  return db
    .select()
    .from(retentionPolicy)
    .where(eq(retentionPolicy.teamId, scope.teamId))
    .orderBy(desc(retentionPolicy.updatedAt))
    .limit(200)
}

/**
 * Read-only retention report. Nothing is deleted: provenance is append-only, so
 * the report names which event families are past their retention window and
 * which subjects are protected by an active legal hold.
 */
export async function retentionReport(scope: TeamScope, at = new Date()) {
  const [policies, holds, events] = await Promise.all([
    listRetentionPolicyRecords(scope),
    listLegalHoldRecords(scope, { activeOnly: true }),
    listProvenanceEventRecords(scope),
  ])

  const held = new Set(holds.map((hold) => hold.subjectType + ':' + hold.subjectId))
  const byType = new Map<string, number>()

  for (const event of events) {
    const policy = policies.find((row) => row.eventType === event.eventType)
    if (!policy) continue
    if (held.has(event.subjectType + ':' + event.subjectId)) continue
    const ageDays = (at.getTime() - new Date(event.occurredAt).getTime()) / 86_400_000
    if (ageDays < policy.retainDays) continue
    byType.set(event.eventType, (byType.get(event.eventType) ?? 0) + 1)
  }

  return {
    generatedAt: at.toISOString(),
    activeLegalHolds: holds.length,
    eligible: [...byType].map(([eventType, count]) => {
      const policy = policies.find((row) => row.eventType === eventType)
      return {
        eventType,
        count,
        retainDays: policy?.retainDays ?? 0,
        action: policy?.action ?? 'archive',
      }
    }),
  }
}

/** Integrity report: chain validity, event volume, holds and retention rules. */
export async function integrityReport(scope: TeamScope) {
  const [chain, holds, policies, events, shares] = await Promise.all([
    verifyChain(scope),
    db
      .select({ count: sql<number>`count(*)` })
      .from(legalHold)
      .where(and(eq(legalHold.teamId, scope.teamId), isNull(legalHold.releasedAt))),
    db
      .select({ count: sql<number>`count(*)` })
      .from(retentionPolicy)
      .where(eq(retentionPolicy.teamId, scope.teamId)),
    listProvenanceEventRecords(scope),
    db
      .select({ count: sql<number>`count(*)` })
      .from(fingerprintShare)
      .where(eq(fingerprintShare.teamId, scope.teamId)),
  ])

  return {
    generatedAt: new Date().toISOString(),
    chain,
    events: events.length,
    activeLegalHolds: Number(holds[0]?.count ?? 0),
    retentionPolicies: Number(policies[0]?.count ?? 0),
    registryShares: Number(shares[0]?.count ?? 0),
    valid: chain.valid,
  }
}

/** A portable, verifiable export of the team's chain. */
export async function exportTeamBundleRecord(
  scope: TeamScope,
  input: { subjectType?: string; subjectId?: string } = {},
) {
  requireAdmin(scope)
  return exportBundle(scope, input)
}

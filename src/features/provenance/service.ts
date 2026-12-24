import { and, asc, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm'

import { db } from '../../db'
import {
  candidate,
  consentEvent,
  consentProof,
  provenanceBundle,
  provenanceEvent,
} from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { bundleChecksum, parseBundle, type ProvenanceBundle, type ProvenanceRecord } from './bundle'
import {
  CHAIN_BUNDLE_VERSION,
  GENESIS_HASH,
  canonicalize,
  chainBundleRootHash,
  eventIdempotencyKey,
  hashEvent,
  replay,
  verifyChain as verifyChainEvents,
  type ChainBundle,
  type ChainEventRecord,
  type ChainVerification,
} from './domain'
import { primaryIdentityKey, sha256Hex, type IdentityInput } from './identity'
import { holdApplies, holdExpiresAt, proofKeyFor } from './proof'

export type ConsentProofInput = {
  candidateId?: string | null
  consentEventId?: string | null
  identityKey?: string | null
  identity?: IdentityInput
  clientName: string
  requirementKey?: string | null
  rateUsd?: number | null
  scope: 'representation' | 'submission'
  validFrom: Date
  validUntil?: Date | null
  revokedAt?: Date | null
  rtrAt?: Date | null
  rtrNote?: string | null
  sourceLabel?: string | null
}

async function resolveIdentityKey(
  scope: TeamScope,
  input: ConsentProofInput,
  executor: Executor = db,
): Promise<string> {
  const explicit = input.identityKey?.trim()
  if (explicit) return explicit
  const fromIdentity = input.identity ? primaryIdentityKey(input.identity) : null
  if (fromIdentity) return fromIdentity
  if (input.candidateId) {
    const [row] = await executor
      .select({ identityKey: candidate.identityKey })
      .from(candidate)
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
      .limit(1)
    if (row?.identityKey) return row.identityKey
  }
  throw new Error('Set an identity key on the consultant before recording consent proof')
}

async function assertTeamRecords(
  scope: TeamScope,
  input: ConsentProofInput,
  executor: Executor = db,
) {
  if (input.candidateId) {
    const [row] = await executor
      .select({ id: candidate.id })
      .from(candidate)
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
      .limit(1)
    if (!row) throw new Error('Consultant not found for this team')
  }
  if (input.consentEventId) {
    const [row] = await executor
      .select({ id: consentEvent.id })
      .from(consentEvent)
      .where(and(eq(consentEvent.id, input.consentEventId), eq(consentEvent.teamId, scope.teamId)))
      .limit(1)
    if (!row) throw new Error('Consent event not found for this team')
  }
}

/** Attach a portable identity key to a bench consultant. */
export async function setCandidateIdentityRecord(
  scope: TeamScope,
  candidateId: string,
  identity: IdentityInput,
) {
  const identityKey = primaryIdentityKey(identity)
  if (!identityKey) throw new Error('At least one of resume hash, email or phone is required')

  const [row] = await db
    .update(candidate)
    .set({ identityKey, updatedAt: new Date() })
    .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
    .returning({ id: candidate.id, identityKey: candidate.identityKey })
  if (!row) throw new Error('Consultant not found for this team')
  return row
}

export async function createConsentProofRecord(scope: TeamScope, input: ConsentProofInput) {
  return db.transaction(async (tx) => {
    await assertTeamRecords(scope, input, tx)
    const identityKey = await resolveIdentityKey(scope, input, tx)
    const key = await proofKeyFor({
      identityKey,
      clientName: input.clientName,
      requirementKey: input.requirementKey ?? null,
      rateUsd: input.rateUsd ?? null,
      scope: input.scope,
      validFrom: input.validFrom,
      sourceLabel: input.sourceLabel ?? null,
    })

    const [existing] = await tx
      .select()
      .from(consentProof)
      .where(and(eq(consentProof.teamId, scope.teamId), eq(consentProof.proofKey, key)))
      .limit(1)
    if (existing) return existing

    const [row] = await tx
      .insert(consentProof)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        candidateId: input.candidateId ?? null,
        consentEventId: input.consentEventId ?? null,
        identityKey,
        clientName: input.clientName.trim(),
        requirementKey: input.requirementKey?.trim() || null,
        rateUsd: input.rateUsd ?? null,
        scope: input.scope,
        validFrom: input.validFrom,
        validUntil: input.validUntil ?? null,
        revokedAt: input.revokedAt ?? null,
        rtrAt: input.rtrAt ?? null,
        rtrNote: input.rtrNote ?? null,
        sourceLabel: input.sourceLabel ?? null,
        proofKey: key,
      })
      .returning()

    return row
  })
}

export async function listConsentProofRecords(
  scope: TeamScope,
  filters: { identityKey?: string; clientName?: string; activeOnly?: boolean } = {},
) {
  const conditions = [eq(consentProof.teamId, scope.teamId)]
  if (filters.identityKey) conditions.push(eq(consentProof.identityKey, filters.identityKey))
  if (filters.clientName) {
    conditions.push(sql`lower(${consentProof.clientName}) = ${filters.clientName.trim().toLowerCase()}`)
  }
  if (filters.activeOnly) conditions.push(isNull(consentProof.revokedAt))
  return db
    .select()
    .from(consentProof)
    .where(and(...conditions))
    .orderBy(desc(consentProof.validFrom))
    .limit(200)
}

export async function revokeConsentProofRecord(scope: TeamScope, id: string) {
  const [row] = await db
    .update(consentProof)
    .set({ revokedAt: new Date() })
    .where(and(eq(consentProof.id, id), eq(consentProof.teamId, scope.teamId)))
    .returning()
  if (!row) throw new Error('Consent proof not found')
  return row
}

export type HoldResult = { held: boolean; until: Date | null; count: number }

/** Check local proofs plus imported bundles. No cross-team table is ever read. */
export async function checkSubmissionHold(
  scope: TeamScope,
  input: { identityKey: string; clientName: string; requirementKey?: string | null; at?: Date },
): Promise<HoldResult> {
  const at = input.at ?? new Date()
  const client = input.clientName.trim().toLowerCase()
  const [proofs, bundles] = await Promise.all([
    db
      .select()
      .from(consentProof)
      .where(
        and(
          eq(consentProof.teamId, scope.teamId),
          eq(consentProof.identityKey, input.identityKey),
          sql`lower(${consentProof.clientName}) = ${client}`,
          isNull(consentProof.revokedAt),
          lte(consentProof.validFrom, at),
          or(isNull(consentProof.validUntil), gte(consentProof.validUntil, at)),
        ),
      )
      .limit(200),
    db
      .select({ payload: provenanceBundle.payload })
      .from(provenanceBundle)
      .where(and(eq(provenanceBundle.teamId, scope.teamId), eq(provenanceBundle.kind, 'import')))
      .limit(100),
  ])

  const imported: ProvenanceRecord[] = []
  for (const bundle of bundles) {
    const parsed = parseBundle(bundle.payload as unknown)
    for (const record of parsed.records) {
      if (record.identityKey !== input.identityKey) continue
      if (record.clientName.trim().toLowerCase() !== client) continue
      if (record.revokedAt || new Date(record.validFrom) > at) continue
      if (record.validUntil && new Date(record.validUntil) < at) continue
      imported.push(record)
    }
  }

  const active = [
    ...proofs.filter((proof) => holdApplies(proof.validFrom, at)).map((proof) => proof.validFrom),
    ...imported.map((record) => new Date(record.validFrom)),
  ]
  return {
    held: active.length > 0,
    count: active.length,
    until: active.length > 0 ? new Date(Math.max(...active.map((date) => holdExpiresAt(date).getTime()))) : null,
  }
}

export async function exportProvenanceBundle(
  scope: TeamScope,
  input: { sourceLabel: string; identityKey?: string },
) {
  const conditions = [eq(consentProof.teamId, scope.teamId)]
  if (input.identityKey) conditions.push(eq(consentProof.identityKey, input.identityKey))
  const rows = await db
    .select()
    .from(consentProof)
    .where(and(...conditions))
    .orderBy(desc(consentProof.validFrom))
    .limit(1000)

  const bundle: ProvenanceBundle = {
    version: 1,
    sourceLabel: input.sourceLabel,
    exportedAt: new Date().toISOString(),
    records: rows.map((row) => ({
      identityKey: row.identityKey,
      clientName: row.clientName,
      requirementKey: row.requirementKey,
      rateUsd: row.rateUsd,
      scope: row.scope,
      validFrom: row.validFrom.toISOString(),
      validUntil: row.validUntil?.toISOString() ?? null,
      revokedAt: row.revokedAt?.toISOString() ?? null,
      rtrNote: row.rtrNote,
      createdAt: row.createdAt.toISOString(),
    })),
  }
  const checksum = await bundleChecksum(bundle)
  await db
    .insert(provenanceBundle)
    .values({
      id: crypto.randomUUID(),
      teamId: scope.teamId,
      createdById: scope.userId,
      kind: 'export',
      key: checksum,
      sourceLabel: input.sourceLabel,
      payload: bundle as unknown as Record<string, unknown>,
    })
    .onConflictDoNothing()
  return { bundle, checksum }
}

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]

export type AppendEventInput = {
  subjectType: string
  subjectId: string
  eventType: string
  payload: Record<string, unknown>
  /**
   * Unique per team, so a retried write cannot fork or duplicate the chain. Must
   * identify the operation, never the attempt (no timestamps). When omitted the
   * key is derived from the canonical payload.
   */
  idempotencyKey?: string
  /** Business time. Defaults to now; a backdated event must stay in order. */
  occurredAt?: Date
}

export type ProvenanceEventRow = typeof provenanceEvent.$inferSelect

export type SubjectSelector = {
  subjectType?: string
  subjectId?: string
}

function toChainRecord(row: ProvenanceEventRow): ChainEventRecord {
  return {
    id: row.id,
    teamId: row.teamId,
    actorId: row.actorId,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    eventType: row.eventType,
    payload: row.payload,
    occurredAt: row.occurredAt.toISOString(),
    recordedAt: row.recordedAt.toISOString(),
    prevHash: row.prevHash,
    hash: row.hash,
    idempotencyKey: row.idempotencyKey,
  }
}

function subjectConditions(scope: TeamScope, input: SubjectSelector = {}) {
  const conditions = [eq(provenanceEvent.teamId, scope.teamId)]
  if (input.subjectType) conditions.push(eq(provenanceEvent.subjectType, input.subjectType))
  if (input.subjectId) conditions.push(eq(provenanceEvent.subjectId, input.subjectId))
  return conditions
}

/**
 * A key must identify one event. If the same key arrives with different content,
 * the caller has reused an operation key for a different write.
 */
function assertSameEvent(
  stored: ProvenanceEventRow,
  input: { subjectType: string; eventType: string; payload: Record<string, unknown> },
): ProvenanceEventRow {
  if (
    stored.subjectType !== input.subjectType ||
    stored.eventType !== input.eventType ||
    canonicalize(stored.payload) !== canonicalize(input.payload)
  ) {
    throw new Error(
      'Idempotency key collision: ' + stored.idempotencyKey + ' already belongs to a different event',
    )
  }
  return stored
}

/**
 * Append one event to the team's chain. The previous hash is read and the new
 * hash written inside the caller's transaction/executor, so a rollback leaves no
 * event behind. A repeated (teamId, idempotencyKey) returns the original row only
 * when it describes the same event; a reused key with different content throws.
 * Actor id comes from the server-side scope, never from the payload.
 */
export async function appendEvent(
  scope: TeamScope,
  input: AppendEventInput,
  executor: Executor = db,
): Promise<ProvenanceEventRow> {
  const subjectType = input.subjectType.trim()
  const eventType = input.eventType.trim()
  // Callers may supply an operation key; otherwise the canonical payload is the
  // identity. Neither may depend on the attempt, or a retry would fork the chain.
  const idempotencyKey =
    input.idempotencyKey?.trim() ||
    eventIdempotencyKey({
      subjectType,
      subjectId: input.subjectId,
      eventType,
      payload: input.payload,
    })

  const [existing] = await executor
    .select()
    .from(provenanceEvent)
    .where(
      and(
        eq(provenanceEvent.teamId, scope.teamId),
        eq(provenanceEvent.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1)
  if (existing) return assertSameEvent(existing, { subjectType, eventType, payload: input.payload })

  const [tail] = await executor
    .select({ hash: provenanceEvent.hash })
    .from(provenanceEvent)
    .where(eq(provenanceEvent.teamId, scope.teamId))
    .orderBy(desc(provenanceEvent.recordedAt), desc(provenanceEvent.id))
    .limit(1)

  const occurredAt = input.occurredAt ?? new Date()
  const prevHash = tail?.hash ?? GENESIS_HASH

  const [inserted] = await executor
    .insert(provenanceEvent)
    .values({
      id: crypto.randomUUID(),
      teamId: scope.teamId,
      actorId: scope.userId,
      subjectType,
      subjectId: input.subjectId,
      eventType,
      payload: input.payload,
      occurredAt,
      prevHash,
      hash: hashEvent(prevHash, input.payload, occurredAt.toISOString(), scope.userId),
      idempotencyKey,
    })
    .onConflictDoNothing({
      target: [provenanceEvent.teamId, provenanceEvent.idempotencyKey],
    })
    .returning()

  if (inserted) return inserted

  // A concurrent writer won the idempotency race; return its row only if it is ours.
  const [duplicate] = await executor
    .select()
    .from(provenanceEvent)
    .where(
      and(
        eq(provenanceEvent.teamId, scope.teamId),
        eq(provenanceEvent.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1)
  if (duplicate) return assertSameEvent(duplicate, { subjectType, eventType, payload: input.payload })

  throw new Error('Could not append provenance event')
}

/** Every event in the caller's team, oldest first: the order the chain was built in. */
export async function listProvenanceEventRecords(
  scope: TeamScope,
  input: SubjectSelector = {},
): Promise<ChainEventRecord[]> {
  const rows = await db
    .select()
    .from(provenanceEvent)
    .where(and(...subjectConditions(scope, input)))
    .orderBy(asc(provenanceEvent.recordedAt), asc(provenanceEvent.id))
  return rows.map(toChainRecord)
}

/** Replay the chain for one subject, in occurredAt order, inside one team. */
export async function replaySubject(
  scope: TeamScope,
  input: { subjectId: string; subjectType?: string },
): Promise<ChainEventRecord[]> {
  const events = await listProvenanceEventRecords(scope, {
    subjectId: input.subjectId,
    subjectType: input.subjectType,
  })
  return replay(events, input.subjectId, input.subjectType)
}

/** Verify the whole stored chain for the caller's team. */
export async function verifyChain(scope: TeamScope): Promise<ChainVerification> {
  const events = await listProvenanceEventRecords(scope)
  const valid = verifyChainEvents(events)
  return {
    valid,
    eventCount: events.length,
    ...(valid ? {} : { reason: 'Stored hash chain failed verification' }),
  }
}

/** Build a portable, self-contained bundle with a root hash over every event. */
export async function exportBundle(
  scope: TeamScope,
  input: SubjectSelector = {},
): Promise<ChainBundle> {
  const events = await listProvenanceEventRecords(scope, input)
  return {
    version: CHAIN_BUNDLE_VERSION,
    rootHash: chainBundleRootHash(events),
    exportedAt: new Date().toISOString(),
    events,
  }
}

/**
 * Offline verification: no database, no session. A bundle must be non-empty,
 * hash-linked end to end, and match its recorded root hash.
 */
export function verifyBundle(bundle: unknown): ChainVerification {
  if (typeof bundle !== 'object' || bundle === null) {
    return { valid: false, eventCount: 0, reason: 'Bundle is not an object' }
  }
  const candidate = bundle as Partial<ChainBundle>
  if (candidate.version !== CHAIN_BUNDLE_VERSION) {
    return { valid: false, eventCount: 0, reason: 'Unsupported bundle version' }
  }
  const events = candidate.events
  if (!Array.isArray(events) || events.length === 0) {
    return { valid: false, eventCount: 0, reason: 'Bundle contains no events' }
  }
  const records = events as ChainEventRecord[]
  if (!verifyChainEvents(records)) {
    return { valid: false, eventCount: records.length, reason: 'Event hash or link mismatch' }
  }
  if (chainBundleRootHash(records) !== candidate.rootHash) {
    return { valid: false, eventCount: records.length, reason: 'Bundle root hash mismatch' }
  }
  return { valid: true, eventCount: records.length }
}

export async function importProvenanceBundle(
  scope: TeamScope,
  input: { bundle: ProvenanceBundle; checksum?: string; sourceLabel?: string },
) {
  const parsed = parseBundle(input.bundle)
  const checksum = await bundleChecksum(parsed)
  if (input.checksum && input.checksum !== checksum) throw new Error('Bundle checksum mismatch')

  const sourceLabel = input.sourceLabel?.trim() || parsed.sourceLabel
  await db
    .insert(provenanceBundle)
    .values({
      id: crypto.randomUUID(),
      teamId: scope.teamId,
      createdById: scope.userId,
      kind: 'import',
      key: checksum,
      sourceLabel,
      payload: parsed as unknown as Record<string, unknown>,
    })
    .onConflictDoNothing()

  const keys = await Promise.all(
    parsed.records.map((record, index) =>
      sha256Hex(checksum + ':' + index + ':' + record.identityKey),
    ),
  )
  if (parsed.records.length > 0) {
    await db
      .insert(consentProof)
      .values(
        parsed.records.map((record, index) => ({
          id: crypto.randomUUID(),
          teamId: scope.teamId,
          createdById: scope.userId,
          candidateId: null,
          consentEventId: null,
          identityKey: record.identityKey,
          clientName: record.clientName,
          requirementKey: record.requirementKey ?? null,
          rateUsd: record.rateUsd ?? null,
          scope: record.scope,
          validFrom: new Date(record.validFrom),
          validUntil: record.validUntil ? new Date(record.validUntil) : null,
          revokedAt: record.revokedAt ? new Date(record.revokedAt) : null,
          rtrAt: null,
          rtrNote: record.rtrNote ?? null,
          sourceLabel,
          proofKey: keys[index],
        })),
      )
      .onConflictDoNothing()
  }
  return { imported: parsed.records.length, checksum }
}

import { and, desc, eq, gte, isNull, lte, ne } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, fingerprintShare, registryHit } from '../../db/schema'
import { appendEvent } from '../provenance/server'
import { registryFingerprintPublished, registryFingerprintWithdrawn } from '../provenance'
import type { TeamScope } from '../teams/server'
import {
  clientFingerprint,
  identityFingerprint,
  normalizeWindow,
  teamPseudonym,
  windowsOverlap,
} from './domain'

export type PublishFingerprintInput = {
  candidateId?: string
  identityKey?: string
  clientName: string
  windowStart: Date
  windowEnd: Date
}

export type RegistryQueryInput = {
  candidateId?: string
  identityKey?: string
  clientName: string
  queryStart: Date
  queryEnd: Date
}

export type RegistryMatch = {
  teamPseudonym: string
  windowStart: string
  windowEnd: string
  /** Always a warning, never a claim of global protection. */
  warning: string
}

async function resolveIdentityKey(
  scope: TeamScope,
  input: { candidateId?: string; identityKey?: string },
): Promise<{ candidateId: string | null; identityKey: string }> {
  if (input.candidateId) {
    const [row] = await db
      .select({ id: candidate.id, identityKey: candidate.identityKey })
      .from(candidate)
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
      .limit(1)
    if (!row) throw new Error('Consultant not found for this team')
    if (!row.identityKey) throw new Error('Set an identity key on the consultant first')
    return { candidateId: row.id, identityKey: row.identityKey }
  }
  const key = input.identityKey?.trim()
  if (!key) throw new Error('A consultant id or identity key is required')
  return { candidateId: null, identityKey: key }
}

/**
 * Publish one opt-in fingerprint. The client PII never leaves this function: only
 * salted hashes, a pseudonym and a window are persisted.
 */
export async function publishFingerprintRecord(scope: TeamScope, input: PublishFingerprintInput) {
  const clientName = input.clientName.trim()
  if (!clientName) throw new Error('A client name is required')
  const window = normalizeWindow(input.windowStart, input.windowEnd)
  const identity = await resolveIdentityKey(scope, input)

  const fingerprint = identityFingerprint(identity.identityKey)
  const client = clientFingerprint(clientName)
  const pseudonym = teamPseudonym(scope.teamId)

  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(fingerprintShare)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        publishedById: scope.userId,
        fingerprint,
        clientFingerprint: client,
        windowStart: window.start,
        windowEnd: window.end,
        teamPseudonym: pseudonym,
      })
      .onConflictDoNothing({
        target: [
          fingerprintShare.teamId,
          fingerprintShare.fingerprint,
          fingerprintShare.clientFingerprint,
          fingerprintShare.windowStart,
        ],
      })
      .returning()

    let row = inserted
    if (!row) {
      const [existing] = await tx
        .select()
        .from(fingerprintShare)
        .where(
          and(
            eq(fingerprintShare.teamId, scope.teamId),
            eq(fingerprintShare.fingerprint, fingerprint),
            eq(fingerprintShare.clientFingerprint, client),
            eq(fingerprintShare.windowStart, window.start),
          ),
        )
        .limit(1)
      if (!existing) throw new Error('Could not publish the fingerprint')
      row = existing
    }

    if (inserted) {
      await appendEvent(
        scope,
        registryFingerprintPublished({
          subjectId: identity.candidateId ?? identity.identityKey,
          shareId: row.id,
          clientFingerprint: row.clientFingerprint,
          windowStart: row.windowStart,
          windowEnd: row.windowEnd,
        }),
        tx,
      )
    }

    return row
  })
}

/** Withdrawal is a soft delete: past queries can still be explained. */
export async function withdrawFingerprintRecord(scope: TeamScope, shareId: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(fingerprintShare)
      .set({ revokedAt: new Date() })
      .where(and(eq(fingerprintShare.id, shareId), eq(fingerprintShare.teamId, scope.teamId)))
      .returning()
    if (!row) throw new Error('Fingerprint not found for this team')

    await appendEvent(
      scope,
      registryFingerprintWithdrawn({ fingerprint: row.fingerprint, shareId: row.id, clientFingerprint: row.clientFingerprint }),
      tx,
    )

    return row
  })
}

/** The caller's own shares, for audit and withdrawal. */
export async function listFingerprintRecords(scope: TeamScope) {
  return db
    .select()
    .from(fingerprintShare)
    .where(eq(fingerprintShare.teamId, scope.teamId))
    .orderBy(desc(fingerprintShare.publishedAt))
    .limit(200)
}

/**
 * Query the registry for overlapping windows. Only pseudonymous hits and windows
 * come back; a hit is labelled in-firm plus opt-in registry, never as global truth.
 */
export async function queryRegistry(
  scope: TeamScope,
  input: RegistryQueryInput,
): Promise<RegistryMatch[]> {
  const clientName = input.clientName.trim()
  if (!clientName) throw new Error('A client name is required')
  const queryWindow = normalizeWindow(input.queryStart, input.queryEnd)
  const identity = await resolveIdentityKey(scope, input)
  const fingerprint = identityFingerprint(identity.identityKey)
  const client = clientFingerprint(clientName)

  const shares = await db
    .select({
      id: fingerprintShare.id,
      teamPseudonym: fingerprintShare.teamPseudonym,
      windowStart: fingerprintShare.windowStart,
      windowEnd: fingerprintShare.windowEnd,
    })
    .from(fingerprintShare)
    .where(
      and(
        eq(fingerprintShare.fingerprint, fingerprint),
        eq(fingerprintShare.clientFingerprint, client),
        ne(fingerprintShare.teamId, scope.teamId),
        isNull(fingerprintShare.revokedAt),
        lte(fingerprintShare.windowStart, queryWindow.end),
        gte(fingerprintShare.windowEnd, queryWindow.start),
      ),
    )
    .limit(50)

  const overlaps = shares.filter((share) =>
    windowsOverlap(
      { start: share.windowStart, end: share.windowEnd },
      queryWindow,
    ),
  )

  if (overlaps.length > 0) {
    await db.insert(registryHit).values(
      overlaps.map((share) => ({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        queriedById: scope.userId,
        fingerprint,
        clientFingerprint: client,
        matchedWindowStart: share.windowStart,
        matchedWindowEnd: share.windowEnd,
      })),
    )
  }

  return overlaps.map((share) => ({
    teamPseudonym: share.teamPseudonym,
    windowStart: share.windowStart.toISOString(),
    windowEnd: share.windowEnd.toISOString(),
    warning: 'Opt-in registry hit for the same hashed identity, client and overlapping window',
  }))
}

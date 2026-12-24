import { createHash } from 'node:crypto'

export const GENESIS_HASH = '0'.repeat(64)
export const CHAIN_BUNDLE_VERSION = 1

/** The payload is the only business data covered by the event hash. */
export type ProvenancePayload = Record<string, unknown>

/** The fields every chain event must expose. Columns outside this set are not hashed. */
export type ChainEvent = {
  id: string
  actorId: string
  payload: ProvenancePayload
  occurredAt: string
  prevHash: string
  hash: string
}

/** Complete persisted event shape, as used by the export bundle. */
export type ChainEventRecord = ChainEvent & {
  teamId: string
  subjectType: string
  subjectId: string
  eventType: string
  recordedAt: string
  idempotencyKey: string
}

export type ChainBundle = {
  version: typeof CHAIN_BUNDLE_VERSION
  rootHash: string
  exportedAt: string
  events: ChainEventRecord[]
}

export type ChainVerification = {
  valid: boolean
  eventCount: number
  reason?: string
}

function stable(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(stable)
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, stable(record[key])]))
  }
  return value
}

/** Canonical JSON for hashing: recursively sorted keys, no incidental key-order dependence. */
export function canonicalize(value: unknown): string {
  return JSON.stringify(stable(value))
}

/**
 * Deterministic idempotency key for one operation, stable across retries. The
 * payload is canonicalized, so key order and incidental formatting do not matter.
 */
export function eventIdempotencyKey(input: {
  subjectType: string
  subjectId: string
  eventType: string
  payload: ProvenancePayload
}): string {
  const digest = createHash('sha256').update(canonicalize(input.payload)).digest('hex')
  return 'v1:' + input.subjectType + ':' + input.subjectId + ':' + input.eventType + ':' + digest
}

/**
 * The one hash formula for every event:
 *   sha256(prevHash + canonicalize(payload) + occurredAt + actorId)
 * occurredAt is an ISO-8601 string; actorId comes from the session/token, never a tool argument.
 */
export function hashEvent(
  prevHash: string,
  payload: ProvenancePayload,
  occurredAt: string,
  actorId: string,
): string {
  return createHash('sha256')
    .update(prevHash + canonicalize(payload) + occurredAt + actorId)
    .digest('hex')
}

/** Build one append-only event. The hash covers the payload, time and actor, not the id. */
export function makeEvent<
  T extends { id: string; actorId: string; payload: ProvenancePayload; occurredAt: string },
>(event: T, prevHash = GENESIS_HASH): T & { prevHash: string; hash: string } {
  return {
    ...event,
    prevHash,
    hash: hashEvent(prevHash, event.payload, event.occurredAt, event.actorId),
  }
}

/** Verify every hash, every link to the previous hash, the genesis start and unique ids. */
export function verifyChain(events: readonly ChainEvent[]): boolean {
  if (events.length === 0) return true
  const ids = new Set<string>()
  for (const event of events) {
    if (ids.has(event.id)) return false
    ids.add(event.id)
  }
  if (events[0].prevHash !== GENESIS_HASH) return false
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i]
    const expectedPrev = i === 0 ? GENESIS_HASH : events[i - 1].hash
    if (event.prevHash !== expectedPrev) return false
    if (hashEvent(event.prevHash, event.payload, event.occurredAt, event.actorId) !== event.hash) return false
    if (i > 0 && events[i - 1].occurredAt > event.occurredAt) return false
  }
  return true
}

type SubjectFields = { subjectId?: string; subjectType?: string }

/** Ordered events for one subject, optionally narrowed by subject type. */
export function replay<T extends ChainEvent>(
  events: readonly T[],
  subjectId: string,
  subjectType?: string,
): T[] {
  return events
    .filter((event) => {
      const scoped = event as T & SubjectFields
      return (
        scoped.subjectId === subjectId &&
        (subjectType === undefined || scoped.subjectType === subjectType)
      )
    })
    .slice()
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
}

/** Latest recorded value for a payload field; null when never recorded. */
export function latestValue<T extends ChainEvent>(
  events: readonly T[],
  subjectId: string,
  field: string,
  subjectType?: string,
): unknown | null {
  const ordered = subjectType === undefined ? replay(events, subjectId) : replay(events, subjectId, subjectType)
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const value = ordered[i].payload[field]
    if (value !== undefined) return value
  }
  return null
}

/**
 * Root hash of a portable bundle. It covers the full canonical event list, including
 * the metadata columns, so an offline verifier detects changes a per-event hash would miss.
 */
export function chainBundleRootHash(events: readonly ChainEvent[]): string {
  return createHash('sha256').update(canonicalize(events)).digest('hex')
}

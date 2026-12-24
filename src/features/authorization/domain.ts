/**
 * Pure authorization and rate rules. No database, clock or network here: callers
 * pass the instant they are asking about, so every guard is reproducible.
 */

export type AuthorizationScope = 'representation' | 'submission'

export type AuthorizationRecord = {
  scope: AuthorizationScope
  clientName: string
  rateUsd: number | null
  validFrom: Date
  validUntil: Date | null
  revokedAt?: Date | null
}

export type AuthorizationCheck = {
  clientName: string
  rateUsd: number
  at: Date
}

/** A record is active when it has not been revoked and `at` is inside its window. */
export function isActiveAt(record: AuthorizationRecord, at: Date): boolean {
  if (record.revokedAt) return false
  if (record.validFrom.getTime() > at.getTime()) return false
  if (record.validUntil !== null && record.validUntil.getTime() < at.getTime()) return false
  return true
}

export const AUTHORIZATION_EXPIRING_SOON_DAYS = 30

const EXPIRY_DAY_MS = 24 * 60 * 60 * 1000

/** Whole days from `at` until the record window ends; null when it has no end date. */
export function daysUntilExpiry(record: AuthorizationRecord, at: Date): number | null {
  if (record.validUntil === null) return null
  return Math.floor((record.validUntil.getTime() - at.getTime()) / EXPIRY_DAY_MS)
}

/**
 * True when a currently-active record ends within the warning window.
 * A record ending exactly at `at` is still active (see isActiveAt) and
 * therefore expiring now; no-end-date records never expire.
 */
export function isExpiringSoon(
  record: AuthorizationRecord,
  at: Date,
  withinDays: number = AUTHORIZATION_EXPIRING_SOON_DAYS,
): boolean {
  if (!isActiveAt(record, at)) return false
  if (record.validUntil === null) return false
  return record.validUntil.getTime() <= at.getTime() + withinDays * EXPIRY_DAY_MS
}

function sameClient(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/**
 * A commercial submission authorization must explicitly cover submission scope,
 * the recipient and the agreed rate when the authorization names one.
 */
export function consentCoversSubmission(
  record: AuthorizationRecord,
  input: AuthorizationCheck,
): boolean {
  if (record.scope !== 'submission') return false
  if (!isActiveAt(record, input.at)) return false
  if (!sameClient(record.clientName, input.clientName)) return false
  if (record.rateUsd !== null && record.rateUsd !== input.rateUsd) return false
  return true
}

/**
 * A recorded representation authorization is sufficient to start the workflow:
 * the submission service derives a separate submission consent from it. Both
 * scopes still have to name the same client and window.
 */
export function hasActiveAuthorization(
  records: readonly AuthorizationRecord[],
  input: AuthorizationCheck,
): boolean {
  return records.some(
    (record) =>
      isActiveAt(record, input.at) &&
      sameClient(record.clientName, input.clientName) &&
      (record.rateUsd === null || record.rateUsd === input.rateUsd),
  )
}

export type RateRecordLike = {
  amount: number
  effectiveFrom: Date | null
  effectiveUntil: Date | null
}

/** The rate in force at `at`: latest effective start, within its end date. */
export function validRateAt<T extends RateRecordLike>(
  records: readonly T[],
  at: Date,
): T | null {
  const candidates = records.filter((record) => {
    if (record.effectiveFrom !== null && record.effectiveFrom.getTime() > at.getTime()) return false
    if (record.effectiveUntil !== null && record.effectiveUntil.getTime() < at.getTime()) return false
    return true
  })

  candidates.sort((a, b) => {
    const left = a.effectiveFrom?.getTime() ?? Number.NEGATIVE_INFINITY
    const right = b.effectiveFrom?.getTime() ?? Number.NEGATIVE_INFINITY
    return right - left
  })

  return candidates[0] ?? null
}

export function rateAmountAt(records: readonly RateRecordLike[], at: Date): number | null {
  return validRateAt(records, at)?.amount ?? null
}

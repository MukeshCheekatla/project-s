/**
 * Freshness rules for consultant facts (availability, rate, work authorization).
 *
 * A fact that has not been confirmed recently must never be treated as
 * eligible. It becomes Unknown instead, which asks a human to confirm it
 * before a submission (T1.4).
 */

/** Days after which an unconfirmed consultant fact stops counting as fresh. */
export const CONSULTANT_FACT_STALE_AFTER_DAYS = 40

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * True when a recorded confirmation is older than the threshold.
 * No timestamp means no freshness claim was recorded, so nothing is marked
 * stale here; callers that always persist the timestamp still get the check.
 */
export function isConsultantFactStale(
  confirmedAt: Date | string | null | undefined,
  now: Date,
  staleAfterDays: number = CONSULTANT_FACT_STALE_AFTER_DAYS,
): boolean {
  if (!confirmedAt) return false
  const at = confirmedAt instanceof Date ? confirmedAt : new Date(confirmedAt)
  if (Number.isNaN(at.getTime())) return false
  return now.getTime() - at.getTime() > staleAfterDays * DAY_MS
}

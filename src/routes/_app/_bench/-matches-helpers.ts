/**
 * Presentation helpers for the Matches table. The scorer
 * (discovery/matching.ts scoreCandidateForJob) already returns a 0-100
 * score with human-readable reasons and gaps; these only reformat that
 * data for display - no scoring rules live here.
 */

/** Score badge text on its 0-100 scale, e.g. "82 / 100". */
export function formatMatchScore(score: number): string {
  const rounded = Number.isFinite(score) ? Math.round(score) : 0
  const clamped = Math.min(100, Math.max(0, rounded))
  return clamped + " / 100"
}

/**
 * Short factor names behind the strongest reasons, for the label under the
 * score. Scorer reasons are prefixed ("Skills: Java, ...", "Experience:
 * 12 yrs"); prefix-less reasons ("Rate within budget") are their own label.
 * Duplicates collapse and at most `limit` labels come back, in order.
 */
export function topReasonFactors(reasons: readonly string[], limit = 2): string[] {
  const factors: string[] = []
  for (const reason of reasons) {
    const text = reason.trim()
    if (!text) continue
    const colon = text.indexOf(":")
    const label = (colon > 0 ? text.slice(0, colon) : text).trim()
    if (label && !factors.includes(label)) factors.push(label)
    if (factors.length >= limit) break
  }
  return factors
}

/**
 * Gap labels for the muted "Missing:" line. The scorer already writes
 * "Missing skills: ..." for the skills gap; strip that leading word so the
 * line reads "Missing: skills: Kafka" instead of repeating it.
 */
export function formatGaps(gaps: readonly string[]): string[] {
  return gaps
    .map((gap) => gap.trim().replace(/^missing\s+/i, ""))
    .filter(Boolean)
}

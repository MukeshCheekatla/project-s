const BENCH_PROFILE_FIELDS = ['candidateName', 'technology', 'location', 'rate'] as const

/** Sheet columns that hold consultant profile values, not submission-owned values. */
export function benchProfileFieldsIn(patch: Record<string, unknown>): string[] {
  return BENCH_PROFILE_FIELDS.filter((key) => patch[key] !== undefined)
}

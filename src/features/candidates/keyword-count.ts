export type KeywordCount = { keyword: string; count: number }

/** Split free-form keyword input (lines, commas, semicolons) into deduped terms. */
export function parseKeywordTerms(input: string): string[] {
  const seen = new Set<string>()
  const terms: string[] = []
  for (const part of input.split(/[\n,;]+/)) {
    const term = part.trim().replace(/^["']|["']$/g, "").trim()
    if (!term) continue
    const key = term.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    terms.push(term)
  }
  return terms
}

/**
 * Count case-insensitive substring occurrences of each term in text.
 * Terms are deduped case-insensitively (first spelling wins); blank terms are skipped.
 * Counting is non-overlapping, matching a simple split-based occurrence count.
 */
export function countKeywords(text: string, keywords: string[]): KeywordCount[] {
  const haystack = (text ?? "").toLowerCase()
  const seen = new Set<string>()
  const results: KeywordCount[] = []
  for (const raw of keywords) {
    const keyword = raw.trim()
    if (!keyword) continue
    const key = keyword.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    results.push({ keyword, count: haystack.split(key).length - 1 })
  }
  return results
}

export type CandidateKeywordSource = {
  fullName?: string | null
  title?: string | null
  skills?: string[] | null
  location?: string | null
  workAuthorization?: string | null
  notes?: string | null
  customFields?: Record<string, string> | null
  resumeText?: string | null
}

/** Flatten a candidate profile plus stored resume text into one searchable text. */
export function buildCandidateKeywordText(source: CandidateKeywordSource): string {
  const parts: string[] = []
  const push = (value?: string | null) => {
    const trimmed = value?.trim()
    if (trimmed) parts.push(trimmed)
  }
  push(source.fullName)
  push(source.title)
  if (source.skills?.length) parts.push(source.skills.join("\n"))
  push(source.location)
  push(source.workAuthorization)
  push(source.notes)
  if (source.customFields) {
    for (const value of Object.values(source.customFields)) push(value)
  }
  push(source.resumeText)
  return parts.join("\n")
}
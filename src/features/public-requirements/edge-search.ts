import { openMemoryIndex } from "@edge-search/memory"
import type { SearchSchema } from "@edge-search/core"

import type { PublicRequirement } from "@/api/public"

/**
 * Bounded pilot (docs/research/edge-search-evaluation.md): public listing only.
 * Postgres via listPublicRequirements remains the source of truth; the
 * in-memory BM25 index is a disposable read model built from its rows.
 * Team bench/discovery search is intentionally NOT routed through this.
 */
export type PublicRequirementIndexDoc = {
  id: string
  title: string
  description: string
  location: string
  skillsText: string
  companyText: string
  employmentType: string
  workMode: string
  rateUsd: number | null
  publishedAt: string
}

export const publicRequirementSearchSchema: SearchSchema<PublicRequirementIndexDoc> = {
  id: "id",
  fields: {
    title: { weight: 6 },
    skillsText: { weight: 4 },
    companyText: { weight: 3 },
    location: { weight: 2 },
    description: { weight: 1 },
  },
  filterable: ["employmentType", "workMode"],
  facets: ["employmentType", "workMode"],
  sortable: ["publishedAt", "title", "rateUsd"],
}

export function isPublicEdgeSearchPilotEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const value = env.PROJECTS_PUBLIC_EDGE_SEARCH?.trim().toLowerCase()
  return value === "1" || value === "true"
}

/**
 * The pilot only handles plain public queries (terms and quoted phrases).
 * Anything using Project S boolean operators/wildcards falls back to the
 * existing SQL path so semantics never silently change under the flag.
 */
export function isPlainPublicQuery(q: string): boolean {
  const value = q.trim()
  if (!value) return false
  return !/(\bAND\b|\bOR\b|\bNOT\b|\||\(|\)|\*)/.test(value)
}

export function toPublicRequirementIndexDoc(
  row: PublicRequirement,
): PublicRequirementIndexDoc {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? "",
    location: row.location ?? "",
    skillsText: row.skills.join(" "),
    companyText: row.postedByCompany?.name ?? "",
    employmentType: row.employmentType,
    workMode: row.workMode ?? "",
    rateUsd: row.rateUsd,
    publishedAt: row.publishedAt ?? "",
  }
}

/** Stable content signature: any projected-field change rebuilds the index. */
export function publicRequirementIndexSignature(rows: PublicRequirement[]): string {
  const payload = JSON.stringify(
    rows.map((r) => [
      r.id,
      r.title,
      r.description,
      r.location,
      r.postedByCompany?.name ?? null,
      r.skills,
      r.employmentType,
      r.workMode,
      r.rateUsd,
      r.publishedAt,
      r.expiresAt,
    ]),
  )
  let hash = 0x811c9dc5
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `v1-${(hash >>> 0).toString(16)}-${rows.length}`
}

export type PublicEdgeSearchResult = {
  rows: PublicRequirement[]
  total: number
  tookMs: number
  suggestion: string | null
}

export async function searchPublicRequirementsWithEdge(
  pool: PublicRequirement[],
  q: string,
  filters: { type: string; mode: string },
): Promise<PublicEdgeSearchResult> {
  const started = performance.now()
  const docs = pool.map(toPublicRequirementIndexDoc)
  const index = await openMemoryIndex(
    {
      version: publicRequirementIndexSignature(pool),
      load: async () => docs,
    },
    "public-requirements-pilot",
    publicRequirementSearchSchema,
  )
  const result = await index.search({
    q,
    limit: 50,
    filters: {
      employmentType: filters.type === "all" ? undefined : filters.type,
      workMode: filters.mode === "all" ? undefined : filters.mode,
    },
    facets: ["employmentType", "workMode"],
  })
  const byId = new Map(pool.map((r) => [r.id, r]))
  const rows = result.hits
    .map((hit) => byId.get(hit.id))
    .filter((r): r is PublicRequirement => r != null)
  const suggestion = (result as { suggestion?: unknown }).suggestion
  return {
    rows,
    total: result.total,
    tookMs: Math.max(0, Math.round(performance.now() - started)),
    suggestion: typeof suggestion === "string" && suggestion ? suggestion : null,
  }
}

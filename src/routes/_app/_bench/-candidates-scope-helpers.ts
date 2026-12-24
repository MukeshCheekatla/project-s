/**
 * Scope handling for the in-app Candidates (talent search) page: "My team"
 * (the default, team-scoped discovery search) versus "All public talent"
 * (the cross-employer public consultant listing). Pure URL/filter glue —
 * both server reads already exist; this only decides which one a given
 * page state maps to.
 */

export type TalentScope = "team" | "public"

/** URL param -> scope. Anything but the exact "public" token is the default team scope. */
export function parseTalentScope(value: unknown): TalentScope {
  return value === "public" ? "public" : "team"
}

/** The page filter fields the public listing understands, in public-fn shape. */
export type TalentSearchFilters = {
  q: string
  mode: string
  visa: string
  state: string
  city: string
  sort: string
  page: number
  pageSize: number
}

export type PublicTalentFilters = {
  q: string
  skills: string
  mode: "all" | "onsite" | "remote" | "hybrid"
  visa: string
  state: string
  city: string
  minRate: string
  sort: PublicTalentSort
  page: number
  pageSize: number
}

/** Public listing orderings backed by real server ordering (candidates/public PublicConsultantSort). */
export type PublicTalentSort = "updatedAt.desc" | "rateUsd.asc" | "rateUsd.desc" | "experienceYears.desc"

const PUBLIC_SORTS = ["updatedAt.desc", "rateUsd.asc", "rateUsd.desc", "experienceYears.desc"] as const

/** Page sort param -> a public ordering. Team-only sorts (e.g. by name) fall back to recency. */
export function publicSortFromSearch(sort: string): PublicTalentSort {
  return (PUBLIC_SORTS as readonly string[]).includes(sort)
    ? (sort as PublicTalentSort)
    : "updatedAt.desc"
}

const PUBLIC_MODES = ["onsite", "remote", "hybrid"] as const

/**
 * Page search -> public listing filters. The page has no skills or min-rate
 * inputs (its keyword already matches public skills text), and its mode
 * "any" is the public listing's "all". Posted/availability have no public
 * counterpart and are cleared by the caller when switching scope; the sort
 * maps through publicSortFromSearch (team-only sorts fall back to recency).
 */
export function publicFiltersFromSearch(search: TalentSearchFilters): PublicTalentFilters {
  return {
    q: search.q,
    skills: "",
    mode: (PUBLIC_MODES as readonly string[]).includes(search.mode)
      ? (search.mode as PublicTalentFilters["mode"])
      : "all",
    visa: search.visa,
    state: search.state,
    city: search.city,
    minRate: "",
    sort: publicSortFromSearch(search.sort),
    page: search.page,
    pageSize: search.pageSize,
  }
}

import { z } from "zod"

/**
 * The candidate search page's URL contract. It maps onto discovery's search,
 * which owns the query. No server function lives here: the route calls
 * discovery directly, so there is one implementation of search, not two.
 */
export const candidateSearchSchema = z.object({
  q: z.string().trim().max(200).default(""),
  posted: z.enum(["any", "24h", "7d", "30d"]).default("any"),
  state: z.string().trim().max(40).default(""),
  city: z.string().trim().max(80).default(""),
  mode: z.enum(["any", "remote", "onsite", "hybrid"]).default("any"),
  visa: z.string().trim().max(40).default(""),
  availability: z
    .enum(["all", "available", "on_project", "on_hold", "unavailable"])
    .default("all"),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
  sort: z
    .enum([
      "updatedAt.desc",
      "updatedAt.asc",
      "fullName.desc",
      "fullName.asc",
      "rateUsd.desc",
      "rateUsd.asc",
      "experienceYears.desc",
      "experienceYears.asc",
    ])
    .default("updatedAt.desc"),
})

export type CandidateSearch = z.infer<typeof candidateSearchSchema>

export const DEFAULT_CANDIDATE_SEARCH: CandidateSearch = {
  q: "",
  posted: "any",
  state: "",
  city: "",
  mode: "any",
  visa: "",
  availability: "all",
  page: 1,
  pageSize: 20,
  sort: "updatedAt.desc",
}

/** Page filters -> discovery search filters. The only rename is mode -> workMode. */
export function toConsultantSearch(search: CandidateSearch) {
  return {
    q: search.q,
    posted: search.posted,
    state: search.state,
    city: search.city,
    workMode: search.mode,
    visa: search.visa,
    availability: search.availability,
    status: "all" as const,
    page: search.page,
    pageSize: search.pageSize,
    sort: search.sort,
    limit: search.pageSize,
    offset: (search.page - 1) * search.pageSize,
  }
}

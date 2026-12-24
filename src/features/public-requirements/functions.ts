import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { z } from "zod"

import { enforceRateLimit, RATE_WINDOW } from "@/lib/rate-limit"

/** URL/filter shape shared by the landing list, workspace table and detail. */
export const requirementFiltersSchema = z.object({
  q: z.string().trim().max(100).default(""),
  skills: z.string().trim().max(200).default(""),
  type: z.enum(["all", "c2c", "w2", "c2h", "fulltime"]).default("all"),
  mode: z.enum(["all", "remote", "onsite", "hybrid"]).default("all"),
  location: z.string().trim().max(120).default(""),
  company: z.string().trim().max(120).default(""),
  state: z.string().trim().max(80).default(""),
  city: z.string().trim().max(80).default(""),
  minRate: z.string().trim().max(10).default(""),
  maxRate: z.string().trim().max(10).default(""),
  posted: z.enum(["any", "24h", "3d", "5d", "7d", "14d", "15d", "30d"]).default("any"),
  visa: z.string().trim().max(40).default(""),
  experience: z.enum(["all", "entry", "mid", "senior"]).default("all"),
  // Jobshorn parity params (see discovery/matching.ts mapping table).
  workType: z.enum(["any", "remote", "hybrid", "onsite", "travel"]).default("any"),
  jobType: z.enum(["all", "fulltime", "w2", "c2h-w2", "c2c", "c2h-c2c", "contract1099", "parttime", "temporary", "internship", "commission", "fraction"]).default("all"),
  education: z.enum(["all", "highschool", "associate", "bachelor", "master", "doctorate"]).default("all"),
  compensation: z.enum(["all", "h15", "h30", "h45", "h60", "h80", "h100", "y24000", "y35000", "y60000", "y80000", "y100000", "y125000", "y150000"]).default("all"),
  securityClearance: z.enum(["all", "confidential", "secret", "top-secret", "sensitive", "public-trust", "homeland-security", "dept-of-energy", "ts-sci", "ts-sci-polygraph", "intelligence", "q-clearance", "l-clearance", "yankee-white", "sap"]).default("all"),
  category: z.string().trim().max(80).default(""),
  experienceLevel: z.enum(["all", "entry", "mid", "senior", "lead", "manager", "executive"]).default("all"),
})

export type RequirementFilters = z.infer<typeof requirementFiltersSchema>

export const DEFAULT_REQUIREMENT_FILTERS: RequirementFilters = {
  q: "",
  skills: "",
  type: "all",
  mode: "all",
  location: "",
  company: "",
  state: "",
  city: "",
  minRate: "",
  maxRate: "",
  posted: "any",
  visa: "",
  experience: "all",
  workType: "any",
  jobType: "all",
  education: "all",
  compensation: "all",
  securityClearance: "all",
  category: "",
  experienceLevel: "all",
}

/** The one search object every public requirements link passes. */
export const PUBLIC_LIST_SEARCH = {
  ...DEFAULT_REQUIREMENT_FILTERS,
  page: 1,
  pageSize: 20,
  sort: "publishedAt.desc",
}

/**
 * Unauthenticated abuse controls. These GET handlers are public and the job
 * detail payload carries the recruiter/company contact email, so per-IP caps
 * bound harvesting by enumerating ids/slugs (pageSize caps alone do not):
 * humans view a handful of details per hour, hence 60/hour for detail and
 * 120/hour for lists, per IP. The /api/public/* HTTP path has its own limiter
 * (src/api/public.ts); this covers the server-fn path. In-memory per-process,
 * defense in depth like the candidate limits. Clients with no IP headers
 * share the "unknown" bucket, which still caps header-less abuse collectively.
 */
export const PUBLIC_JOB_DETAIL_LIMIT_PER_HOUR = 120
export const PUBLIC_JOB_LIST_LIMIT_PER_HOUR = 600
export const PUBLIC_JOB_DETAIL_WINDOW_MS = RATE_WINDOW.hour
export const PUBLIC_JOB_LIST_WINDOW_MS = RATE_WINDOW.hour

/** First x-forwarded-for hop, then x-real-ip, else the shared unknown bucket. */
export function clientIpFromHeaders(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  if (forwarded) return forwarded
  return headers.get("x-real-ip")?.trim() || "unknown"
}

export function publicJobDetailRateLimitKey(ip: string): string {
  return `public-job-detail:${ip}`
}
export function publicJobListRateLimitKey(ip: string): string {
  return `public-job-list:${ip}`
}

function enforcePublicJobDetailRateLimit(): void {
  enforceRateLimit(
    publicJobDetailRateLimitKey(clientIpFromHeaders(getRequestHeaders())),
    PUBLIC_JOB_DETAIL_LIMIT_PER_HOUR,
    PUBLIC_JOB_DETAIL_WINDOW_MS,
  )
}

function enforcePublicJobListRateLimit(): void {
  enforceRateLimit(
    publicJobListRateLimitKey(clientIpFromHeaders(getRequestHeaders())),
    PUBLIC_JOB_LIST_LIMIT_PER_HOUR,
    PUBLIC_JOB_LIST_WINDOW_MS,
  )
}

/** Real data only: delegates to the existing public listing in src/api/public.ts. */
export const listPublicRequirementsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => requirementFiltersSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    try {
      enforcePublicJobListRateLimit()
      const { listPublicRequirements, parsePublicRequirementFilters } =
        await import("@/api/public")
      const {
        isPlainPublicQuery,
        isPublicEdgeSearchPilotEnabled,
        searchPublicRequirementsWithEdge,
      } = await import("./edge-search")
      if (
        isPublicEdgeSearchPilotEnabled() &&
        data.q.trim() &&
        isPlainPublicQuery(data.q)
      ) {
        try {
          const pool = await listPublicRequirements(
            parsePublicRequirementFilters({
              q: "",
              skills: data.skills,
              employmentType: data.type,
              workMode: data.mode,
              location: data.location,
              company: data.company,
              state: data.state,
              city: data.city,
              minRate: data.minRate,
              maxRate: data.maxRate,
              posted: data.posted,
              visa: data.visa, experience: data.experience, workType: data.workType, jobType: data.jobType, education: data.education, compensation: data.compensation, securityClearance: data.securityClearance, category: data.category, experienceLevel: data.experienceLevel,
              limit: "50",
            }),
          )
          const searched = await searchPublicRequirementsWithEdge(pool, data.q, {
            type: data.type,
            mode: data.mode,
          })
          return {
            ok: true as const,
            rows: searched.rows,
            message: null as string | null,
            pilot: {
              enabled: true as const,
              total: searched.total,
              tookMs: searched.tookMs,
              suggestion: searched.suggestion,
            },
          }
        } catch {
          // Disposable read model: fall through to the Postgres path below.
        }
      }
      const rows = await listPublicRequirements(
        parsePublicRequirementFilters({
          q: data.q,
          skills: data.skills,
          employmentType: data.type,
          workMode: data.mode,
          location: data.location,
          company: data.company,
          state: data.state,
          city: data.city,
          minRate: data.minRate,
          maxRate: data.maxRate,
          posted: data.posted,
          visa: data.visa, experience: data.experience, workType: data.workType, jobType: data.jobType, education: data.education, compensation: data.compensation, securityClearance: data.securityClearance, category: data.category, experienceLevel: data.experienceLevel,
          limit: "50",
        }),
      )
      return { ok: true as const, rows, message: null as string | null }
    } catch {
      return { ok: false as const, rows: [], message: "Could not load requirements right now." }
    }
  })

const REQUIREMENT_SORTS = [
  "publishedAt.desc",
  "publishedAt.asc",
  "title.asc",
  "title.desc",
  "rateUsd.asc",
  "rateUsd.desc",
] as const

export const listPublicRequirementsPageFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    requirementFiltersSchema
      .extend({
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
        sort: z.enum(REQUIREMENT_SORTS).default("publishedAt.desc"),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    try {
      enforcePublicJobListRateLimit()
      const { listPublicRequirementsPage, parsePublicRequirementFilters } =
        await import("@/api/public")
      const { limit: _limit, ...filters } = parsePublicRequirementFilters({
        q: data.q,
        skills: data.skills,
        employmentType: data.type,
        workMode: data.mode,
        location: data.location,
        company: data.company,
        state: data.state,
        city: data.city,
        minRate: data.minRate,
        maxRate: data.maxRate,
        posted: data.posted,
        visa: data.visa, experience: data.experience, workType: data.workType, jobType: data.jobType, education: data.education, compensation: data.compensation, securityClearance: data.securityClearance, category: data.category, experienceLevel: data.experienceLevel,
        limit: "50",
      })
      const [sortField, sortDirection] = data.sort.split(".")
      const page = await listPublicRequirementsPage(filters, data.page, data.pageSize, {
        field: sortField as "publishedAt" | "title" | "rateUsd",
        direction: sortDirection as "asc" | "desc",
      })
      return { ok: true as const, ...page, message: null as string | null }
    } catch {
      return {
        ok: false as const,
        items: [],
        total: 0,
        remoteTotal: 0,
        onsiteHybridTotal: 0,
        withRateTotal: 0,
        page: data.page,
        pageSize: data.pageSize,
        pageCount: 1,
        message: "Could not load requirements right now.",
      }
    }
  })

export const getPublicRequirementFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    try {
      enforcePublicJobDetailRateLimit()
      const { getPublicRequirement } = await import("@/api/public")
      const { row, similar } = await getPublicRequirement(data.id)
      return { ok: true as const, row, similar }
    } catch {
      return { ok: false as const, row: null, similar: [] }
    }
  })

export const getPublicJobBySlugFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ slug: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    try {
      enforcePublicJobDetailRateLimit()
      const { getPublicRequirementBySlug } = await import("@/api/public")
      const { row, similar } = await getPublicRequirementBySlug(data.slug)
      return { ok: true as const, row, similar }
    } catch {
      return { ok: false as const, row: null, similar: [] }
    }
  })

/** Existence + slug for one id, used by the legacy /requirements/$id redirect. */
export const getRequirementSlugFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    try {
      enforcePublicJobDetailRateLimit()
      const { lookupRequirementSlug } = await import("@/api/public")
      const { found, slug } = await lookupRequirementSlug(data.id)
      return { ok: true as const, found, slug }
    } catch {
      return { ok: false as const, found: false, slug: null }
    }
  })

export const listPublicLocationsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    try {
      const { listPublicLocations } = await import("@/api/public")
      return await listPublicLocations()
    } catch (error) {
      console.warn("[public-requirements] listPublicLocations failed", error instanceof Error ? error.message : "unknown error")
      return []
    }
  })

export const listPublicCompaniesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    try {
      const { listPublicCompanies } = await import("@/api/public")
      return await listPublicCompanies()
    } catch (error) {
      console.warn("[public-requirements] listPublicCompanies failed", error instanceof Error ? error.message : "unknown error")
      return []
    }
  })

import { and, asc, desc, eq, gt, gte, ilike, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { requirement, team, teamMember, user } from '@/db/schema'
import {
  compensationMinRate,
  EDUCATION_KEYWORDS,
  EXPERIENCE_YEAR_RANGES,
  JOB_CATEGORY_KEYWORDS,
  JOB_TYPE_EMPLOYMENT_TYPE,
  JOB_TYPE_KEYWORDS,
  postedDays,
  ROLE_TITLE_KEYWORDS,
  SECURITY_CLEARANCE_KEYWORDS,
  TRAVEL_KEYWORDS,
  visaSearchTerms,
  WORK_TYPE_WORK_MODE,
} from '@/features/discovery'
import { escapeLike } from '@/lib/like'
import { clientIpFromHeaders } from '@/lib/rate-limit'

const optionalRate = z.preprocess(
  (value) => (value === '' || value === null ? null : value),
  z.coerce.number().int().min(0).max(100_000).nullable().default(null),
)

const publicFiltersSchema = z.object({
  q: z.string().max(100).optional().default('').transform((value) => value.trim()),
  skills: z
    .string()
    .max(200)
    .optional()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((skill) => skill.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 10),
    ),
  workMode: z.enum(['all', 'remote', 'onsite', 'hybrid']).optional().default('all'),
  employmentType: z.enum(['all', 'c2c', 'w2', 'c2h', 'fulltime']).optional().default('all'),
  location: z.string().max(120).optional().default('').transform((value) => value.trim()),
  company: z.string().max(120).optional().default('').transform((value) => value.trim()),
  state: z.string().max(80).optional().default('').transform((value) => value.trim()),
  city: z.string().max(80).optional().default('').transform((value) => value.trim()),
  posted: z.enum(['any', '24h', '3d', '5d', '7d', '14d', '15d', '30d']).optional().default('any'),
  visa: z.string().max(40).optional().default('').transform((value) => value.trim()),
  experience: z.enum(['all', 'entry', 'mid', 'senior']).optional().default('all'),
  // Jobshorn parity params (see discovery/matching.ts mapping table).
  workType: z.enum(['any', 'remote', 'hybrid', 'onsite', 'travel']).optional().default('any'),
  jobType: z.enum(['all', 'fulltime', 'w2', 'c2h-w2', 'c2c', 'c2h-c2c', 'contract1099', 'parttime', 'temporary', 'internship', 'commission', 'fraction']).optional().default('all'),
  education: z.enum(['all', 'highschool', 'associate', 'bachelor', 'master', 'doctorate']).optional().default('all'),
  compensation: z.enum(['all', 'h15', 'h30', 'h45', 'h60', 'h80', 'h100', 'y24000', 'y35000', 'y60000', 'y80000', 'y100000', 'y125000', 'y150000']).optional().default('all'),
  securityClearance: z.enum(['all', 'confidential', 'secret', 'top-secret', 'sensitive', 'public-trust', 'homeland-security', 'dept-of-energy', 'ts-sci', 'ts-sci-polygraph', 'intelligence', 'q-clearance', 'l-clearance', 'yankee-white', 'sap']).optional().default('all'),
  category: z.string().max(80).optional().default('').transform((value) => value.trim()),
  experienceLevel: z.enum(['all', 'entry', 'mid', 'senior', 'lead', 'manager', 'executive']).optional().default('all'),
  minRate: optionalRate,
  maxRate: optionalRate,
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
})

export type PublicRequirementFilters = z.infer<typeof publicFiltersSchema>

/** Rejects malformed filter values at the boundary; unknown keys are ignored. */
export function parsePublicRequirementFilters(
  input: Record<string, string | string[] | undefined> = {},
): PublicRequirementFilters {
  const normalized: Record<string, string> = {}
  for (const [key, value] of Object.entries(input)) {
    if (Array.isArray(value)) normalized[key] = value.at(-1) ?? ''
    else if (value !== undefined) normalized[key] = value
  }
  return publicFiltersSchema.parse(normalized)
}

export type RateLimitCheck = { allowed: boolean; remaining: number; retryAfterMs: number }
export type RateLimiter = { check(key: string): RateLimitCheck }

/** Small in-process limiter; a multi-instance deployment must replace it with shared storage. */
export function createRateLimiter(options: {
  limit: number
  windowMs: number
  now?: () => number
}): RateLimiter {
  const now = options.now ?? (() => Date.now())
  const hits = new Map<string, number[]>()

  return {
    check(key) {
      const time = now()
      const windowStart = time - options.windowMs
      const seen = (hits.get(key) ?? []).filter((at) => at > windowStart)

      if (seen.length >= options.limit) {
        hits.set(key, seen)
        const retryAfterMs = Math.max(1, (seen[0] ?? time) + options.windowMs - time)
        return { allowed: false, remaining: 0, retryAfterMs }
      }

      seen.push(time)
      hits.set(key, seen)
      if (hits.size > 10_000) {
        for (const [other, times] of hits) {
          if (times.every((at) => at <= windowStart)) hits.delete(other)
        }
      }
      return { allowed: true, remaining: options.limit - seen.length, retryAfterMs: 0 }
    },
  }
}

/** Explicit allowlist: internal ids, notes, sources and contact details never leave. */
export type PublicRequirementSource = {
  id: string
  title: string
  skills: string[] | null
  workMode: string | null
  employmentType: string
  rateUsd: number | null
  experienceMin: number | null
  experienceMax: number | null
  description: string | null
  location: string | null
  expiresAt: Date | null
  publishedAt: Date | null
  status: string
  teamId: string
  createdById: string
  recruiterEmail: string | null
  workAuthorization: string | null
  notes: string | null
  source: string | null
  slug: string | null
}

export type PublicRequirement = {
  id: string
  title: string
  skills: string[]
  workMode: string | null
  employmentType: string
  rateUsd: number | null
  experienceMin: number | null
  experienceMax: number | null
  workAuthorization: string | null
  description: string | null
  location: string | null
  expiresAt: string | null
  publishedAt: string | null
  /** Public identifier used in /jobs/$slug URLs. */
  slug: string | null
  postedBy?: { name: string | null; email: string | null; linkedinUrl: string | null } | null
  postedByCompany?: { name: string | null; websiteUrl: string | null; linkedinUrl: string | null } | null
}

export type PublicRequirementContacts = {
  poster?: { name: string | null; email: string | null; linkedin: string | null } | null
  company?: { name: string | null; websiteUrl: string | null; linkedinUrl: string | null } | null
  /** False only when the poster is no longer a member of the requirement's team. */
  posterIsActiveMember?: boolean
}

export function projectPublicRequirement(
  row: PublicRequirementSource,
  contacts: PublicRequirementContacts = {},
): PublicRequirement {
  return {
    id: row.id,
    title: row.title,
    skills: row.skills ?? [],
    workMode: row.workMode,
    employmentType: row.employmentType,
    rateUsd: row.rateUsd,
    experienceMin: row.experienceMin,
    experienceMax: row.experienceMax,
    workAuthorization: row.workAuthorization?.trim() ? row.workAuthorization.trim() : null,
    description: row.description,
    location: row.location,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    slug: row.slug,
    // A departed poster is not a public contact (mirrors candidates/public.ts):
    // the poster block is shown only while they are still a team member.
    postedBy: contacts.poster && contacts.posterIsActiveMember !== false
      ? {
          name: contacts.poster.name ?? null,
          // The requirement's recruiter email is the preferred contact address.
          email: row.recruiterEmail ?? contacts.poster.email ?? null,
          linkedinUrl: contacts.poster.linkedin ?? null,
        }
      : null,
    postedByCompany: contacts.company
      ? {
          name: contacts.company.name ?? null,
          websiteUrl: contacts.company.websiteUrl ?? null,
          linkedinUrl: contacts.company.linkedinUrl ?? null,
        }
      : null,
  }
}

const publicRequirementColumns = {
  id: requirement.id,
  title: requirement.title,
  skills: requirement.skills,
  workMode: requirement.workMode,
  employmentType: requirement.employmentType,
  rateUsd: requirement.rateUsd,
  experienceMin: requirement.experienceMin,
  experienceMax: requirement.experienceMax,
  description: requirement.description,
  location: requirement.location,
  expiresAt: requirement.expiresAt,
  publishedAt: requirement.publishedAt,
  status: requirement.status,
  teamId: requirement.teamId,
  createdById: requirement.createdById,
  recruiterEmail: requirement.recruiterEmail,
  workAuthorization: requirement.workAuthorization,
  notes: requirement.notes,
  source: requirement.source,
  slug: requirement.slug,
}

// The poster (createdById) and their company (teamId) are joined only to build
// the public contact block. Their internal ids and the requirement's own
// private fields are still never serialized by the projection.
const publicRequirementJoinedColumns = {
  ...publicRequirementColumns,
  posterName: user.name,
  posterEmail: user.email,
  posterLinkedin: user.linkedin,
  posterIsActiveMember: sql<boolean>`${teamMember.userId} is not null`,
  companyName: team.name,
  companyWebsiteUrl: team.websiteUrl,
  companyLinkedinUrl: team.linkedinUrl,
}

type PublicRequirementJoinedRow = PublicRequirementSource & {
  posterName: string | null
  posterEmail: string | null
  posterLinkedin: string | null
  posterIsActiveMember: boolean
  companyName: string | null
  companyWebsiteUrl: string | null
  companyLinkedinUrl: string | null
}

function publicRequirementQuery() {
  return db
    .select(publicRequirementJoinedColumns)
    .from(requirement)
    .leftJoin(user, eq(requirement.createdById, user.id))
    .leftJoin(
      teamMember,
      and(eq(teamMember.teamId, requirement.teamId), eq(teamMember.userId, requirement.createdById)),
    )
    .leftJoin(team, eq(requirement.teamId, team.id))
}

function projectJoinedPublicRequirement(row: PublicRequirementJoinedRow): PublicRequirement {
  return projectPublicRequirement(row, {
    poster:
      row.posterName !== null || row.posterEmail !== null || row.posterLinkedin !== null
        ? { name: row.posterName, email: row.posterEmail, linkedin: row.posterLinkedin }
        : null,
    posterIsActiveMember: row.posterIsActiveMember,
    company:
      row.companyName !== null || row.companyWebsiteUrl !== null || row.companyLinkedinUrl !== null
        ? {
            name: row.companyName,
            websiteUrl: row.companyWebsiteUrl,
            linkedinUrl: row.companyLinkedinUrl,
          }
        : null,
  })
}

function publicRequirementConditions(
  filters: Omit<PublicRequirementFilters, 'limit'>,
  now: Date,
  extras?: { workModeIn?: Array<"onsite" | "remote" | "hybrid">; requireRate?: boolean },
) {
  const conditions = [
    eq(requirement.isPublic, true),
    eq(requirement.status, 'open'),
    // Exclusive: a requirement expiring exactly now is hidden; null means no expiry.
    or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now))!,
  ]

  if (filters.location) conditions.push(ilike(requirement.location, '%' + escapeLike(filters.location) + '%'))
  if (filters.state) conditions.push(ilike(requirement.location, '%' + escapeLike(filters.state) + '%'))
  if (filters.city) conditions.push(ilike(requirement.location, '%' + escapeLike(filters.city) + '%'))
  if (filters.company) conditions.push(ilike(team.name, '%' + escapeLike(filters.company) + '%'))
  if (extras?.workModeIn?.length) conditions.push(inArray(requirement.workMode, extras.workModeIn))
  else if (filters.workMode !== 'all') conditions.push(eq(requirement.workMode, filters.workMode))
  if (filters.employmentType !== 'all') {
    conditions.push(eq(requirement.employmentType, filters.employmentType))
  }
  const posted = postedDays(filters.posted)
  if (posted) {
    conditions.push(gte(requirement.publishedAt, new Date(now.getTime() - posted * 86_400_000)))
  }
  if (filters.visa) {
    const terms = visaSearchTerms(filters.visa)
    const cond = or(...terms.map((t) => ilike(requirement.workAuthorization, '%' + escapeLike(t) + '%')))
    if (cond) conditions.push(cond)
  }
  // Jobshorn parity keyword buckets over title+description (no structured columns exist).
  const jdText = sql<string>`concat_ws(' ', ${requirement.title}, ${requirement.description})`
  const keywordOr = (keywords: readonly string[]) => {
    const cond = or(...keywords.map((k) => ilike(jdText, '%' + escapeLike(k) + '%')))
    if (cond) conditions.push(cond)
  }
  if (filters.experienceLevel && filters.experienceLevel !== 'all') {
    const range = EXPERIENCE_YEAR_RANGES[filters.experienceLevel]
    if (range) {
      const parts = [gte(requirement.experienceMin, range.min)]
      if (range.max != null) parts.push(lte(requirement.experienceMin, range.max))
      conditions.push(or(isNull(requirement.experienceMin), and(...parts))!)
    } else {
      const role = ROLE_TITLE_KEYWORDS[filters.experienceLevel as keyof typeof ROLE_TITLE_KEYWORDS]
      const cond = or(...role.map((k) => ilike(requirement.title, '%' + escapeLike(k) + '%')))
      if (cond) conditions.push(cond)
    }
  }
  if (filters.workType && filters.workType !== 'any') {
    const mode = WORK_TYPE_WORK_MODE[filters.workType]
    if (mode && filters.workMode === 'all') conditions.push(eq(requirement.workMode, mode))
    else if (filters.workType === 'travel') keywordOr(TRAVEL_KEYWORDS)
  }
  if (filters.jobType && filters.jobType !== 'all') {
    const structured = JOB_TYPE_EMPLOYMENT_TYPE[filters.jobType]
    if (structured) conditions.push(eq(requirement.employmentType, structured))
    else keywordOr(JOB_TYPE_KEYWORDS[filters.jobType] ?? [])
  }
  if (filters.education && filters.education !== 'all') {
    const cond = or(...EDUCATION_KEYWORDS[filters.education].map((k) => ilike(requirement.description, '%' + escapeLike(k) + '%')))
    if (cond) conditions.push(cond)
  }
  const compMin = filters.compensation && filters.compensation !== 'all' ? compensationMinRate(filters.compensation) : null
  if (compMin != null) conditions.push(gte(requirement.rateUsd, compMin))
  if (filters.securityClearance && filters.securityClearance !== 'all') keywordOr(SECURITY_CLEARANCE_KEYWORDS[filters.securityClearance])
  if (filters.category) {
    const kws = (JOB_CATEGORY_KEYWORDS as Record<string, readonly string[]>)[filters.category]
    if (kws) keywordOr(kws)
  }
  if (filters.experience === 'entry') {
    conditions.push(or(isNull(requirement.experienceMin), lte(requirement.experienceMin, 2))!)
  } else if (filters.experience === 'mid') {
    conditions.push(gte(requirement.experienceMin, 3), lte(requirement.experienceMin, 6))
  } else if (filters.experience === 'senior') {
    conditions.push(gte(requirement.experienceMin, 7))
  }
  if (filters.minRate !== null) conditions.push(gte(requirement.rateUsd, filters.minRate))
  if (filters.maxRate !== null) conditions.push(lte(requirement.rateUsd, filters.maxRate))
  if (extras?.requireRate) conditions.push(isNotNull(requirement.rateUsd))
  if (filters.q) {
    const term = '%' + escapeLike(filters.q) + '%'
    const match = or(
      ilike(requirement.title, term),
      ilike(requirement.description, term),
      ilike(requirement.location, term),
      ilike(team.name, term),
    )
    if (match) conditions.push(match)
  }
  for (const skill of filters.skills) {
    conditions.push(
      sql`exists (select 1 from unnest(${requirement.skills}) as skill_name where lower(skill_name) = ${skill})`,
    )
  }

  return conditions
}

/** Only published, open, public requirements are ever visible without a token. */
export async function listPublicRequirements(
  filters: PublicRequirementFilters,
): Promise<PublicRequirement[]> {
  const now = new Date()
  const rows = await publicRequirementQuery()
    .where(and(...publicRequirementConditions(filters, now)))
    .orderBy(desc(requirement.publishedAt), desc(requirement.createdAt))
    .limit(200)

  return rows.slice(0, filters.limit).map((row) => projectJoinedPublicRequirement(row))
}

export type PublicRequirementSort = {
  field: 'publishedAt' | 'title' | 'rateUsd'
  direction: 'asc' | 'desc'
}

export async function listPublicRequirementsPage(
  filters: Omit<PublicRequirementFilters, 'limit'>,
  page: number,
  pageSize: number,
  sort: PublicRequirementSort = { field: 'publishedAt', direction: 'desc' },
) {
  // One clock per request so the page count and every facet agree.
  const now = new Date()
  const conditions = publicRequirementConditions(filters, now)
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(requirement)
    .leftJoin(team, eq(requirement.teamId, team.id))
    .where(and(...conditions))
  const total = Number(countRow?.value ?? 0)

  const countWhere = async (extraFilters: Omit<PublicRequirementFilters, 'limit'>, extras?: { workModeIn?: Array<"onsite" | "remote" | "hybrid">; requireRate?: boolean }) => {
    const [row] = await db
      .select({ value: sql<number>`count(*)` })
      .from(requirement)
      .leftJoin(team, eq(requirement.teamId, team.id))
      .where(and(...publicRequirementConditions(extraFilters, now, extras)))
    return Number(row?.value ?? 0)
  }
  const [remoteTotal, onsiteHybridTotal, withRateTotal] = await Promise.all([
    countWhere({ ...filters, workMode: 'remote' }),
    countWhere(filters, { workModeIn: ['onsite', 'hybrid'] }),
    countWhere(filters, { requireRate: true }),
  ])

  const sortField = {
    publishedAt: requirement.publishedAt,
    title: requirement.title,
    rateUsd: requirement.rateUsd,
  }[sort.field]
  const orderBy =
    sort.direction === 'asc'
      ? [asc(sortField), asc(requirement.id)]
      : [desc(sortField), desc(requirement.id)]

  const rows = await publicRequirementQuery()
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(pageSize)
    .offset((page - 1) * pageSize)

  return {
    items: rows.map((row) => projectJoinedPublicRequirement(row)),
    total,
    remoteTotal,
    onsiteHybridTotal,
    withRateTotal,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

export type PublicApiRequest = {
  method?: string
  url?: string
  headers?: Headers
  /** Set by the host when it has already resolved the client IP. */
  clientIp?: string
}

export type PublicApiResponse = {
  status: number
  headers: Record<string, string>
  body: string
}

export type PublicApiDeps = {
  limiter?: RateLimiter
  list?: (filters: PublicRequirementFilters) => Promise<PublicRequirement[]>
}

const defaultLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 })

function json(status: number, body: unknown, extra: Record<string, string> = {}): PublicApiResponse {
  return {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
    body: JSON.stringify(body),
  }
}

/**
 * Framework-agnostic GET /api/public/requirements handler (alias: /api/public/jobs).
 * No session, no token,
 * no candidate PII; filters are Zod-validated and the caller is rate limited.
 */
export async function handlePublicRequest(
  request: PublicApiRequest,
  deps: PublicApiDeps = {},
): Promise<PublicApiResponse> {
  const method = (request.method ?? 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    return json(405, { error: { code: 'method_not_allowed' } }, { allow: 'GET, HEAD' })
  }

  let url: URL
  try {
    url = new URL(request.url ?? '/', 'http://localhost')
  } catch {
    return json(400, { error: { code: 'invalid_url' } })
  }
  if (url.pathname !== '/api/public/requirements' && url.pathname !== '/api/public/jobs') {
    return json(404, { error: { code: 'not_found' } })
  }

  // A host-resolved clientIp (socket address / shared helper) wins; otherwise
  // derive from headers via the shared trusted precedence (cf-connecting-ip first).
  const clientIp =
    request.clientIp ?? (request.headers ? clientIpFromHeaders(request.headers) : 'unknown')
  const decision = (deps.limiter ?? defaultLimiter).check(clientIp)
  if (!decision.allowed) {
    const retryAfterSeconds = Math.ceil(decision.retryAfterMs / 1000)
    return json(
      429,
      { error: { code: 'rate_limited', retryAfterSeconds } },
      { 'retry-after': String(retryAfterSeconds) },
    )
  }

  let filters: PublicRequirementFilters
  try {
    filters = parsePublicRequirementFilters(Object.fromEntries(url.searchParams.entries()))
  } catch {
    return json(400, { error: { code: 'invalid_filters' } })
  }

  let rows: PublicRequirement[]
  try {
    rows = await (deps.list ?? listPublicRequirements)(filters)
  } catch (error) {
    // Anonymous callers get a generic code only; the original error
    // (pg detail, connection strings) stays in server logs.
    console.error('[public] listPublicRequirements failed', error)
    return json(500, { error: { code: 'internal_error' } })
  }
  return json(
    200,
    { data: rows, count: rows.length },
    { 'cache-control': 'public, max-age=60' },
  )
}

async function similarPublicRequirements(row: PublicRequirementJoinedRow) {
  // One bounded query: listPublicRequirementsPage also runs a total count and
  // three facet counts (concurrently), which this detail path does not need.
  const rows = await publicRequirementQuery()
    .where(
      and(
        ...publicRequirementConditions(
          {
            q: '',
            skills: [],
            workMode: 'all',
            employmentType: 'all',
            location: '',
            state: '',
            city: '',
            company: '',
            posted: 'any',
            visa: '',
            experience: 'all',
            workType: 'any',
            jobType: 'all',
            education: 'all',
            compensation: 'all',
            securityClearance: 'all',
            category: '',
            experienceLevel: 'all',
            minRate: null,
            maxRate: null,
          },
          new Date(),
        ),
      ),
    )
    .orderBy(desc(requirement.publishedAt), desc(requirement.id))
    .limit(50)
  const items = rows.map((r) => projectJoinedPublicRequirement(r))
  const ownSkills = row.skills ?? []
  return items
    .filter((item) => item.id !== row.id)
    .map((item) => ({
      item,
      overlap: item.skills.filter((s) =>
        ownSkills.some((o) => o.toLowerCase() === s.toLowerCase()),
      ).length,
    }))
    .filter((x) => x.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 6)
    .map((x) => x.item)
}

export async function getPublicRequirement(id: string) {
  const now = new Date()
  const [row] = await publicRequirementQuery()
    .where(
      and(
        eq(requirement.id, id),
        eq(requirement.isPublic, true),
        eq(requirement.status, 'open'),
        or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now)),
      ),
    )
    .limit(1)
  if (!row) return { row: null, similar: [] as PublicRequirement[] }
  return { row: projectJoinedPublicRequirement(row), similar: await similarPublicRequirements(row) }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Slug wins; a UUID-shaped value with no slug match falls back to the row id
 * (slugless rows are linked by id, e.g. from notifications).
 */
export async function resolvePublicRequirementSlugOrId<T>(
  slugOrId: string,
  bySlug: (slug: string) => Promise<T | null>,
  byId: (id: string) => Promise<T | null>,
): Promise<T | null> {
  const slugRow = await bySlug(slugOrId)
  if (slugRow) return slugRow
  if (!UUID_PATTERN.test(slugOrId)) return null
  return byId(slugOrId)
}

/** Same public detail as getPublicRequirement, resolved by slug, falling back to id. */
export async function getPublicRequirementBySlug(slug: string) {
  const now = new Date()
  const findPublicRow = async (key: 'slug' | 'id', value: string) => {
    const [row] = await publicRequirementQuery()
      .where(
        and(
          key === 'slug' ? eq(requirement.slug, value) : eq(requirement.id, value),
          eq(requirement.isPublic, true),
          eq(requirement.status, 'open'),
          or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now)),
        ),
      )
      .limit(1)
    return row ?? null
  }
  const row = await resolvePublicRequirementSlugOrId(
    slug,
    (value) => findPublicRow('slug', value),
    (value) => findPublicRow('id', value),
  )
  if (!row) return { row: null, similar: [] as PublicRequirement[] }
  return { row: projectJoinedPublicRequirement(row), similar: await similarPublicRequirements(row) }
}

/** Plain by-id slug lookup for the legacy-URL redirect; ignores public filters. */
export async function getPublicRequirementSlug(id: string): Promise<string | null> {
  const [row] = await db
    .select({ slug: requirement.slug })
    .from(requirement)
    .where(eq(requirement.id, id))
    .limit(1)
  return row?.slug ?? null
}

/** Existence plus slug: a slug alone cannot tell a slugless row from a missing one. */
export async function lookupRequirementSlug(
  id: string,
): Promise<{ found: boolean; slug: string | null }> {
  const [row] = await db
    .select({ slug: requirement.slug })
    .from(requirement)
    .where(eq(requirement.id, id))
    .limit(1)
  return { found: !!row, slug: row?.slug ?? null }
}

export async function listPublicLocations() {
  const now = new Date()
  const rows = await db
    .selectDistinct({ location: requirement.location })
    .from(requirement)
    .where(
      and(
        eq(requirement.isPublic, true),
        eq(requirement.status, 'open'),
        or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now)),
      ),
    )

  const seen = new Map<string, { city: string; state: string; label: string }>()
  for (const row of rows) {
    const loc = row.location?.trim()
    if (!loc) continue
    const idx = loc.lastIndexOf(", ")
    if (idx < 0) continue
    const city = loc.slice(0, idx).trim()
    const state = loc.slice(idx + 2).trim()
    if (!city || !state) continue
    const key = city + "|" + state
    if (!seen.has(key)) seen.set(key, { city, state, label: city + ", " + state })
  }

  return [...seen.values()].sort(
    (a, b) => a.state.localeCompare(b.state) || a.city.localeCompare(b.city),
  )
}

/** Distinct posting-company (team) names on currently public jobs, for the company filter. */
export async function listPublicCompanies(): Promise<string[]> {
  const now = new Date()
  const rows = await db
    .selectDistinct({ name: team.name })
    .from(requirement)
    .leftJoin(team, eq(requirement.teamId, team.id))
    .where(
      and(
        eq(requirement.isPublic, true),
        eq(requirement.status, 'open'),
        or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now)),
      ),
    )
  const names = [...new Set(rows.map((r) => r.name?.trim()).filter((n): n is string => Boolean(n)))]
  return names.sort((a, b) => a.localeCompare(b))
}

import { and, asc, desc, eq, gt, gte, ilike, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, client, rateRecord, requirement, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { parseBooleanQuery } from './boolean-query'
import {
  compensationMinRate,
  EDUCATION_KEYWORDS,
  EXPERIENCE_YEAR_RANGES,
  findDuplicateJobs,
  findSimilarJobs,
  JOB_CATEGORY_KEYWORDS,
  JOB_TYPE_EMPLOYMENT_TYPE,
  JOB_TYPE_KEYWORDS,
  normalizeTokens,
  postedDays,
  rankCandidates,
  ROLE_TITLE_KEYWORDS,
  scoreCandidateForJob,
  SECURITY_CLEARANCE_KEYWORDS,
  TRAVEL_KEYWORDS,
  visaSearchTerms,
  WORK_TYPE_WORK_MODE,
  type CompensationBucket,
  type ConsultantProfile,
  type DuplicateGroup,
  type EducationBucket,
  type ExperienceLevel,
  type JobMatch,
  type JobProfile,
  type JobTypeBucket,
  type SecurityClearanceBucket,
  type WorkTypeBucket,
} from './matching'
import {
  compileBooleanPredicate,
  decodeCursor,
  encodeCursor,
  escapeLike,
  keysetCondition,
  requiredSkillTokens,
  skillTokenOverlap,
  stateCondition,
  tokenContainsCount,
} from './sql-search'
import { parseLocation, type WorkMode } from './values'

export type SearchFilters = {
  q: string
  posted: 'any' | '24h' | '3d' | '5d' | '7d' | '15d' | '30d'
  state: string
  city: string
  workMode: 'any' | WorkMode
  visa: string
  experienceMin?: number
  experienceMax?: number
  rateMin?: number
  rateMax?: number
  status: 'open' | 'closed' | 'expired' | 'all'
  availability: 'all' | 'available' | 'on_project' | 'on_hold' | 'unavailable'
  /** Consultants only: relocateTo non-empty or anywhereUs. */
  openToRelocate?: boolean
  /** Jobshorn parity (jobs only; see matching.ts mapping table). */
  experienceLevel?: ExperienceLevel
  workType?: WorkTypeBucket
  jobType?: JobTypeBucket
  education?: EducationBucket
  compensation?: CompensationBucket
  securityClearance?: SecurityClearanceBucket
  /** SOC major-group name (JOB_CATEGORY_MAJOR_GROUPS); unknown values are ignored. */
  category?: string
  limit: number
  cursor?: string
}

export type SearchPage<T> = { items: T[]; nextCursor: string | null }

export type JobSearchItem = JobProfile & {
  status: 'open' | 'closed' | 'expired'
  clientName: string | null
  employmentType: 'c2c' | 'w2' | 'c2h' | 'fulltime'
  isPublic: boolean
  experienceMax: number | null
  recruiterEmail: string | null
  updatedAt: Date
  expiresAt: Date | null
}

export type ConsultantSearchItem = ConsultantProfile & {
  availability: 'available' | 'on_project' | 'on_hold' | 'unavailable'
  assigneeName: string | null
  assigneeEmail: string | null
  createdAt: Date | null
  relocateTo: string[]
  anywhereUs: boolean
}

export type CityOption = { city: string; state: string; label: string }

/** Recall-pool size for scored surfaces: SQL orders by approximate relevance,
 * JS rescoring then decides. Sized above every caller limit (max 300). */
const RECALL_POOL = 500

const jobSearchText = sql<string>`concat_ws(' ', ${requirement.title}, ${requirement.skills}::text, ${requirement.location}, ${requirement.description}, ${requirement.notes}, ${client.name})`

const consultantSearchText = sql<string>`concat_ws(' ', ${candidate.fullName}, ${candidate.title}, ${candidate.skills}::text, ${candidate.location}, ${candidate.workAuthorization}, ${candidate.notes}, ${candidate.companyName})`

function postedCutoff(posted: SearchFilters['posted']): Date | null {
  const days = postedDays(posted)
  return days ? new Date(Date.now() - days * 86_400_000) : null
}

/** Title+description only: keyword buckets must not match skills/company noise. */
const jdText = sql<string>`concat_ws(' ', ${requirement.title}, ${requirement.description})`

function keywordCondition(text: SQL, keywords: readonly string[]): SQL | undefined {
  const terms = keywords.map((k) => ilike(text, '%' + escapeLike(k) + '%'))
  return terms.length ? or(...terms) : undefined
}

function visaCondition(column: SQLWrapper, visa: string): SQL | undefined {
  const terms = visaSearchTerms(visa)
  if (!terms.length) return undefined
  return or(...terms.map((t) => ilike(column as never, '%' + escapeLike(t) + '%')))
}

/** Jobshorn parity filters, jobs surface only (see matching.ts header). */
function jobshornConditions(conditions: (SQL | undefined)[], filters: SearchFilters): void {
  if (filters.experienceLevel) {
    const range = EXPERIENCE_YEAR_RANGES[filters.experienceLevel]
    if (range) {
      const parts: (SQL | undefined)[] = [gte(requirement.experienceMin, range.min)]
      if (range.max != null) parts.push(lte(requirement.experienceMin, range.max))
      conditions.push(or(isNull(requirement.experienceMin), and(...parts)))
    } else {
      const role = ROLE_TITLE_KEYWORDS[filters.experienceLevel as keyof typeof ROLE_TITLE_KEYWORDS]
      const cond = role ? keywordCondition(sql<string>`${requirement.title}`, role) : undefined
      if (cond) conditions.push(cond)
    }
  }
  if (filters.workType) {
    const mode = WORK_TYPE_WORK_MODE[filters.workType]
    if (mode && filters.workMode === 'any') conditions.push(eq(requirement.workMode, mode))
    else if (filters.workType === 'travel') {
      const cond = keywordCondition(jdText, TRAVEL_KEYWORDS)
      if (cond) conditions.push(cond)
    }
  }
  if (filters.jobType) {
    const structured = JOB_TYPE_EMPLOYMENT_TYPE[filters.jobType]
    if (structured) conditions.push(eq(requirement.employmentType, structured))
    else {
      const cond = keywordCondition(jdText, JOB_TYPE_KEYWORDS[filters.jobType] ?? [])
      if (cond) conditions.push(cond)
    }
  }
  if (filters.education) {
    const cond = keywordCondition(sql<string>`${requirement.description}`, EDUCATION_KEYWORDS[filters.education])
    if (cond) conditions.push(cond)
  }
  const compMin = compensationMinRate(filters.compensation)
  if (compMin != null) conditions.push(gte(requirement.rateUsd, compMin))
  if (filters.securityClearance) {
    const cond = keywordCondition(jdText, SECURITY_CLEARANCE_KEYWORDS[filters.securityClearance])
    if (cond) conditions.push(cond)
  }
  if (filters.category) {
    const cond = keywordCondition(jdText, (JOB_CATEGORY_KEYWORDS as Record<string, readonly string[]>)[filters.category] ?? [])
    if (cond) conditions.push(cond)
  }
}

function textFilters(conditions: (SQL | undefined)[], filters: SearchFilters, text: SQL): void {
  const query = parseBooleanQuery(filters.q)
  const predicate = compileBooleanPredicate(query, text)
  if (predicate) conditions.push(predicate)
  if (filters.city) conditions.push(ilike(text, '%' + escapeLike(filters.city.trim()) + '%'))
  if (filters.state) conditions.push(stateCondition(text, filters.state))
}

function numericFilters(
  conditions: (SQL | undefined)[],
  filters: SearchFilters,
  experienceColumn: SQLWrapper,
  rateColumn: SQLWrapper,
): void {
  if (filters.experienceMin != null) conditions.push(gte(experienceColumn, filters.experienceMin))
  if (filters.experienceMax != null) conditions.push(lte(experienceColumn, filters.experienceMax))
  if (filters.rateMin != null) conditions.push(gte(rateColumn, filters.rateMin))
  if (filters.rateMax != null) conditions.push(lte(rateColumn, filters.rateMax))
}

function toJobProfile(row: {
  id: string
  title: string
  skills: string[]
  location: string | null
  workMode: WorkMode | null
  workAuthorization: string | null
  experienceMin: number | null
  rateUsd: number | null
  description: string | null
  status: 'open' | 'closed' | 'expired'
  clientName: string | null
  employmentType: 'c2c' | 'w2' | 'c2h' | 'fulltime'
  isPublic: boolean
  experienceMax: number | null
  recruiterEmail: string | null
  createdAt: Date
  updatedAt: Date
  expiresAt: Date | null
}): JobSearchItem {
  return {
    id: row.id,
    title: row.title,
    skills: row.skills,
    location: row.location,
    workMode: row.workMode,
    workAuthorization: row.workAuthorization,
    experienceYears: row.experienceMin,
    experienceMax: row.experienceMax,
    rateUsd: row.rateUsd,
    description: row.description,
    clientName: row.clientName,
    status: row.status,
    employmentType: row.employmentType,
    isPublic: row.isPublic,
    recruiterEmail: row.recruiterEmail,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    expiresAt: row.expiresAt,
  }
}

function toConsultantProfile(row: {
  id: string
  fullName: string
  title: string
  skills: string[]
  location: string | null
  workMode: WorkMode | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: 'available' | 'on_project' | 'on_hold' | 'unavailable'
  assigneeName: string | null
  assigneeEmail: string | null
  createdAt?: Date | null
  updatedAt?: Date | null
  relocateTo?: string[]
  anywhereUs?: boolean
}): ConsultantSearchItem {
  return {
    id: row.id,
    fullName: row.fullName,
    title: row.title,
    skills: row.skills,
    location: row.location,
    workMode: row.workMode,
    workAuthorization: row.workAuthorization,
    experienceYears: row.experienceYears,
    rateUsd: row.rateUsd,
    availability: row.availability,
    assigneeName: row.assigneeName,
    assigneeEmail: row.assigneeEmail,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
    relocateTo: row.relocateTo ?? [],
    anywhereUs: row.anywhereUs ?? false,
  }
}

/** Search requirements with all predicates pushed into PostgreSQL. */
export async function searchJobRecords(scope: TeamScope, filters: SearchFilters): Promise<SearchPage<JobSearchItem>> {
  const conditions: (SQL | undefined)[] = [eq(requirement.teamId, scope.teamId)]

  if (filters.status !== 'all') conditions.push(eq(requirement.status, filters.status))
  if (filters.workMode !== 'any') conditions.push(eq(requirement.workMode, filters.workMode))
  const visaCond = filters.visa ? visaCondition(requirement.workAuthorization, filters.visa) : undefined
  if (visaCond) conditions.push(visaCond)
  const cutoff = postedCutoff(filters.posted)
  if (cutoff) conditions.push(gte(requirement.createdAt, cutoff))
  textFilters(conditions, filters, jobSearchText)
  numericFilters(conditions, filters, requirement.experienceMin, requirement.rateUsd)
  jobshornConditions(conditions, filters)
  conditions.push(keysetCondition(requirement.createdAt, requirement.id, decodeCursor(filters.cursor)))

  const rows = await db
    .select({
      id: requirement.id,
      title: requirement.title,
      skills: requirement.skills,
      location: requirement.location,
      workMode: requirement.workMode,
      workAuthorization: requirement.workAuthorization,
      experienceMin: requirement.experienceMin,
      experienceMax: requirement.experienceMax,
      rateUsd: requirement.rateUsd,
      description: requirement.description,
      status: requirement.status,
      employmentType: requirement.employmentType,
      isPublic: requirement.isPublic,
      recruiterEmail: requirement.recruiterEmail,
      createdAt: requirement.createdAt,
      updatedAt: requirement.updatedAt,
      expiresAt: requirement.expiresAt,
      clientName: client.name,
    })
    .from(requirement)
    .leftJoin(client, eq(client.id, requirement.clientId))
    .where(and(...conditions))
    .orderBy(desc(requirement.createdAt), desc(requirement.id))
    .limit(filters.limit + 1)

  const hasMore = rows.length > filters.limit
  const page = rows.slice(0, filters.limit)
  const last = page[page.length - 1]
  return {
    items: page.map(toJobProfile),
    nextCursor:
      hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  }
}

const CONSULTANT_SELECT = {
  id: candidate.id,
  fullName: candidate.fullName,
  title: candidate.title,
  skills: candidate.skills,
  location: candidate.location,
  workMode: candidate.workMode,
  workAuthorization: candidate.workAuthorization,
  experienceYears: candidate.experienceYears,
  rateUsd: candidate.rateUsd,
  availability: candidate.availability,
  assigneeName: user.name,
  assigneeEmail: user.email,
  createdAt: candidate.createdAt,
  updatedAt: candidate.updatedAt,
  relocateTo: candidate.relocateTo,
  anywhereUs: candidate.anywhereUs,
}

function consultantConditions(scope: TeamScope, filters: SearchFilters) {
  const conditions: (SQL | undefined)[] = [eq(candidate.teamId, scope.teamId)]

  if (filters.availability !== 'all') conditions.push(eq(candidate.availability, filters.availability))
  if (filters.openToRelocate) {
    conditions.push(or(sql`jsonb_array_length(${candidate.relocateTo}) > 0`, eq(candidate.anywhereUs, true)))
  }
  if (filters.workMode !== 'any') conditions.push(eq(candidate.workMode, filters.workMode))
  const visaCond = filters.visa ? visaCondition(candidate.workAuthorization, filters.visa) : undefined
  if (visaCond) conditions.push(visaCond)
  const cutoff = postedCutoff(filters.posted)
  if (cutoff) conditions.push(gte(candidate.updatedAt, cutoff))
  textFilters(conditions, filters, consultantSearchText)
  numericFilters(conditions, filters, candidate.experienceYears, candidate.rateUsd)
  return conditions
}

/** Search bench consultants with the same SQL-side filters and cursor. */
export async function searchConsultantRecords(
  scope: TeamScope,
  filters: SearchFilters,
): Promise<SearchPage<ConsultantSearchItem>> {
  const conditions = consultantConditions(scope, filters)
  conditions.push(keysetCondition(candidate.updatedAt, candidate.id, decodeCursor(filters.cursor)))

  const rows = await db
    .select(CONSULTANT_SELECT)
    .from(candidate)
    .leftJoin(user, eq(user.id, candidate.assignedToId))
    .where(and(...conditions))
    .orderBy(desc(candidate.updatedAt), desc(candidate.id))
    .limit(filters.limit + 1)

  const hasMore = rows.length > filters.limit
  const page = rows.slice(0, filters.limit)
  const last = page[page.length - 1]
  return {
    items: page.map(toConsultantProfile),
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.updatedAt, id: last.id }) : null,
  }
}

export type ConsultantSortField = 'updatedAt' | 'fullName' | 'rateUsd' | 'experienceYears'
export type ConsultantSort = { field: ConsultantSortField; direction: 'asc' | 'desc' }

export type ConsultantPage = {
  items: ConsultantSearchItem[]
  total: number
  page: number
  pageSize: number
  pageCount: number
}

/** Numbered page over the same filters, with the filtered total for the pager. */
export async function searchConsultantPage(
  scope: TeamScope,
  filters: Omit<SearchFilters, 'limit' | 'cursor'>,
  page: number,
  pageSize: number,
  sort: ConsultantSort = { field: 'updatedAt', direction: 'desc' },
): Promise<ConsultantPage> {
  const conditions = consultantConditions(scope, { ...filters, limit: pageSize })
  const orderField = {
    updatedAt: candidate.updatedAt,
    fullName: candidate.fullName,
    rateUsd: candidate.rateUsd,
    experienceYears: candidate.experienceYears,
  }[sort.field]
  const orderBy =
    sort.direction === 'asc'
      ? [asc(orderField), asc(candidate.id)]
      : [desc(orderField), desc(candidate.id)]

  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(candidate)
    .where(and(...conditions))
  const total = Number(countRow?.value ?? 0)

  const rows = await db
    .select(CONSULTANT_SELECT)
    .from(candidate)
    .leftJoin(user, eq(user.id, candidate.assignedToId))
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(pageSize)
    .offset((page - 1) * pageSize)

  return {
    items: rows.map(toConsultantProfile),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

export async function getJobRecord(scope: TeamScope, id: string): Promise<JobSearchItem | null> {
  const [row] = await db
    .select({
      id: requirement.id,
      title: requirement.title,
      skills: requirement.skills,
      location: requirement.location,
      workMode: requirement.workMode,
      workAuthorization: requirement.workAuthorization,
      experienceMin: requirement.experienceMin,
      experienceMax: requirement.experienceMax,
      rateUsd: requirement.rateUsd,
      description: requirement.description,
      status: requirement.status,
      employmentType: requirement.employmentType,
      isPublic: requirement.isPublic,
      recruiterEmail: requirement.recruiterEmail,
      createdAt: requirement.createdAt,
      updatedAt: requirement.updatedAt,
      expiresAt: requirement.expiresAt,
      clientName: client.name,
    })
    .from(requirement)
    .leftJoin(client, eq(client.id, requirement.clientId))
    .where(and(eq(requirement.id, id), eq(requirement.teamId, scope.teamId)))
    .limit(1)
  return row ? toJobProfile(row) : null
}

/** Ranked bench recommendations for one requirement of this team. */
export async function recommendConsultants(
  scope: TeamScope,
  requirementId: string,
  limit = 20,
): Promise<Array<ReturnType<typeof rankCandidates>[number]>> {
  const job = await getJobRecord(scope, requirementId)
  if (!job) return []

  const candidates = await db
    .select({
      id: candidate.id,
      fullName: candidate.fullName,
      title: candidate.title,
      skills: candidate.skills,
      location: candidate.location,
      workMode: candidate.workMode,
      workAuthorization: candidate.workAuthorization,
      experienceYears: candidate.experienceYears,
      rateUsd: candidate.rateUsd,
      availability: candidate.availability,
      assigneeName: user.name,
      assigneeEmail: user.email,
    })
    .from(candidate)
    .leftJoin(user, eq(user.id, candidate.assignedToId))
    .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.availability, 'available')))
    .orderBy(
      sql`${skillTokenOverlap(candidate.skills, requiredSkillTokens(job.skills))} desc`,
      sql`case when ${job.experienceYears}::int is null or ${candidate.experienceYears} >= ${job.experienceYears}::int then 1 else 0 end desc`,
      sql`case when ${job.rateUsd}::int is null or ${candidate.rateUsd} is null or ${candidate.rateUsd} <= ${job.rateUsd}::int then 1 else 0 end desc`,
      desc(candidate.updatedAt),
      desc(candidate.id),
    )
    .limit(RECALL_POOL)

  return rankCandidates(job, candidates.map(toConsultantProfile), limit)
}

/** Similar requirements from the same team, excluding the source requirement. */
export async function findSimilarJobRecords(
  scope: TeamScope,
  requirementId: string,
  limit = 5,
): Promise<JobMatch[]> {
  const job = await getJobRecord(scope, requirementId)
  if (!job) return []
  const rows = await db
    .select({
      id: requirement.id,
      title: requirement.title,
      skills: requirement.skills,
      location: requirement.location,
      workMode: requirement.workMode,
      workAuthorization: requirement.workAuthorization,
      experienceMin: requirement.experienceMin,
      experienceMax: requirement.experienceMax,
      rateUsd: requirement.rateUsd,
      description: requirement.description,
      status: requirement.status,
      employmentType: requirement.employmentType,
      isPublic: requirement.isPublic,
      recruiterEmail: requirement.recruiterEmail,
      createdAt: requirement.createdAt,
      updatedAt: requirement.updatedAt,
      expiresAt: requirement.expiresAt,
      clientName: client.name,
    })
    .from(requirement)
    .leftJoin(client, eq(client.id, requirement.clientId))
    .where(and(eq(requirement.teamId, scope.teamId), sql`${requirement.id} <> ${job.id}`))
    .orderBy(
      sql`${skillTokenOverlap(requirement.skills, requiredSkillTokens(job.skills))} desc`,
      sql`${tokenContainsCount(requirement.title, normalizeTokens(job.title))} desc`,
      desc(requirement.createdAt),
      desc(requirement.id),
    )
    .limit(RECALL_POOL)
  return findSimilarJobs(job, rows.map(toJobProfile), limit)
}

export type ResumeRequirementMatch = {
  id: string
  title: string
  clientName: string | null
  location: string | null
  workMode: WorkMode | null
  employmentType: 'c2c' | 'w2' | 'c2h' | 'fulltime'
  experienceYears: number | null
  rateUsd: number | null
  slug: string | null
  isPublic: boolean
  source: 'own' | 'public'
  score: number
  reasons: string[]
  gaps: string[]
}

/**
 * Rank open requirements for one consultant-shaped profile (e.g. parsed from
 * pasted resume text): this team's own open requirements plus other teams'
 * open, public, unexpired ones. Private requirements of other teams are
 * never read. Ordering is SQL skill-overlap recall, then the same explained
 * JS scoring recommendations use; the profile itself is never stored.
 */
export async function rankOpenRequirementsForProfile(
  scope: TeamScope,
  consultant: ConsultantProfile,
  limit = 20,
): Promise<ResumeRequirementMatch[]> {
  const now = new Date()
  const rows = await db
    .select({
      id: requirement.id,
      title: requirement.title,
      skills: requirement.skills,
      location: requirement.location,
      workMode: requirement.workMode,
      workAuthorization: requirement.workAuthorization,
      experienceMin: requirement.experienceMin,
      experienceMax: requirement.experienceMax,
      rateUsd: requirement.rateUsd,
      description: requirement.description,
      status: requirement.status,
      employmentType: requirement.employmentType,
      isPublic: requirement.isPublic,
      recruiterEmail: requirement.recruiterEmail,
      slug: requirement.slug,
      teamId: requirement.teamId,
      createdAt: requirement.createdAt,
      updatedAt: requirement.updatedAt,
      expiresAt: requirement.expiresAt,
      clientName: client.name,
    })
    .from(requirement)
    .leftJoin(client, eq(client.id, requirement.clientId))
    .where(
      and(
        eq(requirement.status, 'open'),
        or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now)),
        or(
          eq(requirement.teamId, scope.teamId),
          and(eq(requirement.isPublic, true), ne(requirement.teamId, scope.teamId)),
        ),
      ),
    )
    .orderBy(
      sql`${skillTokenOverlap(requirement.skills, requiredSkillTokens(consultant.skills))} desc`,
      sql`case when ${requirement.experienceMin} is null or ${consultant.experienceYears}::int >= ${requirement.experienceMin} then 1 else 0 end desc`,
      sql`case when ${consultant.rateUsd}::int is null or ${requirement.rateUsd} is null or ${consultant.rateUsd}::int <= ${requirement.rateUsd} then 1 else 0 end desc`,
      desc(requirement.createdAt),
      desc(requirement.id),
    )
    .limit(RECALL_POOL)

  const matches: ResumeRequirementMatch[] = []
  for (const row of rows) {
    const job = toJobProfile(row)
    const scored = scoreCandidateForJob(job, consultant)
    if (scored.score <= 0) continue
    matches.push({
      id: job.id,
      title: job.title,
      clientName: job.clientName ?? null,
      location: job.location,
      workMode: job.workMode,
      employmentType: job.employmentType ?? 'c2c',
      experienceYears: job.experienceYears,
      rateUsd: job.rateUsd,
      slug: row.slug ?? null,
      isPublic: row.isPublic,
      source: row.teamId === scope.teamId ? 'own' : 'public',
      score: scored.score,
      reasons: scored.reasons,
      gaps: scored.gaps,
    })
  }
  matches.sort(
    (a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
  )
  return matches.slice(0, limit)
}

/** Near-identical requirements posted more than once within a team. */
export async function findDuplicateJobRecords(scope: TeamScope): Promise<DuplicateGroup[]> {
  // A duplicate group needs similarity >= 85; with zero shared title tokens the
  // maximum achievable score is 60, so only title-token-sharing rows can group.
  // Pass 1 scans titles only (cheap) to find those rows at any age; pass 2
  // fetches full rows for just those ids. Pairwise scoring stays in JS.
  const titleRows = await db
    .select({ id: requirement.id, title: requirement.title })
    .from(requirement)
    .where(eq(requirement.teamId, scope.teamId))
  const tokenIds = new Map<string, Set<string>>()
  for (const row of titleRows) {
    for (const token of normalizeTokens(row.title)) {
      if (token.length < 2) continue
      const ids = tokenIds.get(token) ?? new Set<string>()
      ids.add(row.id)
      tokenIds.set(token, ids)
    }
  }
  const dupIds = [...new Set([...tokenIds.values()].filter((ids) => ids.size > 1).flatMap((ids) => [...ids]))]
  if (dupIds.length === 0) return []
  const columns = {
    id: requirement.id,
    title: requirement.title,
    skills: requirement.skills,
    location: requirement.location,
    workMode: requirement.workMode,
    workAuthorization: requirement.workAuthorization,
    experienceMin: requirement.experienceMin,
    experienceMax: requirement.experienceMax,
    rateUsd: requirement.rateUsd,
    description: requirement.description,
    status: requirement.status,
    employmentType: requirement.employmentType,
    isPublic: requirement.isPublic,
    recruiterEmail: requirement.recruiterEmail,
    createdAt: requirement.createdAt,
    updatedAt: requirement.updatedAt,
    expiresAt: requirement.expiresAt,
    clientName: client.name,
  }
  const rows: Array<Parameters<typeof toJobProfile>[0]> = []
  async function fetchChunk(ids: string[]) {
    return db
      .select(columns)
      .from(requirement)
      .leftJoin(client, eq(client.id, requirement.clientId))
      .where(and(eq(requirement.teamId, scope.teamId), inArray(requirement.id, ids)))
      .orderBy(desc(requirement.createdAt), desc(requirement.id))
  }
  for (let i = 0; i < dupIds.length; i += 1000) {
    rows.push(...(await fetchChunk(dupIds.slice(i, i + 1000))))
  }
  rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
  return findDuplicateJobs(rows.map(toJobProfile))
}

/** Distinct city/state options derived from this team's own data. */
export async function listCityRecords(scope: TeamScope): Promise<CityOption[]> {
  const [jobLocations, consultantLocations] = await Promise.all([
    db
      .select({ location: requirement.location })
      .from(requirement)
      .where(and(eq(requirement.teamId, scope.teamId), isNotNull(requirement.location)))
      .groupBy(requirement.location)
      .orderBy(sql`count(*) desc`)
      .limit(RECALL_POOL),
    db
      .select({ location: candidate.location })
      .from(candidate)
      .where(and(eq(candidate.teamId, scope.teamId), isNotNull(candidate.location)))
      .groupBy(candidate.location)
      .orderBy(sql`count(*) desc`)
      .limit(RECALL_POOL),
  ])

  const options = new Map<string, CityOption>()
  for (const row of [...jobLocations, ...consultantLocations]) {
    const parsed = parseLocation(row.location)
    if (!parsed.city && !parsed.state) continue
    const label = [parsed.city, parsed.state].filter(Boolean).join(', ')
    options.set(label.toLowerCase(), { city: parsed.city, state: parsed.state, label })
  }
  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label))
}

// ---------------------------------------------------------------------------
// Rate suggestion: aggregate ONLY this team's rate evidence (consultant
// profile rates + confirmed USD/hour rate records for skill-matching
// consultants). Another team's rates are never read here.
// ---------------------------------------------------------------------------

export type RateSuggestionInput = {
  skills: string[]
  location?: string
  experienceYears?: number
}

export type RateSummary = {
  count: number
  min: number | null
  p25: number | null
  median: number | null
  max: number | null
}

/** Nearest-rank p25 + median over a fetched amount pool (capped by caller). */
export function summarizeRateAmounts(amounts: readonly number[]): RateSummary {
  const sorted = [...amounts].filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  const count = sorted.length
  if (count === 0) return { count: 0, min: null, p25: null, median: null, max: null }
  const at = (p: number) => sorted[Math.min(count - 1, Math.max(0, Math.ceil(p * count) - 1))]!
  const mid = Math.floor(count / 2)
  const median = count % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  return { count, min: sorted[0]!, p25: at(0.25), median, max: sorted[count - 1]! }
}

const RATE_FETCH_CAP = 500

export async function suggestRatesRecord(scope: TeamScope, input: RateSuggestionInput) {
  const tokens = requiredSkillTokens(input.skills)
  const skillMatch = sql`${skillTokenOverlap(candidate.skills, tokens)} > 0`
  const location = input.location?.trim()
  const extra = [
    ...(location ? [ilike(candidate.location, '%' + escapeLike(location) + '%')] : []),
    ...(input.experienceYears != null ? [gte(candidate.experienceYears, input.experienceYears)] : []),
  ]
  const [profileRows, confirmedRows] = await Promise.all([
    db
      .select({ rateUsd: candidate.rateUsd })
      .from(candidate)
      .where(and(eq(candidate.teamId, scope.teamId), isNotNull(candidate.rateUsd), skillMatch, ...extra))
      .orderBy(desc(candidate.updatedAt))
      .limit(RATE_FETCH_CAP),
    db
      .select({ amount: rateRecord.amount })
      .from(rateRecord)
      .innerJoin(candidate, eq(candidate.id, rateRecord.consultantId))
      .where(
        and(
          eq(rateRecord.teamId, scope.teamId),
          eq(rateRecord.currency, 'USD'),
          eq(rateRecord.rateUnit, 'hour'),
          skillMatch,
          ...extra,
        ),
      )
      .orderBy(desc(rateRecord.createdAt))
      .limit(RATE_FETCH_CAP),
  ])
  const profileAmounts = profileRows.map((row) => row.rateUsd).filter((n): n is number => n != null)
  const confirmedAmounts = confirmedRows.map((row) => Number(row.amount))
  const combined = summarizeRateAmounts([...profileAmounts, ...confirmedAmounts])
  return {
    ...combined,
    currencyNote:
      combined.count === 0
        ? 'USD per hour. No matching rate evidence in your workspace yet — confirm a rate with the consultant or client instead of guessing.'
        : `USD per hour. Based on ${combined.count} rate record(s) in your workspace (own team only: consultant profile rates + confirmed USD/hour rates) — not a market guarantee.`,
    sources: {
      consultantProfiles: {
        label: 'consultant profile rates (own team)',
        ...summarizeRateAmounts(profileAmounts),
      },
      confirmedRates: {
        label: 'confirmed rate records (own team, USD/hour)',
        ...summarizeRateAmounts(confirmedAmounts),
      },
    },
  }
}

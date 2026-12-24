import { and, eq, getTableColumns, gte, ilike, isNotNull, or, sql } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, teamMember, user } from '../../db/schema'
import { escapeLike } from '../../lib/like'
import { consultantDisplayName, splitFullName } from './profile'

/**
 * Public consultant read model: the marketed profile other recruiters see.
 * Only available consultants who were explicitly published to the public
 * marketplace (publicVisibleAt set) are listed; team-internal fields (bench, notes,
 * custom fields, resume, identity keys, submissions, interviews) never leave.
 */

/** Ordering for the public listing. 'updatedAt.desc' is the historical default. */
export type PublicConsultantSort = 'updatedAt.desc' | 'rateUsd.asc' | 'rateUsd.desc' | 'experienceYears.desc'

export type PublicConsultantFilters = {
  q: string
  skills: string
  mode: 'all' | 'onsite' | 'remote' | 'hybrid'
  visa: string
  state: string
  city: string
  minRate: string
  /** Optional for existing callers; absent means 'updatedAt.desc'. */
  sort?: PublicConsultantSort
}

export type PublicConsultant = {
  id: string
  fullName: string
  firstName: string
  lastName: string
  title: string
  skills: string[]
  location: string | null
  workMode: 'onsite' | 'remote' | 'hybrid' | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: 'available'
  relocateTo: string[]
  anywhereUs: boolean
  remoteOnly: boolean
  updatedAt: string | null
}

export type PublicConsultantDetail = PublicConsultant & {
  recruiter: { name: string | null; email: string | null } | null
}

type PublicRow = typeof candidate.$inferSelect & {
  assigneeName: string | null
  assigneeEmail: string | null
  /** True only when the assignee is a current member of the candidate's team. */
  isActiveMember?: boolean | null
}

export function projectPublicConsultant(row: PublicRow): PublicConsultant {
  return {
    id: row.id,
    fullName: consultantDisplayName(row),
    firstName: row.firstName || splitFullName(row.fullName).firstName,
    lastName: row.lastName || splitFullName(row.fullName).lastName,
    title: row.title,
    skills: row.skills,
    location: row.location,
    workMode: row.workMode,
    workAuthorization: row.workAuthorization,
    experienceYears: row.experienceYears,
    rateUsd: row.rateUsd,
    availability: 'available',
    relocateTo: row.relocateTo,
    anywhereUs: row.anywhereUs,
    remoteOnly: row.remoteOnly,
    updatedAt: row.updatedAt?.toISOString() ?? null,
  }
}

export function projectPublicConsultantDetail(row: PublicRow): PublicConsultantDetail {
  return {
    ...projectPublicConsultant(row),
    // A departed recruiter is not a contact: show the assignee only while
    // they are still a member of the consultant's team.
    recruiter:
      row.isActiveMember && (row.assigneeName || row.assigneeEmail)
        ? { name: row.assigneeName, email: row.assigneeEmail }
        : null,
  }
}

const publicSelect = {
  ...getTableColumns(candidate),
  assigneeName: user.name,
  assigneeEmail: user.email,
}

const publicDetailSelect = {
  ...publicSelect,
  isActiveMember: sql<boolean>`${teamMember.userId} is not null`,
}

function publicConditions(filters: PublicConsultantFilters) {
  const conditions = [eq(candidate.availability, 'available'), isNotNull(candidate.publicVisibleAt)]

  if (filters.q.trim()) {
    const term = '%' + escapeLike(filters.q.trim()) + '%'
    const match = or(
      ilike(candidate.fullName, term),
      ilike(candidate.title, term),
      ilike(sql<string>`${candidate.skills}::text`, term),
      ilike(candidate.location, term),
      ilike(candidate.workAuthorization, term),
      ilike(candidate.companyName, term),
    )
    if (match) conditions.push(match)
  }

  for (const skill of filters.skills.split(',').map((s) => s.trim()).filter(Boolean)) {
    conditions.push(ilike(sql<string>`${candidate.skills}::text`, '%' + escapeLike(skill) + '%'))
  }

  if (filters.mode !== 'all') conditions.push(eq(candidate.workMode, filters.mode))
  if (filters.visa.trim()) conditions.push(ilike(candidate.workAuthorization, '%' + escapeLike(filters.visa.trim()) + '%'))
  if (filters.state.trim()) conditions.push(ilike(candidate.location, '%' + escapeLike(filters.state.trim()) + '%'))
  if (filters.city.trim()) conditions.push(ilike(candidate.location, '%' + escapeLike(filters.city.trim()) + '%'))

  const minRate = Number(filters.minRate)
  if (Number.isFinite(minRate) && minRate > 0) conditions.push(gte(candidate.rateUsd, minRate))

  return conditions
}

/** Recency is always the tie-break (then id) so paging stays deterministic. Unrated rows sort last in both rate directions. */
function publicOrderBy(sort: PublicConsultantSort | undefined) {
  switch (sort) {
    case 'rateUsd.asc':
      return sql`${candidate.rateUsd} asc nulls last, ${candidate.updatedAt} desc, ${candidate.id} desc`
    case 'rateUsd.desc':
      return sql`${candidate.rateUsd} desc nulls last, ${candidate.updatedAt} desc, ${candidate.id} desc`
    case 'experienceYears.desc':
      return sql`${candidate.experienceYears} desc nulls last, ${candidate.updatedAt} desc, ${candidate.id} desc`
    default:
      return sql`${candidate.updatedAt} desc, ${candidate.id} desc`
  }
}

export async function listPublicConsultantRecordsPage(
  filters: PublicConsultantFilters,
  page: number,
  pageSize: number,
) {
  const conditions = publicConditions(filters)
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(candidate)
    .where(and(...conditions))
  const total = Number(countRow?.value ?? 0)

  const rows = await db
    .select(publicSelect)
    .from(candidate)
    .leftJoin(user, eq(user.id, candidate.assignedToId))
    .where(and(...conditions))
    .orderBy(publicOrderBy(filters.sort))
    .limit(pageSize)
    .offset((page - 1) * pageSize)

  return {
    items: rows.map((row) => projectPublicConsultant(row as PublicRow)),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

export async function getPublicConsultantRecord(id: string): Promise<PublicConsultantDetail | null> {
  const [row] = await db
    .select(publicDetailSelect)
    .from(candidate)
    .leftJoin(user, eq(user.id, candidate.assignedToId))
    .leftJoin(
      teamMember,
      and(eq(teamMember.teamId, candidate.teamId), eq(teamMember.userId, candidate.assignedToId)),
    )
    .where(and(eq(candidate.id, id), eq(candidate.availability, 'available'), isNotNull(candidate.publicVisibleAt)))
  return row ? projectPublicConsultantDetail(row as PublicRow) : null
}


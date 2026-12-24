import { and, desc, eq, getTableColumns, gte, ilike, inArray, lt, lte, notInArray, or, sql } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, client, requirement, submission, user } from '../../db/schema'
import { escapeLike } from '../../lib/like'
import type { TeamScope } from '../teams/server'
import type { DuplicateWarning, SubmissionFilters } from './types'

export type SubmissionSheetRow = typeof submission.$inferSelect & {
  candidateAssignedToId: string | null
  requirementTitle: string | null
  requirementClientName: string | null
  recruiterUserName: string | null
}

const sheetColumns = {
  ...getTableColumns(submission),
  candidateAssignedToId: candidate.assignedToId,
  requirementTitle: requirement.title,
  requirementClientName: client.name,
  recruiterUserName: user.name,
  // Bench module owns consultant identity/skills/rate/location; project them for display.
  consultantName: candidate.fullName,
  consultantTitle: candidate.title,
  consultantLocation: candidate.location,
  consultantRateUsd: candidate.rateUsd,
  consultantSkills: candidate.skills,
}

function submissionConditions(
  scope: TeamScope,
  filters: SubmissionFilters,
  statusIn?: Array<Exclude<SubmissionFilters['status'], 'all'>>,
) {
  const conditions = [eq(submission.teamId, scope.teamId)]

  if (filters.candidateId) conditions.push(eq(submission.candidateId, filters.candidateId))

  if (filters.q) {
    const term = '%' + escapeLike(filters.q) + '%'
    const match = or(
      ilike(submission.recipient, term),
      ilike(submission.candidateName, term),
      ilike(submission.recruiterName, term),
      ilike(submission.feedback, term),
      ilike(submission.technology, term),
      ilike(submission.vendorCompany, term),
      ilike(submission.implementationPartner, term),
      ilike(submission.clientName, term),
    )
    if (match) conditions.push(match)
  }

  if (statusIn?.length) {
    conditions.push(inArray(submission.status, statusIn))
  } else if (filters.status !== 'all') {
    conditions.push(eq(submission.status, filters.status))
  }

  const recruiterId = filters.recruiterId ?? 'all'
  if (recruiterId === 'me') conditions.push(eq(submission.recruiterId, scope.userId))
  else if (recruiterId !== 'all') conditions.push(eq(submission.recruiterId, recruiterId))

  if (filters.chain && filters.chain !== 'all') {
    conditions.push(eq(submission.chain, filters.chain))
  }

  if (filters.month && filters.month !== 'all') {
    const range = monthRange(filters.month)
    if (range) {
      conditions.push(gte(submission.submittedAt, range.from))
      conditions.push(lt(submission.submittedAt, range.to))
    }
  }

  if (filters.from) conditions.push(gte(submission.submittedAt, filters.from))
  if (filters.to) conditions.push(lte(submission.submittedAt, filters.to))

  return conditions
}

/** The shared sheet: every teammate sees every row, with consultant and recruiter names. */
export async function listSubmissionRecords(
  scope: TeamScope,
  filters: SubmissionFilters,
): Promise<SubmissionSheetRow[]> {
  return db
    .select(sheetColumns)
    .from(submission)
    .leftJoin(candidate, eq(candidate.id, submission.candidateId))
    .leftJoin(user, eq(user.id, submission.recruiterId))
    .leftJoin(requirement, eq(requirement.id, submission.requirementId))
    .leftJoin(client, eq(client.id, requirement.clientId))
    .where(and(...submissionConditions(scope, filters)))
    .orderBy(desc(submission.submittedAt))
    .limit(filters.limit ?? 500)
}

export async function listSubmissionRecordsPage(
  scope: TeamScope,
  filters: SubmissionFilters,
  page: number,
  pageSize: number,
) {
  const conditions = submissionConditions(scope, filters)
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(submission)
    .where(and(...conditions))
  const total = Number(countRow?.value ?? 0)
  const [openRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(submission)
    .where(and(...submissionConditions(scope, { ...filters, status: 'all' }, ['submitted', 'reviewing', 'interview'])))
  const openTotal = Number(openRow?.value ?? 0)
  const [placedRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(submission)
    .where(and(...submissionConditions(scope, { ...filters, status: 'placed' })))
  const placedTotal = Number(placedRow?.value ?? 0)
  const items = await db
    .select(sheetColumns)
    .from(submission)
    .leftJoin(candidate, eq(candidate.id, submission.candidateId))
    .leftJoin(user, eq(user.id, submission.recruiterId))
    .leftJoin(requirement, eq(requirement.id, submission.requirementId))
    .leftJoin(client, eq(client.id, requirement.clientId))
    .where(and(...conditions))
    .orderBy(desc(submission.submittedAt), desc(submission.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
  return { items, total, openTotal, placedTotal, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) }
}

function monthRange(month: string): { from: Date; to: Date } | null {
  const match = month.match(/^(\d{4})-(\d{2})$/)
  if (!match) return null
  const year = Number(match[1])
  const index = Number(match[2]) - 1
  if (index < 0 || index > 11) return null
  return { from: new Date(Date.UTC(year, index, 1)), to: new Date(Date.UTC(year, index + 1, 1)) }
}

/** The month tabs of the real sheet, newest first, with row counts. */
export async function listSubmissionMonths(scope: TeamScope) {
  const rows = await db
    .select({
      month: sql<string>`to_char(${submission.submittedAt}, 'YYYY-MM')`,
      count: sql<number>`count(*)`,
    })
    .from(submission)
    .where(eq(submission.teamId, scope.teamId))
    .groupBy(sql`to_char(${submission.submittedAt}, 'YYYY-MM')`)
    .orderBy(sql`to_char(${submission.submittedAt}, 'YYYY-MM') desc`)

  return rows.map((row) => ({ month: row.month, count: Number(row.count) }))
}

/** Warn, do not block: the same consultant to the same target twice is a real event in the sheet. */
export async function listDuplicateWarnings(scope: TeamScope): Promise<DuplicateWarning[]> {
  const rows = await db
    .select()
    .from(submission)
    .where(
      and(
        eq(submission.teamId, scope.teamId),
        notInArray(submission.status, ['rejected', 'withdrawn']),
      ),
    )

  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const who = row.candidateId ?? row.candidateName.trim().toLowerCase()
    const target = row.requirementId
      ? `req:${row.requirementId}`
      : `free:${row.recipient.trim().toLowerCase()}`
    // Same person resubmitted to the same target in a LATER month is normal
    // history in sheet data, not a duplicate. Only same-month multiples warn.
    const month = row.submittedAt.toISOString().slice(0, 7)
    const key = `${who}|${target}|${month}`
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }

  const warnings: DuplicateWarning[] = []
  for (const [, group] of groups) {
    if (group.length < 2) continue
    warnings.push({
      candidateId: group[0].candidateId,
      candidateName: group[0].candidateName,
      requirementId: group[0].requirementId,
      recipient: group[0].recipient,
      submissionIds: group.map((row) => row.id),
      reason: 'More than one open submission for this consultant and target in the same month',
    })
  }

  return warnings
}


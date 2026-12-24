import {and, asc, desc, eq, getTableColumns, gte, ilike, inArray, lte, or, sql} from 'drizzle-orm'
import { db } from '../../db'
import { candidate, interview, submission, teamMember, user } from '../../db/schema'
import { escapeLike } from '../../lib/like'
import { appendActivity } from '../activity/server'
import { appendEvent } from '../provenance/server'
import { interviewCreated, interviewDeleted, interviewUpdated } from '../provenance'
import { updateSubmissionStatusRecord } from '../submissions/server'
import { requireMember, type TeamScope } from '../teams/server'
import { parseInterviewWorkbook, type ParsedInterviewSheet } from './import-sheet'
import type { InterviewRound, InterviewStatus } from './types'

export type { InterviewRound, InterviewStatus } from './types'

// InterviewRound / InterviewStatus live in ./types (leaf module) and are
// re-exported above so service/server entry points keep their surface.

export type InterviewInput = {
  candidateId?: string | null
  candidateName?: string
  submissionId?: string | null
  salesPersonId?: string | null
  salesPersonName?: string
  managerName?: string
  scheduledAt: Date
  round?: InterviewRound
  status?: InterviewStatus
  durationMinutes?: number | null
  technology?: string
  vendorCompany?: string
  implementationPartner?: string
  clientName?: string
  companyName?: string
  rateUsd?: number | null
  rateNote?: string
  arrangedBy?: string
  callWith?: string
  feedback?: string
  customFields?: Record<string, string>
}

export type InterviewFilters = {
  q: string
  status: InterviewStatus | 'all'
  round: InterviewRound | 'all'
  /** The consultant whose rounds to show; used by the permanent profile page. */
  candidateId?: string
  salesPersonId?: string
  from?: Date
  to?: Date
}

export async function createInterviewRecord(scope: TeamScope, input: InterviewInput) {
  let candidateName = input.candidateName?.trim() ?? ''
  if (input.candidateId) {
    const [row] = await db
      .select({ fullName: candidate.fullName, title: candidate.title })
      .from(candidate)
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
    if (!row) throw new Error('Consultant not found for this team')
    candidateName = candidateName || row.fullName
    if (!input.technology) input.technology = row.title
  }
  if (!candidateName) throw new Error('A consultant name is required')

  let linkedSubmissionStatus: string | null = null
  if (input.submissionId) {
    const [row] = await db
      .select({ id: submission.id, status: submission.status })
      .from(submission)
      .where(and(eq(submission.id, input.submissionId), eq(submission.teamId, scope.teamId)))
    if (!row) throw new Error('Submission not found for this team')
    linkedSubmissionStatus = row.status
  }

  let salesPersonName = input.salesPersonName ?? null
  if (input.salesPersonId) {
    await requireMember(scope, input.salesPersonId)
  }

  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(interview)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        submissionId: input.submissionId ?? null,
        candidateId: input.candidateId ?? null,
        candidateName,
        salesPersonId: input.salesPersonId ?? null,
        salesPersonName,
        managerName: input.managerName || null,
        scheduledAt: input.scheduledAt,
        round: input.round ?? 'l1',
        status: input.status ?? 'scheduled',
        durationMinutes: input.durationMinutes ?? null,
        technology: input.technology || null,
        vendorCompany: input.vendorCompany || null,
        implementationPartner: input.implementationPartner || null,
        clientName: input.clientName || null,
        companyName: input.companyName || null,
        rateUsd: input.rateUsd ?? null,
        rateNote: input.rateNote || null,
        arrangedBy: input.arrangedBy || null,
        callWith: input.callWith || null,
        feedback: input.feedback || null,
        customFields: input.customFields ?? {},
      })
      .returning()

    await appendActivity(
      scope,
      {
        candidateId: created.candidateId,
        submissionId: created.submissionId,
        kind: 'interview',
        summary: `${created.round.toUpperCase()} interview recorded for ${created.candidateName}`,
        metadata: { interviewId: created.id, status: created.status, round: created.round },
      },
      tx,
    )

    await appendEvent(
      scope,
      interviewCreated({
        interviewId: created.id,
        candidateId: created.candidateId,
        submissionId: created.submissionId,
        round: created.round,
        status: created.status,
        scheduledAt: created.scheduledAt,
      }),
      tx,
    )

    return created
  })

  // Scheduling a round is what turns a submission into an interview in the sheet.
  if (
    input.submissionId &&
    (linkedSubmissionStatus === 'submitted' || linkedSubmissionStatus === 'reviewing')
  ) {
    await updateSubmissionStatusRecord(scope, input.submissionId, 'interview')
  }

  return row
}

const interviewListColumns = {
  ...getTableColumns(interview),
  // Bench module owns consultant profile fields; project them for display.
  consultantName: candidate.fullName,
  consultantTitle: candidate.title,
  consultantLocation: candidate.location,
  consultantRateUsd: candidate.rateUsd,
}

function interviewConditions(scope: TeamScope, filters: InterviewFilters) {
  const conditions = [eq(interview.teamId, scope.teamId)]

  if (filters.q) {
    const term = '%' + escapeLike(filters.q) + '%'
    const match = or(
      ilike(interview.candidateName, term),
      ilike(interview.clientName, term),
      ilike(interview.vendorCompany, term),
      ilike(interview.technology, term),
      ilike(interview.feedback, term),
    )
    if (match) conditions.push(match)
  }

  if (filters.candidateId) conditions.push(eq(interview.candidateId, filters.candidateId))
  if (filters.status !== 'all') conditions.push(eq(interview.status, filters.status))
  if (filters.round !== 'all') conditions.push(eq(interview.round, filters.round))
  if (filters.salesPersonId && filters.salesPersonId !== 'all') {
    conditions.push(eq(interview.salesPersonId, filters.salesPersonId))
  }
  if (filters.from) conditions.push(gte(interview.scheduledAt, filters.from))
  if (filters.to) conditions.push(lte(interview.scheduledAt, filters.to))

  return conditions
}

export async function listInterviewRecords(scope: TeamScope, filters: InterviewFilters) {
  return db
    .select(interviewListColumns)
    .from(interview)
    .leftJoin(
          candidate,
          and(eq(candidate.id, interview.candidateId), eq(candidate.teamId, scope.teamId)),
        )
    .where(and(...interviewConditions(scope, filters)))
    .orderBy(desc(interview.scheduledAt))
    .limit(500)
}

export async function listInterviewRecordsPage(
  scope: TeamScope,
  filters: InterviewFilters,
  page: number,
  pageSize: number,
) {
  page = Math.max(1, Math.floor(page) || 1)
  pageSize = Math.min(Math.max(1, Math.floor(pageSize) || 20), 100)
  const conditions = interviewConditions(scope, filters)
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(interview)
    .where(and(...conditions))
  const total = Number(countRow?.value ?? 0)
  const items = await db
    .select(interviewListColumns)
    .from(interview)
    .leftJoin(
          candidate,
          and(eq(candidate.id, interview.candidateId), eq(candidate.teamId, scope.teamId)),
        )
    .where(and(...conditions))
    .orderBy(desc(interview.scheduledAt), desc(interview.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
  const roundRows = await db
    .selectDistinct({ round: interview.round })
    .from(interview)
    .where(eq(interview.teamId, scope.teamId))
    .orderBy(asc(interview.round))
  return {
    items,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    rounds: roundRows.map((r) => r.round),
  }
}

export async function listUpcomingInterviews(scope: TeamScope, days = 14) {
  const from = new Date()
  const to = new Date(from.getTime() + days * 24 * 60 * 60 * 1000)
  return db
    .select()
    .from(interview)
    .where(
      and(
        eq(interview.teamId, scope.teamId),
        gte(interview.scheduledAt, from),
        lte(interview.scheduledAt, to),
      ),
    )
    .orderBy(asc(interview.scheduledAt))
    .limit(50)
}

export async function updateInterviewRecord(
  scope: TeamScope,
  id: string,
  patch: Partial<InterviewInput>,
) {
  if (patch.candidateId) {
    const [row] = await db
      .select({ id: candidate.id })
      .from(candidate)
      .where(and(eq(candidate.id, patch.candidateId), eq(candidate.teamId, scope.teamId)))
    if (!row) throw new Error('Consultant not found for this team')
  }
  if (patch.submissionId) {
    const [row] = await db
      .select({ id: submission.id })
      .from(submission)
      .where(and(eq(submission.id, patch.submissionId), eq(submission.teamId, scope.teamId)))
    if (!row) throw new Error('Submission not found for this team')
  }
  if (patch.salesPersonId) await requireMember(scope, patch.salesPersonId)

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(interview)
      .set({
        ...patch,
        // Snapshot fields that may be intentionally cleared.
        managerName: patch.managerName === undefined ? undefined : patch.managerName || null,
        companyName: patch.companyName === undefined ? undefined : patch.companyName || null,
        feedback: patch.feedback === undefined ? undefined : patch.feedback || null,
        updatedAt: new Date(),
      })
      .where(and(eq(interview.id, id), eq(interview.teamId, scope.teamId)))
      .returning()

    if (!row) throw new Error('Interview not found for this team')

    await appendEvent(
      scope,
      interviewUpdated({ interviewId: row.id, values: patch, status: row.status }),
      tx,
    )

    return row
  })
}

export async function deleteInterviewRecord(scope: TeamScope, id: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .delete(interview)
      .where(and(eq(interview.id, id), eq(interview.teamId, scope.teamId)))
      .returning({ id: interview.id })
    if (!row) return null

    await appendEvent(
      scope,
      interviewDeleted({ interviewId: row.id }),
      tx,
    )

    return row
  })
}

function normalise(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

async function importContext(scope: TeamScope) {
  const [candidates, members] = await Promise.all([
    db
      .select({ id: candidate.id, fullName: candidate.fullName })
      .from(candidate)
      .where(eq(candidate.teamId, scope.teamId)),
    db
      .select({ userId: teamMember.userId, name: user.name })
      .from(teamMember)
      .innerJoin(user, eq(user.id, teamMember.userId))
      .where(eq(teamMember.teamId, scope.teamId)),
  ])

  const candidateByName = new Map<string, string>()
  for (const row of candidates) candidateByName.set(normalise(row.fullName), row.id)
  const memberByName = new Map<string, string>()
  for (const row of members) memberByName.set(normalise(row.name), row.userId)

  return { candidateByName, memberByName }
}

async function existingImportKeys(scope: TeamScope, keys: string[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (let index = 0; index < keys.length; index += 500) {
    const chunk = keys.slice(index, index + 500)
    const rows = await db
      .select({ importKey: interview.importKey })
      .from(interview)
      .where(and(eq(interview.teamId, scope.teamId), inArray(interview.importKey, chunk)))
    for (const row of rows) if (row.importKey) found.add(row.importKey)
  }
  return found
}

function sampleOf(sheet: ParsedInterviewSheet): Array<Record<string, string>> {
  return sheet.rows.slice(0, 5).map((row) => ({
    date: row.scheduledAt.toISOString().slice(0, 10),
    candidateName: row.candidateName,
    technology: row.technology ?? '',
    companyName: row.companyName ?? '',
    salesPersonName: row.salesPersonName ?? '',
    clientName: row.clientName ?? '',
    round: row.round.toUpperCase(),
    status: row.status.replace('_', ' '),
    feedback: row.feedback ?? '',
  }))
}

export type InterviewImportPreviewSheet = {
  name: string
  isInterview: boolean
  headers: string[]
  mapping: Record<string, string>
  totalRows: number
  newRows: number
  duplicateRows: number
  skipped: number
  unmatched: string[]
  sample: Array<Record<string, string>>
  warnings: string[]
}

export type InterviewImportPreview = {
  sheets: InterviewImportPreviewSheet[]
  unmatchedNames: string[]
}

/** Read-only: what each interview tab would add, before anything is written. */
export async function previewInterviewImport(
  scope: TeamScope,
  base64: string,
): Promise<InterviewImportPreview> {
  const parsed = parseInterviewWorkbook(base64)
  const { candidateByName } = await importContext(scope)

  const importable = parsed.sheets.filter((sheet) => sheet.isInterview)
  const keys = importable.flatMap((sheet) => sheet.rows.map((row) => row.importKey))
  const existing = await existingImportKeys(scope, [...new Set(keys)])

  // A row repeated across month tabs is one row once imported.
  const seen = new Set<string>()
  const allUnmatched = new Set<string>()
  const sheets: InterviewImportPreviewSheet[] = parsed.sheets.map((sheet) => {
    const unmatched = new Set<string>()
    let duplicateRows = 0
    for (const row of sheet.rows) {
      if (!candidateByName.has(normalise(row.candidateName))) {
        unmatched.add(row.candidateName)
        if (sheet.isInterview) allUnmatched.add(row.candidateName)
      }
      if (!sheet.isInterview) continue
      if (existing.has(row.importKey) || seen.has(row.importKey)) duplicateRows += 1
      else seen.add(row.importKey)
    }
    return {
      name: sheet.name,
      isInterview: sheet.isInterview,
      headers: sheet.headers,
      mapping: sheet.mapping,
      totalRows: sheet.rows.length,
      newRows: sheet.isInterview ? sheet.rows.length - duplicateRows : 0,
      duplicateRows: sheet.isInterview ? duplicateRows : 0,
      skipped: sheet.skipped,
      unmatched: [...unmatched],
      sample: sampleOf(sheet),
      warnings: sheet.warnings,
    }
  })

  return { sheets, unmatchedNames: [...allUnmatched].slice(0, 40) }
}

export type InterviewImportResult = {
  imported: number
  duplicates: number
  skipped: number
  matched: number
  unmatchedNames: string[]
  sheets: Array<{ name: string; imported: number; duplicates: number }>
}

export async function importInterviewWorkbook(
  scope: TeamScope,
  base64: string,
  sheetNames: string[],
): Promise<InterviewImportResult> {
  // Importing is ordinary recruiting work: every company member may do it.
  const parsed = parseInterviewWorkbook(base64)
  const known = new Set(sheetNames)
  const selected = parsed.sheets.filter(
    (sheet) => sheet.isInterview && known.has(sheet.name) && sheet.rows.length > 0,
  )
  if (selected.length === 0) throw new Error('Choose at least one interview tab to import')

  const { candidateByName, memberByName } = await importContext(scope)
  const allRows = selected.flatMap((sheet) => sheet.rows)
  const existing = await existingImportKeys(scope, [...new Set(allRows.map((row) => row.importKey))])

  const seen = new Set<string>()
  const unmatchedNames = new Set<string>()
  let matched = 0
  let duplicates = 0
  const perSheet = selected.map((sheet) => ({ name: sheet.name, imported: 0, duplicates: 0 }))

  const values: Array<typeof interview.$inferInsert> = []
  for (const [sheetIndex, sheet] of selected.entries()) {
    for (const row of sheet.rows) {
      if (existing.has(row.importKey) || seen.has(row.importKey)) {
        duplicates += 1
        perSheet[sheetIndex]!.duplicates += 1
        continue
      }
      seen.add(row.importKey)
      const candidateId = candidateByName.get(normalise(row.candidateName)) ?? null
      if (candidateId) matched += 1
      else unmatchedNames.add(row.candidateName)
      const salesPersonId = row.salesPersonName
        ? memberByName.get(normalise(row.salesPersonName)) ?? null
        : null

      values.push({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        candidateId,
        candidateName: row.candidateName,
        salesPersonId,
        salesPersonName: row.salesPersonName,
        managerName: row.managerName,
        scheduledAt: row.scheduledAt,
        round: row.round,
        status: row.status,
        durationMinutes: row.durationMinutes,
        technology: row.technology,
        vendorCompany: row.vendorCompany,
        implementationPartner: row.implementationPartner,
        clientName: row.clientName,
        companyName: row.companyName,
        rateUsd: row.rateUsd,
        rateNote: row.rateNote,
        arrangedBy: row.arrangedBy,
        callWith: row.callWith,
        feedback: row.feedback,
        importKey: row.importKey,
      })
      perSheet[sheetIndex]!.imported += 1
    }
  }

  let insertedCount = 0
  if (values.length > 0) {
    await db.transaction(async (tx) => {
      for (let index = 0; index < values.length; index += 500) {
        const inserted = await tx
          .insert(interview)
          .values(values.slice(index, index + 500))
          .onConflictDoNothing()
          .returning({ id: interview.id })
        insertedCount += inserted.length
      }
      for (const sheet of perSheet) {
        if (sheet.imported === 0) continue
        await appendActivity(
          scope,
          {
            kind: 'import',
            summary: `Imported ${sheet.imported} interview${sheet.imported === 1 ? '' : 's'} from “${sheet.name}”`,
            metadata: { sheet: sheet.name, imported: sheet.imported },
          },
          tx,
        )
      }
    })
  }

  return {
    imported: insertedCount,
    duplicates,
    skipped: selected.reduce((sum, sheet) => sum + sheet.skipped, 0),
    matched,
    unmatchedNames: [...unmatchedNames].slice(0, 40),
    sheets: perSheet,
  }
}

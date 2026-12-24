import { and, eq, inArray } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, submission, teamMember, user } from '../../db/schema'
import { appendActivity } from '../activity/server'
import type { TeamScope } from '../teams/server'
import {
  buildSubmissionWorkbook,
  chainLabel,
  parseSubmissionWorkbook,
  type ImportField,
  type ParsedSubmissionSheet,
} from './import-sheet'
import { listSubmissionRecords } from './queries'
import type { SubmissionFilters, VendorChain } from './types'

const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  date: 'Date',
  chain: 'Chain',
  candidateName: 'Candidate',
  technology: 'Technology',
  recruiterName: 'Recruiter',
  vendorCompany: 'Vendor company',
  implementationPartner: 'Implementation partner',
  clientName: 'Client',
  rate: 'Rate',
  location: 'Location',
  feedback: 'Feedback',
}

export type SubmissionImportPreview = {
  sheets: Array<{
    name: string
    isSubmission: boolean
    headers: string[]
    mapping: Array<{ header: string; field: ImportField | null; label: string }>
    totalRows: number
    newRows: number
    duplicateRows: number
    skipped: number
    unmatched: string[]
    sample: Array<Record<string, string>>
    warnings: string[]
  }>
  totals: {
    totalRows: number
    newRows: number
    duplicateRows: number
    skipped: number
    unmatchedNames: number
  }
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

function normalise(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

async function existingImportKeys(scope: TeamScope, keys: string[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (let index = 0; index < keys.length; index += 500) {
    const chunk = keys.slice(index, index + 500)
    const rows = await db
      .select({ importKey: submission.importKey })
      .from(submission)
      .where(
        and(
          eq(submission.teamId, scope.teamId),
          inArray(submission.importKey, chunk),
        ),
      )
    for (const row of rows) if (row.importKey) found.add(row.importKey)
  }
  return found
}

function sampleOf(sheet: ParsedSubmissionSheet): Array<Record<string, string>> {
  return sheet.rows.slice(0, 5).map((row) => ({
    date: row.submittedAt.toISOString().slice(0, 10),
    chain: chainLabel(row.chain),
    candidateName: row.candidateName,
    technology: row.technology ?? '',
    recruiterName: row.recruiterName ?? '',
    vendorCompany: row.vendorCompany ?? '',
    implementationPartner: row.implementationPartner ?? '',
    clientName: row.clientName ?? '',
    rate: row.rateNote ?? (row.rateUsd !== null ? `$${row.rateUsd}/hr` : ''),
    location: row.location ?? '',
    feedback: row.feedback ?? '',
  }))
}

/** Read-only: show exactly what would land, before anything is written. */
export async function previewSubmissionImport(
  scope: TeamScope,
  base64: string,
): Promise<SubmissionImportPreview> {
  const parsed = parseSubmissionWorkbook(base64)
  const { candidateByName } = await importContext(scope)

  const importable = parsed.sheets.filter((sheet) => sheet.isSubmission)
  const keys = importable.flatMap((sheet) => sheet.rows.map((row) => row.importKey))
  const existing = await existingImportKeys(scope, [...new Set(keys)])

  // A row repeated across month tabs is the same row when it is imported, so preview it that way.
  const seen = new Set<string>()
  const allUnmatched = new Set<string>()
  const sheets = parsed.sheets.map((sheet) => {
    const unmatched = new Set<string>()
    let duplicateRows = 0
    for (const row of sheet.rows) {
      if (!candidateByName.has(normalise(row.candidateName))) {
        unmatched.add(row.candidateName)
        if (sheet.isSubmission) allUnmatched.add(row.candidateName)
      }
      if (!sheet.isSubmission) continue
      if (existing.has(row.importKey) || seen.has(row.importKey)) duplicateRows += 1
      else seen.add(row.importKey)
    }
    return {
      name: sheet.name,
      isSubmission: sheet.isSubmission,
      headers: sheet.headers,
      mapping: sheet.mapping.map((entry) => ({
        ...entry,
        label: entry.field ? IMPORT_FIELD_LABELS[entry.field] : 'Not imported',
      })),
      totalRows: sheet.rows.length,
      newRows: sheet.isSubmission ? sheet.rows.length - duplicateRows : 0,
      duplicateRows: sheet.isSubmission ? duplicateRows : 0,
      skipped: sheet.skipped,
      unmatched: [...unmatched],
      sample: sampleOf(sheet),
      warnings: sheet.warnings,
    }
  })

  return {
    sheets,
    totals: {
      totalRows: importable.reduce((sum, sheet) => sum + sheet.rows.length, 0),
      newRows: sheets.reduce((sum, sheet) => sum + sheet.newRows, 0),
      duplicateRows: sheets.reduce((sum, sheet) => sum + sheet.duplicateRows, 0),
      skipped: importable.reduce((sum, sheet) => sum + sheet.skipped, 0),
      unmatchedNames: allUnmatched.size,
    },
  }
}

export type SubmissionImportResult = {
  imported: number
  duplicates: number
  skipped: number
  matched: number
  unmatchedNames: string[]
  sheets: Array<{ name: string; imported: number; duplicates: number }>
  months: string[]
}

/** Import selected tabs. Safe to run twice: rows already present are skipped. */
export async function importSubmissionWorkbook(
  scope: TeamScope,
  base64: string,
  sheetNames: string[],
): Promise<SubmissionImportResult> {
  // Importing is ordinary recruiting work: every company member may do it.
  const parsed = parseSubmissionWorkbook(base64)
  const known = new Set(sheetNames)
  const selected = parsed.sheets.filter(
    (sheet) => sheet.isSubmission && known.has(sheet.name) && sheet.rows.length > 0,
  )
  if (selected.length === 0) throw new Error('Choose at least one submission tab to import')

  const { candidateByName, memberByName } = await importContext(scope)
  const allRows = selected.flatMap((sheet) => sheet.rows)
  const existing = await existingImportKeys(scope, [...new Set(allRows.map((row) => row.importKey))])

  const seen = new Set<string>()
  const months = new Set<string>()
  const unmatchedNames = new Set<string>()
  let matched = 0
  let duplicates = 0
  const perSheet = selected.map((sheet) => ({ name: sheet.name, imported: 0, duplicates: 0 }))

  const values: Array<typeof submission.$inferInsert> = []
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
      const recruiterId = row.recruiterName
        ? memberByName.get(normalise(row.recruiterName)) ?? null
        : null
      months.add(row.submittedAt.toISOString().slice(0, 7))
      values.push({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        recruiterId,
        recruiterName: row.recruiterName,
        candidateId,
        candidateName: row.candidateName,
        recipient: row.recipient,
        chain: row.chain,
        technology: row.technology,
        vendorCompany: row.vendorCompany,
        implementationPartner: row.implementationPartner,
        clientName: row.clientName,
        rateUsd: row.rateUsd,
        rateNote: row.rateNote,
        location: row.location,
        status: row.status,
        feedback: row.feedback,
        importKey: row.importKey,
        submittedAt: row.submittedAt,
        closedAt: row.status === 'placed' || row.status === 'rejected' || row.status === 'withdrawn' ? row.submittedAt : null,
      })
      perSheet[sheetIndex]!.imported += 1
    }
  }

  if (values.length > 0) {
    await db.transaction(async (tx) => {
      for (let index = 0; index < values.length; index += 500) {
        await tx.insert(submission).values(values.slice(index, index + 500)).onConflictDoNothing()
      }
      for (const sheet of perSheet) {
        if (sheet.imported === 0) continue
        await appendActivity(
          scope,
          {
            kind: 'import',
            summary: `Imported ${sheet.imported} submission${sheet.imported === 1 ? '' : 's'} from “${sheet.name}”`,
            metadata: { sheet: sheet.name, imported: sheet.imported },
          },
          tx,
        )
      }
    })
  }

  return {
    imported: values.length,
    duplicates,
    skipped: selected.reduce((sum, sheet) => sum + sheet.skipped, 0),
    matched,
    unmatchedNames: [...unmatchedNames].slice(0, 40),
    sheets: perSheet,
    months: [...months].sort().reverse(),
  }
}

/** The escape hatch: the same column order they already read, any filter, one click. */
export async function exportSubmissionsWorkbook(
  scope: TeamScope,
  filters: SubmissionFilters,
): Promise<{ filename: string; base64: string; count: number }> {
  const rows = await listSubmissionRecords(scope, { ...filters, limit: 10_000 })
  const workbook = buildSubmissionWorkbook(
    rows.map((row) => ({
      submittedAt: row.submittedAt,
      chain: row.chain as VendorChain,
      candidateName: row.candidateName,
      technology: row.technology,
      recruiterName: row.recruiterName,
      vendorCompany: row.vendorCompany,
      implementationPartner: row.implementationPartner,
      clientName: row.clientName,
      rateUsd: row.rateUsd,
      rateNote: row.rateNote,
      location: row.location,
      feedback: row.feedback,
    })),
    filters.month ?? 'all',
  )
  return { ...workbook, count: rows.length }
}

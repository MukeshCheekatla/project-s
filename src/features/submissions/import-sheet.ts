import { createHash } from 'node:crypto'
import * as XLSX from 'xlsx'
import { parseRate } from '@/features/bench'
import { assertWorkbookBounds } from '@/lib/workbook-bounds'
import { isSubmissionSheetName, monthFromSheetName, parseDateCell } from './dates'
import { chainLabel, type SubmissionStatus } from './domain'
import type { VendorChain } from './types'

/**
 * Reading the team's real workbook. The sheet is not a clean export: headers move,
 * months live in tab names, rates are `$68/hr` or `60`, and some rows are outside
 * consultants who never existed on the bench. Everything here is lenient on input
 * and honest about what it could not read.
 */

export const IMPORT_FIELDS = [
  'date',
  'chain',
  'candidateName',
  'technology',
  'recruiterName',
  'vendorCompany',
  'implementationPartner',
  'clientName',
  'rate',
  'location',
  'feedback',
] as const

export type ImportField = (typeof IMPORT_FIELDS)[number]

export type ImportedSubmission = {
  submittedAt: Date
  chain: VendorChain
  candidateName: string
  technology: string | null
  recruiterName: string | null
  vendorCompany: string | null
  implementationPartner: string | null
  clientName: string | null
  recipient: string
  rateUsd: number | null
  rateNote: string | null
  location: string | null
  status: SubmissionStatus
  feedback: string | null
  importKey: string
}

export type ParsedSubmissionSheet = {
  name: string
  /** True when the tab looks like a submission list; only these can be imported. */
  isSubmission: boolean
  headers: string[]
  mapping: Array<{ header: string; field: ImportField | null }>
  rows: ImportedSubmission[]
  skipped: number
  /** Human-readable reasons a row was dropped, deduplicated. */
  warnings: string[]
}

export type ParsedSubmissionWorkbook = {
  sheets: ParsedSubmissionSheet[]
}

export { chainLabel }

function cleanCell(value: unknown): string {
  return String(value ?? '').replace(/^\uFEFF/, '').trim()
}

function normaliseName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function parseChain(value: string): VendorChain {
  const text = value.trim().toLowerCase().replace(/\s+/g, '')
  if (!text) return 'other'
  if (text.includes('direct')) return 'direct_client'
  if (text.includes('client/pv') || text.includes('primevendor') || text.includes('pv/v')) {
    return 'client_pv_v'
  }
  if (text.includes('imp') || text.includes('implementation')) return 'client_imp_v'
  return 'other'
}

/** Only claims a status the sheet states plainly; feedback text stays untouched. */
function inferStatus(feedback: string): SubmissionStatus {
  const text = feedback.trim().toLowerCase()
  if (/(not\s*short\s*listed|not\s*shotlisted|duplicate submittal|position got on hold|slots filled|will not work)/.test(text)) return 'rejected'
  if (/(^|[^a-z])(rejected|reject\b|interview rejected)/.test(text)) return 'rejected'
  if (/^(placed|joined)\b/.test(text)) return 'placed'
  if (/withdrawn|vendor\s*drop|drop the submission|pulled back|backed out/.test(text)) return 'withdrawn'
  if (/screening was done|done with screening|scheduled technical screening|got technical screening|screening call/.test(text)) return 'reviewing'
  return 'submitted'
}

const FIELD_MATCHERS: Array<[ImportField, RegExp]> = [
  ['date', /^(date|submitted|submission date|date of submission)$/i],
  ['chain', /chain/i],
  ['candidateName', /^(candidate|consultant|resource|name|full name|candidate name|consultant name)$/i],
  ['technology', /(technology|technolog|skill|stack|position|role)/i],
  ['recruiterName', /(recruiter|sales\s*person|salesperson|^sales$|manager)/i],
  ['vendorCompany', /vendor(\s*(company|name))?/i],
  ['implementationPartner', /implementation/i],
  ['clientName', /client/i],
  ['rate', /rate|bill|pay/i],
  ['location', /location|city|state/i],
  ['feedback', /(feedback|comments?|remarks?|status)/i],
]

function matchField(header: string): ImportField | null {
  const text = cleanCell(header)
  if (!text) return null
  // The leading Sno/# column is never data.
  if (/^(s\.?no|sno|#|no\.?)$/i.test(text)) return null
  for (const [field, matcher] of FIELD_MATCHERS) {
    if (matcher.test(text)) return field
  }
  return null
}

function fingerprint(row: Omit<ImportedSubmission, 'importKey'>): string {
  const parts = [
    row.submittedAt.toISOString().slice(0, 10),
    normaliseName(row.candidateName),
    normaliseName(row.technology ?? ''),
    normaliseName(row.vendorCompany ?? ''),
    normaliseName(row.implementationPartner ?? ''),
    normaliseName(row.clientName ?? ''),
    String(row.rateUsd ?? ''),
    normaliseName(row.feedback ?? ''),
  ]
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32)
}

function buildRecipient(input: {
  clientName: string | null
  implementationPartner: string | null
  vendorCompany: string | null
}): string {
  return (
    input.clientName || input.implementationPartner || input.vendorCompany || 'Not recorded'
  )
}

export function parseSubmissionWorkbook(base64: string): ParsedSubmissionWorkbook {
  const data = base64.replace(/^data:[^,]*;base64,/, '')
  const workbook = XLSX.read(data, { type: 'base64' })
  assertWorkbookBounds(workbook)

  const sheets: ParsedSubmissionSheet[] = []

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue

    const table = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      raw: false,
      dateNF: 'yyyy-mm-dd',
    }) as unknown as string[][]

    const nonempty = table.filter((row) => row.some((cell) => cleanCell(cell) !== ''))
    if (nonempty.length === 0) continue

    const headers = (nonempty[0] ?? []).map(cleanCell)
    const mapping = headers.map((header) => ({ header, field: matchField(header) }))
    const fieldIndexes = new Map<ImportField, number>()
    for (const [index, entry] of mapping.entries()) {
      if (entry.field && !fieldIndexes.has(entry.field)) fieldIndexes.set(entry.field, index)
    }

    const sheetMonth = monthFromSheetName(name)
    const isSubmission = isSubmissionSheetName(name)
    const rows: ImportedSubmission[] = []
    let skipped = 0
    const warnings = new Set<string>()

    for (const raw of nonempty.slice(1)) {
      const read = (field: ImportField): string => {
        const index = fieldIndexes.get(field)
        return index === undefined ? '' : cleanCell(raw[index])
      }

      const candidateName = read('candidateName')
      if (!candidateName) {
        skipped += 1
        continue
      }

      const dateText = read('date')
      const fallback = sheetMonth ?? new Date()
      const submittedAt = parseDateCell(dateText, fallback)

      const rateText = read('rate')
      const rateUsd = parseRate(rateText)
      const feedbackText = read('feedback')

      const partial = {
        submittedAt,
        chain: parseChain(read('chain')),
        candidateName,
        technology: read('technology') || null,
        recruiterName: read('recruiterName') || null,
        vendorCompany: read('vendorCompany') || null,
        implementationPartner: read('implementationPartner') || null,
        clientName: read('clientName') || null,
        recipient: buildRecipient({
          clientName: read('clientName') || null,
          implementationPartner: read('implementationPartner') || null,
          vendorCompany: read('vendorCompany') || null,
        }),
        rateUsd,
        rateNote: rateText || null,
        location: read('location') || null,
        status: inferStatus(feedbackText),
        feedback: feedbackText || null,
      }

      if (fieldIndexes.get('date') === undefined && !sheetMonth) {
        warnings.add('Date column not found; rows were dated today.')
      }

      rows.push({ ...partial, importKey: fingerprint(partial) })
    }

    sheets.push({ name, isSubmission, headers, mapping, rows, skipped, warnings: [...warnings] })
  }

  return { sheets }
}

/** One row of the sheet, in the same order the team already reads it. */
export type ExportSubmissionRow = {
  submittedAt: Date
  chain: VendorChain
  candidateName: string
  technology: string | null
  recruiterName: string | null
  vendorCompany: string | null
  implementationPartner: string | null
  clientName: string | null
  rateUsd: number | null
  rateNote: string | null
  location: string | null
  feedback: string | null
}

const EXPORT_HEADERS = [
  'Date',
  'Chain',
  'Candidate Name',
  'Technology',
  'Recruiter',
  'Vendor company',
  'Implementation partner',
  'Client Name',
  'Rate',
  'Location',
  'Feedback',
]

export function buildSubmissionWorkbook(
  rows: ExportSubmissionRow[],
  scopeLabel: string,
): { filename: string; base64: string } {
  const body = rows.map((row) => [
    row.submittedAt.toISOString().slice(0, 10),
    chainLabel(row.chain),
    row.candidateName,
    row.technology ?? '',
    row.recruiterName ?? '',
    row.vendorCompany ?? '',
    row.implementationPartner ?? '',
    row.clientName ?? '',
    row.rateNote ?? (row.rateUsd !== null ? `$${row.rateUsd}/hr` : ''),
    row.location ?? '',
    row.feedback ?? '',
  ])

  const sheet = XLSX.utils.aoa_to_sheet([EXPORT_HEADERS, ...body])
  sheet['!cols'] = [
    { wch: 12 },
    { wch: 14 },
    { wch: 24 },
    { wch: 28 },
    { wch: 14 },
    { wch: 22 },
    { wch: 24 },
    { wch: 24 },
    { wch: 12 },
    { wch: 20 },
    { wch: 40 },
  ]

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'Submissions')
  const label = scopeLabel === 'all' ? 'all' : scopeLabel
  return {
    filename: `submissions-${label}-${new Date().toISOString().slice(0, 10)}.xlsx`,
    base64: XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' }),
  }
}

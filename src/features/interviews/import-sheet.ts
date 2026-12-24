import { createHash } from 'node:crypto'
import * as XLSX from 'xlsx'
import { parseRate } from '@/features/bench'
import { assertWorkbookBounds } from '@/lib/workbook-bounds'
import { monthFromSheetName } from '../submissions'
import { parseDateCell } from '../submissions'
import type { InterviewRound, InterviewStatus } from './types'

/**
 * The team's interview tabs. Every month is its own tab with the same 16 columns:
 * Date of Interview, Consultant Name, Skill, Company Name, Sales Person, Manager,
 * Vendor Company, Implementation, Client, Rate, Duration, Technical Screening/Tests,
 * Status, Arranged, Call with, Comments.
 *
 * The sheet has no round or status columns as such: the round lives in
 * "Technical Screening/Tests" and the outcome lives in free text in "Status" and
 * "Comments", so both are derived here and the original text is kept as feedback.
 */

export const INTERVIEW_FIELDS = [
  'scheduledAt',
  'candidateName',
  'technology',
  'companyName',
  'salesPersonName',
  'managerName',
  'vendorCompany',
  'implementationPartner',
  'clientName',
  'rate',
  'duration',
  'roundText',
  'statusText',
  'arrangedBy',
  'callWith',
  'comments',
] as const

export type InterviewField = (typeof INTERVIEW_FIELDS)[number]

export type ImportedInterview = {
  scheduledAt: Date
  candidateName: string
  technology: string | null
  companyName: string | null
  salesPersonName: string | null
  managerName: string | null
  vendorCompany: string | null
  implementationPartner: string | null
  clientName: string | null
  rateUsd: number | null
  rateNote: string | null
  durationMinutes: number | null
  round: InterviewRound
  status: InterviewStatus
  arrangedBy: string | null
  callWith: string | null
  feedback: string | null
  importKey: string
}

export type ParsedInterviewSheet = {
  name: string
  isInterview: boolean
  headers: string[]
  mapping: Record<string, string>
  rows: ImportedInterview[]
  skipped: number
  warnings: string[]
}

export type ParsedInterviewWorkbook = {
  sheets: ParsedInterviewSheet[]
}

function cleanCell(value: unknown): string {
  return String(value ?? '').replace(/^\uFEFF/, '').trim()
}

function normalise(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Ordered: "Vendor Company" must match vendor before the generic company matcher. */
const FIELD_MATCHERS: Array<[InterviewField, RegExp]> = [
  ['scheduledAt', /^(date of interview|interview date|date)$/i],
  ['candidateName', /^(consultant|consultant name|candidate|candidate name|resource|name|full name)$/i],
  ['technology', /^(skill|skills|technology|position|role|stack)$/i],
  ['salesPersonName', /(sales\s*person|salesperson|^sales$|recruiter)/i],
  ['managerName', /^manager$/i],
  ['vendorCompany', /vendor/i],
  ['implementationPartner', /implementation/i],
  ['clientName', /^client/i],
  ['companyName', /^company/i],
  ['rate', /rate|bill|pay/i],
  ['duration', /duration/i],
  ['roundText', /(technical screening|screening\s*\/?\s*tests?|^tests?$|^round$)/i],
  ['arrangedBy', /arranged/i],
  ['callWith', /call with/i],
  ['statusText', /^status$/i],
  ['comments', /(comments?|feedback|remarks?)/i],
]

function matchField(header: string): InterviewField | null {
  const text = cleanCell(header)
  if (!text) return null
  if (/^(s\.?no|sno|#|no\.?)$/i.test(text)) return null
  for (const [field, matcher] of FIELD_MATCHERS) {
    if (matcher.test(text)) return field
  }
  return null
}

/** "NOV Interviews- 2026" and "Sep Interview-2026". */
export function isInterviewSheetName(name: string): boolean {
  return /interview/i.test(name) && !/submission|out\s*-?\s*side|pivot/i.test(name)
}

/** A tab whose headers identify it even when the name does not say "interview". */
function looksLikeInterviewTab(name: string, headers: string[]): boolean {
  if (/submission|out\s*-?\s*side|pivot/i.test(name)) return false
  const fields = headers.map(matchField)
  return (
    isInterviewSheetName(name) ||
    (fields.includes('scheduledAt') &&
      (fields.includes('roundText') || fields.includes('salesPersonName')))
  )
}

/** "26 minutes", "30 Mins", "1:15 mins", "1 hr 15". */
export function parseDurationMinutes(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!text) return null

  const clock = text.match(/^(\d{1,2}):(\d{2})/)
  if (clock) return Number(clock[1]) * 60 + Number(clock[2])

  const hours = text.match(/(\d+)\s*(?:h\b|hr|hrs|hour)/)
  const minutes = text.match(/(\d+)\s*(?:m\b|min|mins|minute)/)
  if (hours || minutes) {
    return (hours ? Number(hours[1]) * 60 : 0) + (minutes ? Number(minutes[1]) : 0)
  }

  const bare = text.match(/\d+/)
  return bare ? Number(bare[0]) : null
}

/** The round hides in "Technical Screening/Tests": Screening, L1, L2 Round, F2F... */
export function parseRound(value: string): InterviewRound {
  const text = value.trim().toLowerCase()
  if (!text) return 'other'
  if (/screen|telephonic|intro/.test(text)) return 'screening'
  if (/\bl\s*3\b|level\s*3|round\s*3|\br3\b/.test(text)) return 'l3'
  if (/\bl\s*2\b|level\s*2|round\s*2|\br2\b/.test(text)) return 'l2'
  if (/\bl\s*1\b|level\s*1|round\s*1|\br1\b/.test(text)) return 'l1'
  if (/f2f|face|final|client|in.?person/.test(text)) return 'f2f'
  if (/\bhr\b|behavioral/.test(text)) return 'hr'
  return 'other'
}

/**
 * "Status" and "Comments" are free text. Waiting states win over "clear" so that
 * "Clear, waiting for next round" stays pending rather than looking like an offer.
 */
export function inferInterviewStatus(
  statusText: string,
  comments: string,
  scheduledAt: Date,
): InterviewStatus {
  const text = `${statusText} ${comments}`.toLowerCase()
  if (/reject|declin|not selected|failed/.test(text)) return 'rejected'
  if (/cancel/.test(text)) return 'cancelled'
  if (/no.?show|didn'?t attend|not attended/.test(text)) return 'no_show'
  if (/waiting|pending|awaiting|yet to|feedback/.test(text)) return 'pending_feedback'
  if (/clear|select|pass|went well|good|positive|proceed/.test(text)) return 'cleared'
  if (/done|complet|finish/.test(text)) return 'completed'
  if (/schedul|slot|upcoming/.test(text)) return 'scheduled'
  return scheduledAt.getTime() > Date.now() ? 'scheduled' : 'pending_feedback'
}

function fingerprint(row: Omit<ImportedInterview, 'importKey'>): string {
  const parts = [
    row.scheduledAt.toISOString().slice(0, 10),
    normalise(row.candidateName),
    row.round,
    normalise(row.clientName ?? ''),
    normalise(row.technology ?? ''),
    String(row.rateUsd ?? row.rateNote ?? ''),
    String(row.durationMinutes ?? ''),
    normalise(row.feedback ?? ''),
  ]
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32)
}

export function parseInterviewWorkbook(base64: string): ParsedInterviewWorkbook {
  const data = base64.replace(/^data:[^,]*;base64,/, '')
  const workbook = XLSX.read(data, { type: 'base64' })
  assertWorkbookBounds(workbook)

  const sheets: ParsedInterviewSheet[] = []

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
    const fieldIndexes = new Map<InterviewField, number>()
    const mapping: Record<string, string> = {}
    for (const [index, header] of headers.entries()) {
      const field = matchField(header)
      if (!field) continue
      mapping[header] = field
      if (!fieldIndexes.has(field)) fieldIndexes.set(field, index)
    }

    const isInterview = looksLikeInterviewTab(name, headers)
    const sheetMonth = monthFromSheetName(name)
    const rows: ImportedInterview[] = []
    const warnings = new Set<string>()
    let skipped = 0

    for (const raw of nonempty.slice(1)) {
      const read = (field: InterviewField): string => {
        const index = fieldIndexes.get(field)
        return index === undefined ? '' : cleanCell(raw[index])
      }

      const candidateName = read('candidateName')
      if (!candidateName) {
        skipped += 1
        continue
      }

      const fallback = sheetMonth ?? new Date()
      const scheduledAt = parseDateCell(read('scheduledAt'), fallback)
      if (fieldIndexes.get('scheduledAt') === undefined && !sheetMonth) {
        warnings.add('Date of Interview not found; rows were dated today.')
      }

      const rateText = read('rate')
      const statusText = read('statusText')
      const comments = read('comments')
      const roundText = read('roundText')

      const partial = {
        scheduledAt,
        candidateName,
        technology: read('technology') || null,
        companyName: read('companyName') || null,
        salesPersonName: read('salesPersonName') || null,
        managerName: read('managerName') || null,
        vendorCompany: read('vendorCompany') || null,
        implementationPartner: read('implementationPartner') || null,
        clientName: read('clientName') || null,
        rateUsd: parseRate(rateText),
        rateNote: rateText || null,
        durationMinutes: parseDurationMinutes(read('duration')),
        round: parseRound(roundText),
        status: inferInterviewStatus(statusText, comments, scheduledAt),
        arrangedBy: read('arrangedBy') || null,
        callWith: read('callWith') || null,
        feedback: [statusText, comments].filter(Boolean).join(' — ') || null,
      }

      rows.push({ ...partial, importKey: fingerprint(partial) })
    }

    sheets.push({ name, isInterview, headers, mapping, rows, skipped, warnings: [...warnings] })
  }

  return { sheets }
}

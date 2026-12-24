import { and, desc, eq, sql } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { db } from '../../db'
import { assertWorkbookBounds } from '../../lib/workbook-bounds'
import { bench, candidate, importProfile, teamMember, user } from '../../db/schema'
import { appendActivity } from '../activity/server'
import {
  createBenchRecord,
  getBenchFields,
  getBenchRecord,
  saveBenchFieldsRecord,
  TEMPLATE_FIELDS,
  type BenchField,
} from '../bench/server'
import { readField } from './values'
import { splitFullName } from './profile'
import { cleanLocation } from '../../lib/clean-location'
import { normalizeEmail, normalizeLinkedinUrl, normalizePhone, primaryIdentityKey } from '../provenance'
import type { TeamScope } from '../teams/server'

export type ParsedSheet = {
  name: string
  headers: string[]
  rows: string[][]
}

export type ParsedWorkbook = {
  sheets: ParsedSheet[]
}

import { parseRate, parseWorkMode, parseYears } from '../bench'
import {
  CANONICAL_FIELDS,
  CUSTOM_FIELD,
  SKIP_FIELD,
  suggestMapping,
  type ColumnMapping,
} from './import-shared'

export {
  CANONICAL_FIELDS,
  CUSTOM_FIELD,
  SKIP_FIELD,
  signatureOf,
  suggestMapping,
} from './import-shared'
export { parseRate, parseYears } from '../bench'
export type { ColumnMapping } from './import-shared'

const canonicalFields = new Set<string>(CANONICAL_FIELDS)

/** Remove a leading byte-order mark and surrounding whitespace from a cell. */
function cleanCell(value: unknown): string {
  return String(value ?? '').replace(/^\uFEFF/, '').trim()
}

function parseSheet(sheet: XLSX.WorkSheet): { headers: string[]; rows: string[][] } {
  const table = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: '',
    raw: false,
  }) as unknown as string[][]

  const nonempty = table.filter((row) => row.some((cell) => cleanCell(cell) !== ''))
  if (nonempty.length === 0) return { headers: [], rows: [] }

  const rawHeaders = (nonempty[0] ?? []).map(cleanCell)
  const dataRows = nonempty.slice(1)

  // Drop columns that have neither a header nor any data (common with padded spreadsheets).
  const keep = rawHeaders
    .map((header, index) => ({ header, index }))
    .filter(
      ({ header, index }) =>
        header !== '' || dataRows.some((row) => cleanCell(row[index]) !== ''),
    )
    .map(({ index }) => index)

  if (keep.length === 0) return { headers: [], rows: [] }

  const headers = keep.map((index) => rawHeaders[index] || `Column ${index + 1}`)
  const rows = dataRows.map((row) => keep.map((index) => cleanCell(row[index])))

  return { headers, rows }
}

/**
 * Read every sheet in the workbook. A real workbook usually holds several different
 * lists (bench, submissions, credentials), so the caller decides which sheets to import.
 */
export function parseWorkbook(base64: string): ParsedWorkbook {
  // Accept both raw base64 and a data URL prefix.
  const data = base64.replace(/^data:[^,]*;base64,/, '')
  const workbook = XLSX.read(data, { type: 'base64' })
  assertWorkbookBounds(workbook)

  const sheets: ParsedSheet[] = []
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue
    // Keep every tab visible in the preview, even an empty/new one: a teammate
    // who just added a sheet must see it rather than wonder where it went.
    const parsed = parseSheet(sheet)
    sheets.push({ name, ...parsed })
  }

  return { sheets }
}

function parseAvailability(
  value: string,
): 'available' | 'on_project' | 'on_hold' | 'unavailable' | null {
  const normalized = value.toLowerCase().replace(/[\s-]+/g, '_')
  if (['on_hold', 'hold', 'onhold', 'paused', 'hold_on'].includes(normalized)) return 'on_hold'
  if (['available', 'bench', 'open', 'yes'].includes(normalized)) return 'available'
  if (['on_project', 'onproject', 'deployed', 'active', 'working'].includes(normalized)) {
    return 'on_project'
  }
  if (['unavailable', 'not_available', 'placed', 'no'].includes(normalized)) return 'unavailable'
  return null
}

export type ImportInput = {
  headers: string[]
  rows: string[][]
  mapping: ColumnMapping
  customNames?: Record<string, string>
  benchId?: string
  newBenchName?: string
}

export type ImportResult = {
  imported: number
  skipped: number
  fieldsAdded: number
  duplicates: number
  benchId: string
  benchName: string
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'field'
  )
}

/** Unique values in first-seen order, compared without case or padding. */
function distinctValues(values: string[]): string[] {
  const seen = new Map<string, string>()
  for (const raw of values) {
    const value = raw.trim()
    if (!value) continue
    const key = value.toLowerCase()
    if (!seen.has(key)) seen.set(key, value)
  }
  return [...seen.values()]
}

function looksNumeric(value: string): boolean {
  const stripped = value
    .replace(/[$,\s]/g, '')
    .replace(/\/hr$/i, '')
    .replace(/%$/, '')
  return /^-?\d+(?:\.\d+)?$/.test(stripped)
}

/**
 * Infer the editor a column should use from its own data. Categorical columns
 * become dropdowns holding the imported values, the way the sheet behaved.
 */
function inferShape(values: string[]): { type: BenchField['type']; options: string[] } {
  const present = values.map((value) => value.trim()).filter(Boolean)
  if (present.length === 0) return { type: 'text', options: [] }
  if (present.every(looksNumeric)) return { type: 'number', options: [] }

  const unique = distinctValues(values)
  if (unique.length > 1 && unique.length <= 15 && unique.length < present.length) {
    return { type: 'dropdown', options: unique.slice(0, 50) }
  }
  return { type: 'text', options: [] }
}

function columnValues(input: ImportInput, index: number): string[] {
  return input.rows.map((row) => row[index] ?? '')
}

function mergeOptions(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing.map((option) => option.toLowerCase()))
  const merged = [...existing]
  for (const option of incoming) {
    const value = option.trim()
    if (!value || seen.has(value.toLowerCase())) continue
    seen.add(value.toLowerCase())
    merged.push(value)
  }
  return merged
}

/**
 * Columns for a table created by an import: the mapped canonical columns plus one
 * column per custom header, typed from the imported values. This keeps every
 * sheet's table independent.
 */
function fieldsFromMapping(input: ImportInput): BenchField[] {
  const fields: BenchField[] = []
  const usedKeys = new Set<string>()
  const usedLabels = new Set<string>()

  function add(field: BenchField) {
    if (usedKeys.has(field.key) || usedLabels.has(field.label.toLowerCase())) return
    usedKeys.add(field.key)
    usedLabels.add(field.label.toLowerCase())
    fields.push(field)
  }

  // Keep the sheet's own column order. Sno stays first when it is first on the sheet.
  for (const [index, header] of input.headers.entries()) {
    const target = input.mapping[header] ?? CUSTOM_FIELD
    if (target === SKIP_FIELD) continue
    const shape = inferShape(columnValues(input, index))

    if (canonicalFields.has(target)) {
      // LinkedIn/email/phone are private identity columns, not visible bench fields.
      if (target === 'linkedinUrl' || target === 'email' || target === 'phone') continue
      const template = TEMPLATE_FIELDS.find((field) => field.key === target)
      if (!template) continue
      const field: BenchField = { ...template, options: [...template.options] }
      if (target === 'workAuthorization') {
        // Imported authorizations may not be in the default list.
        field.options = mergeOptions(field.options, distinctValues(columnValues(input, index)))
      } else if (target === 'workMode') {
        field.options = mergeOptions(
          field.options,
          columnValues(input, index)
            .map((value) => parseWorkMode(value))
            .filter((value) => value !== null),
        )
      } else if (target === 'location' && shape.type === 'dropdown') {
        field.type = 'dropdown'
        field.options = shape.options
      }
      add(field)
      continue
    }

    if (target !== CUSTOM_FIELD) {
      if (!usedKeys.has(target)) {
        add({ key: target, label: header, type: shape.type, options: shape.options, hidden: false })
      }
      continue
    }

    const label = (input.customNames?.[header] ?? header).trim()
    if (!label) continue
    const base = `custom_${slugify(label)}`
    let key = base
    let suffix = 2
    while (usedKeys.has(key)) key = `${base}_${suffix++}`
    add({ key, label, type: shape.type, options: shape.options, hidden: false })
  }

  // A table still needs Name and Role when the sheet named those columns differently.
  for (const key of ['title', 'fullName'] as const) {
    if (fields.some((field) => field.key === key)) continue
    const template = TEMPLATE_FIELDS.find((field) => field.key === key)
    if (template) fields.unshift({ ...template, options: [...template.options] })
  }

  return fields
}

export type WorkbookSheetInfo = {
  name: string
  headers: string[]
  rowCount: number
  mapping: Record<string, string>
  /** Looks like a bench/hotlist tab rather than submissions, interviews or a pivot. */
  recommended: boolean
  /** A table with this name already exists, so a re-upload would skip it. */
  hasTable: boolean
}

function looksLikeBenchTab(name: string, mapping: Record<string, string>): boolean {
  if (/submission|interview|pivot|report/i.test(name)) return false
  const hasName = Object.values(mapping).includes('fullName')
  return hasName || /bench|hotlist|consultant|resource|active/i.test(name)
}

async function existingTableNames(scope: TeamScope): Promise<Set<string>> {
  const rows = await db
    .select({ name: bench.name })
    .from(bench)
    .where(eq(bench.teamId, scope.teamId))
  return new Set(rows.map((row) => row.name.trim().toLowerCase()))
}

/** Show every tab in the workbook so one upload can create one table per tab. */
export async function previewConsultantWorkbook(
  scope: TeamScope,
  base64: string,
): Promise<{ sheets: WorkbookSheetInfo[] }> {
  const workbook = parseWorkbook(base64)
  const taken = await existingTableNames(scope)

  return {
    sheets: workbook.sheets.map((sheet) => {
      const mapping = suggestMapping(sheet.headers, sheet.rows)
      const tableName = sheet.name.trim().slice(0, 60).toLowerCase()
      return {
        name: sheet.name,
        headers: sheet.headers,
        rowCount: sheet.rows.length,
        mapping,
        recommended: looksLikeBenchTab(sheet.name, mapping),
        hasTable: taken.has(tableName),
      }
    }),
  }
}

export type WorkbookSheetResult = {
  name: string
  benchName: string | null
  imported: number
  skipped: number
  duplicates: number
  skippedBecauseTableExists: boolean
}

/** One table per selected tab. Re-running the same workbook skips tabs already imported. */
export async function importConsultantWorkbook(
  scope: TeamScope,
  base64: string,
  sheetNames: string[],
): Promise<{ sheets: WorkbookSheetResult[]; tablesCreated: number }> {
  const workbook = parseWorkbook(base64)
  const wanted = new Set(sheetNames)
  const taken = await existingTableNames(scope)
  const results: WorkbookSheetResult[] = []
  let tablesCreated = 0

  for (const sheet of workbook.sheets) {
    if (!wanted.has(sheet.name)) continue
    const tableName = sheet.name.trim().slice(0, 60) || 'Imported table'

    if (taken.has(tableName.toLowerCase())) {
      results.push({
        name: sheet.name,
        benchName: tableName,
        imported: 0,
        skipped: sheet.rows.length,
        duplicates: 0,
        skippedBecauseTableExists: true,
      })
      continue
    }

    if (sheet.headers.length === 0) {
      results.push({
        name: sheet.name,
        benchName: null,
        imported: 0,
        skipped: sheet.rows.length,
        duplicates: 0,
        skippedBecauseTableExists: false,
      })
      continue
    }

    const mapping = suggestMapping(sheet.headers, sheet.rows)
    const result = await importCandidateRecords(scope, {
      headers: sheet.headers,
      rows: sheet.rows,
      mapping,
      newBenchName: tableName,
    })
    taken.add(result.benchName.trim().toLowerCase())
    tablesCreated += 1
    results.push({
      name: sheet.name,
      benchName: result.benchName,
      imported: result.imported,
      skipped: result.skipped,
      duplicates: result.duplicates,
      skippedBecauseTableExists: false,
    })
  }

  return { sheets: results, tablesCreated }
}

export async function importCandidateRecords(
  scope: TeamScope,
  input: ImportInput,
): Promise<ImportResult> {
  // Validate numeric ranges before creating the bench or writing anything, so
  // one out-of-range cell cannot leave a half-imported bench behind. The batched
  // candidate inserts below additionally run in one transaction (see end of fn).
  for (const [index, header] of input.headers.entries()) {
    const target = input.mapping[header]
    if (target !== 'experienceYears' && target !== 'rateUsd') continue
    const parse = target === 'experienceYears' ? parseYears : parseRate
    for (const [rowIndex, row] of input.rows.entries()) {
      const parsed = parse((row[index] ?? '').trim())
      if (parsed !== null && parsed > 2_147_483_647) {
        throw new Error(
          'Row ' +
            (rowIndex + 2) +
            ' has an out-of-range ' +
            (target === 'experienceYears' ? 'experience value' : 'rate') +
            '; nothing was imported',
        )
      }
    }
  }

  let bench = input.benchId ? await getBenchRecord(scope, input.benchId) : null
  if (!bench) {
    if (!input.newBenchName) throw new Error('Table not found')
    bench = await createBenchRecord(scope, input.newBenchName, fieldsFromMapping(input))
  }
  const benchId = bench.id

  const fields = await getBenchFields(scope, benchId)
  const byLabel = new Map(fields.map((field) => [field.label.trim().toLowerCase(), field]))
  const byKey = new Map(fields.map((field) => [field.key, field]))
  const usedKeys = new Set(fields.map((field) => field.key))
  const optionValues = new Map<string, Set<string>>()
  let fieldsAdded = 0

  /** Remember values so a dropdown column can offer everything the sheet contained. */
  function noteOption(key: string, value: string) {
    const field = byKey.get(key)
    if (!field || field.type !== 'dropdown') return
    const values = optionValues.get(key) ?? new Set<string>()
    values.add(value)
    optionValues.set(key, values)
  }

  /** Resolve a custom column to the user's field, creating the field if it is new. */
  function customKeyFor(header: string, index: number): string | null {
    const label = (input.customNames?.[header] ?? header).trim()
    if (!label) return null

    const existing = byLabel.get(label.toLowerCase())
    if (existing) return existing.key

    if (fields.length >= 60) return null

    const base = `custom_${slugify(label)}`
    let key = base
    let suffix = 2
    while (usedKeys.has(key)) key = `${base}_${suffix++}`

    const shape = inferShape(columnValues(input, index))
    const field: BenchField = {
      key,
      label,
      type: shape.type,
      options: shape.options,
      hidden: false,
    }
    fields.push(field)
    byLabel.set(label.toLowerCase(), field)
    byKey.set(key, field)
    usedKeys.add(key)
    fieldsAdded += 1
    return key
  }

  const [highest] = await db
    .select({ position: sql<number | null>`max(${candidate.position})` })
    .from(candidate)
    .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.benchId, benchId)))
  let nextPosition = (highest?.position ?? -1) + 1

  // Profile identity is per-team, not per-bench: an existing name, LinkedIn,
  // email or phone match anywhere in the firm makes this row a duplicate.
  const existingTeam = await db
    .select({
      fullName: candidate.fullName,
      linkedinUrl: candidate.linkedinUrl,
      email: candidate.email,
      phone: candidate.phone,
    })
    .from(candidate)
    .where(eq(candidate.teamId, scope.teamId))
  const seenNames = new Set(
    existingTeam.map((row) => row.fullName.trim().toLowerCase().replace(/\s+/g, ' ')),
  )
  const seenLinkedin = new Set(
    existingTeam.map((row) => normalizeLinkedinUrl(row.linkedinUrl)).filter(Boolean),
  )
  const seenEmail = new Set(existingTeam.map((row) => normalizeEmail(row.email)).filter(Boolean))
  const seenPhone = new Set(
    existingTeam.map((row) => normalizePhone(row.phone) || (row.phone ?? '').trim()).filter(Boolean),
  )

  // The sheet's Recruiter column is a teammate's name, so link rows to the real account.
  const members = await db
    .select({ userId: teamMember.userId, name: user.name })
    .from(teamMember)
    .innerJoin(user, eq(user.id, teamMember.userId))
    .where(eq(teamMember.teamId, scope.teamId))
  const memberByName = new Map(
    members.map((member) => [member.name.trim().toLowerCase().replace(/\s+/g, ' '), member.userId]),
  )
  const recruiterIndexes = input.headers
    .map((header, index) =>
      /^(recruiter|sales\s*person|salesperson|marketing\s*owner|assigned\s*to|owner)$/i.test(
        header.trim(),
      )
        ? index
        : -1,
    )
    .filter((index) => index >= 0)

  const values: Array<typeof candidate.$inferInsert> = []
  let skipped = 0
  let duplicates = 0

  for (const row of input.rows) {
    const record: Record<string, unknown> = {
      id: crypto.randomUUID(),
      teamId: scope.teamId,
      createdById: scope.userId,
      // Imported consultants belong to the recruiter who imported the sheet.
      assignedToId: scope.userId,
      benchId,
      skills: [],
      availability: 'available',
      customFields: {},
    }

    for (const [index, header] of input.headers.entries()) {
      const target = input.mapping[header] ?? CUSTOM_FIELD
      const value = (row[index] ?? '').trim()
      if (target === SKIP_FIELD || value === '') continue

      if (target === CUSTOM_FIELD) {
        const key = customKeyFor(header, index)
        if (key) {
          noteOption(key, value)
          const customFields = record.customFields as Record<string, string>
          customFields[key] = value
        }
        continue
      }

      // A stored workspace field key (the user's own column) is not canonical: keep it custom.
      if (!canonicalFields.has(target)) {
        let field = byKey.get(target)
        if (!field) {
          // The mapping may point at a column that changed table; keep the value
          // under its header instead of silently dropping it.
          const key = customKeyFor(header, index)
          field = key ? byKey.get(key) : undefined
        }
        if (field) {
          noteOption(field.key, value)
          const customFields = record.customFields as Record<string, string>
          customFields[field.key] = value
        }
        continue
      }

      switch (target) {
        case 'fullName':
          record.fullName = value
          break
        case 'title':
          record.title = value
          break
        case 'skills':
          record.skills = value
            .split(/[,;|]/)
            .map((skill) => skill.trim())
            .filter(Boolean)
          break
        case 'workAuthorization':
          noteOption('workAuthorization', value)
          record.workAuthorization = value
          break
        case 'experienceYears': {
          const years = parseYears(value)
          if (years !== null) record.experienceYears = years
          break
        }
        case 'location': {
          const cleaned = cleanLocation(value)
          noteOption('location', cleaned)
          record.location = cleaned || null
          break
        }
        case 'workMode': {
          const mode = parseWorkMode(value)
          if (mode) {
            noteOption('workMode', mode)
            record.workMode = mode
          }
          break
        }
        case 'companyName':
          noteOption('companyName', value)
          record.companyName = value
          break
        case 'rateUsd': {
          const rate = parseRate(value)
          // Rates under $20/hr are almost certainly a mis-mapped column
          // (SNo/experience leaking in). Keep null and let the row still import.
          if (rate !== null && rate >= 20) record.rateUsd = rate
          break
        }
        case 'availability': {
          const availability = parseAvailability(value)
          if (availability) {
            record.availability = availability
            // Existing tables may predate "on hold"; add it so the cell renders.
            noteOption('availability', availability)
          }
          break
        }
        case 'notes':
          record.notes = value
          break
        case 'linkedinUrl': {
          const linkedin = normalizeLinkedinUrl(value)
          if (linkedin) record.linkedinUrl = linkedin
          break
        }
        case 'email': {
          // Lenient like LinkedIn cells: an invalid address is dropped, the row still imports.
          const normalized = normalizeEmail(value)
          if (normalized && /^\S+@\S+$/.test(normalized)) record.email = normalized
          break
        }
        case 'phone': {
          const phone = normalizePhone(value) || value.trim()
          if (phone) record.phone = phone
          break
        }
      }
    }

    const fullName = String(record.fullName ?? '').trim()
    const title = String(record.title ?? '').trim()
    if (!fullName && !title) {
      skipped += 1
      continue
    }
    record.fullName = (fullName || title).slice(0, 120)
    const nameParts = splitFullName(String(record.fullName))
    record.firstName = nameParts.firstName
    record.lastName = nameParts.lastName
    // A bench sheet often has no Role column: its Technology is the role, and nobody
    // needs to see "Consultant" repeated on every row.
    const skills = Array.isArray(record.skills) ? (record.skills as string[]) : []
    record.title = (title || skills[0] || 'Consultant').slice(0, 120)

    for (const index of recruiterIndexes) {
      const raw = (row[index] ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
      const memberId = memberByName.get(raw)
      if (memberId) {
        record.assignedToId = memberId
        break
      }
    }

    const nameKey = String(record.fullName ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
    const linkedin =
      typeof record.linkedinUrl === 'string' ? record.linkedinUrl : ''
    const email = typeof record.email === 'string' ? record.email : ''
    const phone = typeof record.phone === 'string' ? record.phone : ''
    if (
      seenNames.has(nameKey) ||
      (linkedin && seenLinkedin.has(linkedin)) ||
      (email && seenEmail.has(email)) ||
      (phone && seenPhone.has(phone))
    ) {
      duplicates += 1
      continue
    }
    seenNames.add(nameKey)
    if (linkedin) seenLinkedin.add(linkedin)
    if (email) seenEmail.add(email)
    if (phone) seenPhone.add(phone)
    if (linkedin || email || phone) {
      // Priority inside primaryIdentityKey: linkedin, then email, then phone.
      record.identityKey = primaryIdentityKey({ linkedin, email, phone })
    }

    // Keep the sheet's own row order when imported rows are appended.
    record.position = nextPosition++

    values.push(record as typeof candidate.$inferInsert)
  }

  let fieldsChanged = fieldsAdded > 0
  for (const [key, incoming] of optionValues) {
    const field = byKey.get(key)
    if (!field) continue
    const merged = mergeOptions(field.options, [...incoming])
    if (merged.length !== field.options.length) {
      field.options = merged
      fieldsChanged = true
    }
  }

  if (fieldsChanged) {
    await saveBenchFieldsRecord(scope, benchId, fields)
  }

  /**
   * One audit event per import batch, written after the batch commits (the
   * values===0 path has no transaction, but an all-duplicate batch still
   * counts). Best-effort: the import has landed, so a failed audit must not
   * surface as a failed import (a retry would only re-report duplicates).
   * Workbook imports call this fn per sheet, so they audit per sheet.
   */
  async function recordImportActivity(result: ImportResult): Promise<void> {
    if (result.imported + result.duplicates === 0) return
    try {
      await appendActivity(scope, {
        kind: 'candidate.imported',
        summary: `Imported ${result.imported} consultants to ${result.benchName} (${result.duplicates} duplicates skipped, ${result.skipped} rows skipped)`,
        metadata: {
          benchId: result.benchId,
          imported: result.imported,
          duplicates: result.duplicates,
          skipped: result.skipped,
        },
      })
    } catch {
      // Audit is best-effort post-commit; never roll back or misreport a landed import.
    }
  }

  if (values.length === 0) {
    const result: ImportResult = {
      imported: 0,
      skipped,
      fieldsAdded,
      duplicates,
      benchId,
      benchName: bench.name,
    }
    await recordImportActivity(result)
    return result
  }

  // Insert atomically, re-checking names inside the transaction: a failed chunk
  // must not leave a partial import, and a retry (or a row committed by a
  // concurrent import just before this one) counts as a duplicate instead of a
  // second copy. Bench/fields writes above stay outside: the bench module owns
  // them, and they are additive/safe to re-run. Residual race: two truly
  // concurrent imports can still interleave between re-check and commit;
  // closing that needs an advisory lock, deferred until verified on Workers.
  let imported = 0
  await db.transaction(async (tx) => {
    const currentTeam = await tx
      .select({
        fullName: candidate.fullName,
        linkedinUrl: candidate.linkedinUrl,
        email: candidate.email,
        phone: candidate.phone,
      })
      .from(candidate)
      .where(eq(candidate.teamId, scope.teamId))
    const taken = new Set(
      currentTeam.map((row) => row.fullName.trim().toLowerCase().replace(/\s+/g, ' ')),
    )
    const takenLinkedin = new Set(
      currentTeam.map((row) => normalizeLinkedinUrl(row.linkedinUrl)).filter(Boolean),
    )
    const takenEmail = new Set(currentTeam.map((row) => normalizeEmail(row.email)).filter(Boolean))
    const takenPhone = new Set(
      currentTeam.map((row) => normalizePhone(row.phone) || (row.phone ?? '').trim()).filter(Boolean),
    )
    const fresh: typeof values = []
    for (const value of values) {
      const key = String(value.fullName ?? '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
      const linkedin = typeof value.linkedinUrl === 'string' ? value.linkedinUrl : ''
      const email = typeof value.email === 'string' ? value.email : ''
      const phone = typeof value.phone === 'string' ? value.phone : ''
      if (
        taken.has(key) ||
        (linkedin && takenLinkedin.has(linkedin)) ||
        (email && takenEmail.has(email)) ||
        (phone && takenPhone.has(phone))
      ) {
        continue
      }
      taken.add(key)
      if (linkedin) takenLinkedin.add(linkedin)
      if (email) takenEmail.add(email)
      if (phone) takenPhone.add(phone)
      fresh.push(value)
    }
    duplicates += values.length - fresh.length
    for (let index = 0; index < fresh.length; index += 100) {
      await tx.insert(candidate).values(fresh.slice(index, index + 100))
    }
    imported = fresh.length
  })

  const result: ImportResult = {
    imported,
    skipped,
    fieldsAdded,
    duplicates,
    benchId,
    benchName: bench.name,
  }
  await recordImportActivity(result)
  return result
}

const sampleValues: Record<string, string> = {
  fullName: 'Jane Doe',
  title: 'Senior Frontend Engineer',
  skills: 'React, TypeScript',
  workAuthorization: 'US Citizen',
  experienceYears: '8',
  location: 'Austin, TX',
  rateUsd: '120',
  availability: 'available',
  notes: 'Available in two weeks',
}

/**
 * Recommended import template built from the user's own visible fields, so the
 * template always matches the columns they actually use. Returns an .xlsx file.
 */
export function templateWorkbook(fields: BenchField[]): {
  filename: string
  base64: string
} {
  const visible = fields.filter((field) => !field.hidden)
  const headers = visible.map((field) => field.label)
  const example = visible.map((field) => sampleValues[field.key] ?? '')

  const sheet = XLSX.utils.aoa_to_sheet([headers, example])
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'Candidates')

  return {
    filename: 'consultant-import-template.xlsx',
    base64: XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' }),
  }
}

/** Export the current bench with the user's own columns, in their own order. */
export function candidatesWorkbook(
  fields: BenchField[],
  rows: Array<Parameters<typeof readField>[0]>,
): { filename: string; base64: string } {
  const visible = fields.filter((field) => !field.hidden)
  const headers = visible.map((field) => field.label)
  const data = rows.map((row) => visible.map((field) => readField(row, field.key)))

  const sheet = XLSX.utils.aoa_to_sheet([headers, ...data])
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'Bench')

  return {
    filename: `bench-${new Date().toISOString().slice(0, 10)}.xlsx`,
    base64: XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' }),
  }
}

export type ImportProfileSummary = {
  id: string
  name: string
  signature: string
  mapping: Record<string, string>
  customNames: Record<string, string>
}

export type SaveImportProfileInput = {
  name: string
  signature: string
  mapping: Record<string, string>
  customNames?: Record<string, string>
}

export type ProfileMatchSource = {
  signature: string
  mapping: Record<string, string>
  customNames?: Record<string, string>
}

export async function listImportProfiles(ownerId: string): Promise<ImportProfileSummary[]> {
  const rows = await db
    .select({
      id: importProfile.id,
      name: importProfile.name,
      signature: importProfile.signature,
      mapping: importProfile.mapping,
      customNames: importProfile.customNames,
    })
    .from(importProfile)
    .where(eq(importProfile.ownerId, ownerId))
    .orderBy(desc(importProfile.createdAt))

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    signature: row.signature,
    mapping: row.mapping ?? {},
    customNames: row.customNames ?? {},
  }))
}

/** Create or update a saved mapping for an (owner, signature) pair. */
export async function saveImportProfile(
  ownerId: string,
  input: SaveImportProfileInput,
): Promise<{ id: string }> {
  const [row] = await db
    .insert(importProfile)
    .values({
      id: crypto.randomUUID(),
      ownerId,
      name: input.name,
      signature: input.signature,
      mapping: input.mapping ?? {},
      customNames: input.customNames ?? {},
    })
    .onConflictDoUpdate({
      target: [importProfile.ownerId, importProfile.signature],
      set: {
        name: input.name,
        mapping: input.mapping ?? {},
        customNames: input.customNames ?? {},
      },
    })
    .returning({ id: importProfile.id })

  return { id: row.id }
}

/** Find a saved mapping whose signature matches, returning a defensive copy. */
export function matchProfile(
  profiles: ProfileMatchSource[],
  signature: string,
): { mapping: Record<string, string>; customNames: Record<string, string> } | null {
  const match = profiles.find((profile) => profile.signature === signature)
  if (!match) return null

  return {
    mapping: { ...match.mapping },
    customNames: { ...match.customNames },
  }
}

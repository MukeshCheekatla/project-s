import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isSubmissionSheetName } from './dates'
import { parseSubmissionWorkbook } from './import-sheet'

// The archived source workbook is not committed with the repo; without it the
// parser has nothing real to read, so the suite skips instead of failing.
const workbookPath = new URL(
  '../../../docs/archive/source-data/Submissions sheet.xlsx',
  import.meta.url,
)
const hasWorkbook = existsSync(workbookPath)
const workbookBase64 = hasWorkbook ? readFileSync(workbookPath).toString('base64') : ''

describe.skipIf(!hasWorkbook)('parseSubmissionWorkbook', () => {
  const parsed = parseSubmissionWorkbook(workbookBase64)

  it('finds the monthly submission tabs and the outside tab', () => {
    const names = parsed.sheets.map((sheet) => sheet.name)
    expect(names).toContain('Nov Submissions-2026')
    expect(names).toContain('OCT Submissions-2026')
    expect(names).toContain('out side submission')
  })

  it('does not treat the bench list or pivot table as submissions', () => {
    const bench = parsed.sheets.find((sheet) => sheet.name === 'Active Bench list ')
    expect(bench?.isSubmission).toBe(false)
    expect(isSubmissionSheetName('Pivot Table 1')).toBe(false)
  })

  it('maps a real November row to the sheet columns', () => {
    const sheet = parsed.sheets.find((entry) => entry.name === 'Nov Submissions-2026')
    expect(sheet).toBeDefined()
    const row = sheet!.rows[0]!
    expect(row.candidateName).toBe('Sachin')
    expect(row.technology).toBe('AI Engineer')
    expect(row.recruiterName).toBe('Amruth')
    expect(row.vendorCompany).toBe('infojiniconsulting')
    expect(row.clientName).toBe('Turing')
    expect(row.chain).toBe('direct_client')
    expect(row.rateUsd).toBe(68)
    expect(row.submittedAt.getUTCMonth()).toBe(10)
    expect(row.submittedAt.getUTCFullYear()).toBe(2026)
  })

  it('keeps an outside submission readable without a bench consultant', () => {
    const sheet = parsed.sheets.find((entry) => entry.name === 'out side submission')
    expect(sheet?.rows).toHaveLength(1)
    const row = sheet!.rows[0]!
    expect(row.candidateName).toBe('Deepak')
    expect(row.recipient).toBe('Optum')
    expect(row.rateUsd).toBe(65)
  })

  it('reads the recruiting tab with dashed dates and a POSITION column', () => {
    const sheet = parsed.sheets.find((entry) => entry.name === 'Recruiting Submissions')
    expect(sheet?.isSubmission).toBe(true)
    const row = sheet!.rows[0]!
    expect(row.candidateName).toBe('Sowmith Reddy Gantla')
    expect(row.technology).toBe('Automation Security Engineer')
    expect(row.recruiterName).toBe('SRAVYA')
    expect(row.submittedAt.getUTCFullYear()).toBe(2026)
    expect(row.submittedAt.getUTCMonth()).toBe(6)
    expect(row.submittedAt.getUTCDate()).toBe(17)
  })

  it('produces stable fingerprints so a re-upload skips the same rows', () => {
    const again = parseSubmissionWorkbook(workbookBase64)
    const first = parsed.sheets.find((sheet) => sheet.name === 'Nov Submissions-2026')!
    const second = again.sheets.find((sheet) => sheet.name === 'Nov Submissions-2026')!
    expect(second.rows[0]!.importKey).toBe(first.rows[0]!.importKey)
  })
})

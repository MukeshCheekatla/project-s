import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'

import { parseWorkbook, suggestMapping } from './import'

function workbookWith(...sheets: Array<[string, unknown[][]]>) {
  const book = XLSX.utils.book_new()
  for (const [name, rows] of sheets) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name)
  }
  return XLSX.write(book, { type: 'base64', bookType: 'xlsx' })
}

describe('suggestMapping LinkedIn column', () => {
  it('maps a LinkedIn header to linkedinUrl before the company rule', () => {
    const mapping = suggestMapping(['Full Name', 'LinkedIn URL', 'Company'], [['Ada Lovelace', 'https://linkedin.com/in/ada', 'Acme']])
    expect(mapping['LinkedIn URL']).toBe('linkedinUrl')
    expect(mapping['Company']).toBe('companyName')
    expect(mapping['Full Name']).toBe('fullName')
  })
})

describe('suggestMapping email/phone columns', () => {
  it('maps email and phone headers before company/name rules', () => {
    const mapping = suggestMapping(
      ['Full Name', 'Email Address', 'Phone', 'Company', 'Company Email', 'Contact Number', 'Mobile'],
      [['Ada Lovelace', 'ada@example.com', '5550102030', 'Acme', 'ada@acme.test', '5550102030', '5550102030']],
    )
    expect(mapping['Email Address']).toBe('email')
    expect(mapping['Company Email']).toBe('email')
    expect(mapping['Phone']).toBe('phone')
    expect(mapping['Contact Number']).toBe('phone')
    expect(mapping['Mobile']).toBe('phone')
    expect(mapping['Company']).toBe('companyName')
    expect(mapping['Full Name']).toBe('fullName')
  })

  it('maps E-mail / Cell No variants', () => {
    const mapping = suggestMapping(['E-mail', 'Cell No'], [['ada@example.com', '5550102030']])
    expect(mapping['E-mail']).toBe('email')
    expect(mapping['Cell No']).toBe('phone')
  })
})

describe('parseWorkbook', () => {
  it('shows a newly added tab alongside the existing ones', () => {
    const base64 = workbookWith(
      ['Bench', [['Full Name', 'Title'], ['Ada', 'Java Developer']]],
      ['New Month Bench', [['Full Name', 'Title'], ['Grace', 'Go Developer']]],
    )
    const names = parseWorkbook(base64).sheets.map((sheet) => sheet.name)
    expect(names).toContain('Bench')
    expect(names).toContain('New Month Bench')
  })

  it('rejects a workbook with more sheets than the bound', () => {
    const sheets: Array<[string, unknown[][]]> = []
    for (let i = 0; i < 101; i += 1) sheets.push(['S' + i, [['Full Name'], ['Ada']]])
    expect(() => parseWorkbook(workbookWith(...sheets))).toThrow(/sheets/)
  })

  it('rejects a sparse sheet whose declared range is inflated', () => {
    const sheet = {
      '!ref': 'A1:B200000',
      A1: { t: 's', v: 'Full Name' },
      B1: { t: 's', v: 'Title' },
      A200000: { t: 's', v: 'Ada' },
      B200000: { t: 's', v: 'Dev' },
    } as XLSX.WorkSheet
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Bench')
    const base64 = XLSX.write(book, { type: 'base64', bookType: 'xlsx' })
    expect(() => parseWorkbook(base64)).toThrow(/rows/)
  })

  it('still lists a tab with no headers, so nothing is silently dropped', () => {
    const base64 = workbookWith(
      ['Bench', [['Full Name'], ['Ada']]],
      ['Notes', []],
    )
    const sheets = parseWorkbook(base64).sheets
    expect(sheets.map((sheet) => sheet.name)).toContain('Notes')
    expect(sheets.find((sheet) => sheet.name === 'Notes')?.rows.length).toBe(0)
  })
})

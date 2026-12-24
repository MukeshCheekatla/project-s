import * as XLSX from 'xlsx'

/**
 * Bounds applied between XLSX.read and sheet_to_json in every workbook parser.
 * The base64 validators bound compressed size; these bound the decompressed
 * shape (sheet count, declared range) so a sparse sheet cannot force a huge
 * in-memory table. They are generous vs real team sheets.
 */
export const WORKBOOK_MAX_SHEETS = 100
export const WORKBOOK_MAX_ROWS_PER_SHEET = 50_000
export const WORKBOOK_MAX_COLS_PER_SHEET = 200

export function assertWorkbookBounds(workbook: XLSX.WorkBook): void {
  if (workbook.SheetNames.length > WORKBOOK_MAX_SHEETS) {
    throw new Error('Workbook exceeds the maximum of ' + WORKBOOK_MAX_SHEETS + ' sheets')
  }
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    const ref = sheet?.['!ref']
    if (!sheet || !ref) continue
    const range = XLSX.utils.decode_range(ref)
    const rows = range.e.r - range.s.r + 1
    const cols = range.e.c - range.s.c + 1
    if (rows > WORKBOOK_MAX_ROWS_PER_SHEET) {
      throw new Error(
        'Sheet ' + JSON.stringify(name) + ' exceeds the maximum of ' + WORKBOOK_MAX_ROWS_PER_SHEET + ' rows',
      )
    }
    if (cols > WORKBOOK_MAX_COLS_PER_SHEET) {
      throw new Error(
        'Sheet ' + JSON.stringify(name) + ' exceeds the maximum of ' + WORKBOOK_MAX_COLS_PER_SHEET + ' columns',
      )
    }
  }
}

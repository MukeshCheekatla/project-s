import { z } from 'zod'

import {
  importConsultantWorkbook,
  previewConsultantWorkbook,
} from '@/features/candidates/server'
import { importInterviewWorkbook, previewInterviewImport } from '@/features/interviews/server'
import { importSubmissionWorkbook, previewSubmissionImport } from '@/features/submissions/server'

import { defineTool } from './shared'

// The HTTP MCP endpoint caps a request body at 1 MB, so leave room for JSON overhead.
const MAX_WORKBOOK_BASE64 = 800_000

const workbookSchema = z.strictObject({
  workbookBase64: z
    .string()
    .trim()
    .min(1)
    .max(MAX_WORKBOOK_BASE64)
    .describe(
      'Base64 .xlsx workbook, raw or as a data URL. One upload can hold several sheets (bench, submissions, credentials).',
    ),
})

const importWorkbookSchema = workbookSchema.extend({
  sheetNames: z
    .array(z.string().trim().min(1).max(120))
    .min(1)
    .max(30)
    .describe(
      'Sheet names to import, normally taken from preview_consultant_import. Each sheet becomes one bench table.',
    ),
})

const importSubmissionsWorkbookSchema = workbookSchema.extend({
  sheetNames: z
    .array(z.string().trim().min(1).max(120))
    .min(1)
    .max(30)
    .describe('Submission sheet/tab names to import, exactly as named in the workbook.'),
})

const importInterviewsWorkbookSchema = workbookSchema.extend({
  sheetNames: z
    .array(z.string().trim().min(1).max(120))
    .min(1)
    .max(30)
    .describe('Interview sheet/tab names to import, exactly as named in the workbook.'),
})

export const importTools = [
  defineTool({
    name: 'preview_consultant_import',
    description:
      'Read a consultant workbook without writing anything: every sheet with its headers, row count, suggested column mapping and whether a table with that name already exists. Call this before import_consultant_workbook.',
    schema: workbookSchema,
    roles: ['bsr'],
    run: ({ scope }, input) => previewConsultantWorkbook(scope, input.workbookBase64),
  }),
  defineTool({
    name: 'import_consultant_workbook',
    description:
      'Import selected sheets of a consultant workbook into the bench. Creates one bench table per sheet, skips tabs already imported, and keeps the sheet row order. Re-running the same workbook is safe.',
    schema: importWorkbookSchema,
    roles: ['bsr'],
    run: ({ scope }, input) =>
      importConsultantWorkbook(scope, input.workbookBase64, input.sheetNames),
  }),
  defineTool({
    name: 'preview_submissions_import',
    description:
      'Dry-run a submission workbook without writing anything: per-sheet classification (new, duplicate and skipped rows, suggested column mapping, unmatched candidate names) plus totals. Call this before import_submissions_workbook to choose sheet names and see what would be imported.',
    schema: workbookSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => previewSubmissionImport(scope, input.workbookBase64),
  }),
  defineTool({
    name: 'import_submissions_workbook',
    description:
      'Import selected sheets of a submission workbook into this team submission history (migrating spreadsheet history). BULK WRITE: this creates submission rows in bulk — re-running the same workbook is safe because already-imported rows are skipped as duplicates. Returns imported/duplicates/skipped/matched counts, unmatchedNames, per-sheet breakdown and months touched, exactly as the service reports them. Sheet names must match the workbook tabs exactly (preview on the web first if unsure).',
    schema: importSubmissionsWorkbookSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) =>
      importSubmissionWorkbook(scope, input.workbookBase64, input.sheetNames),
  }),
  defineTool({
    name: 'preview_interviews_import',
    description:
      'Dry-run an interview workbook without writing anything: per-sheet classification (new, duplicate and skipped rows, suggested column mapping, unmatched candidate names). Call this before import_interviews_workbook to choose sheet names and see what would be imported. Only tabs classified as interview sheets are importable.',
    schema: workbookSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => previewInterviewImport(scope, input.workbookBase64),
  }),
  defineTool({
    name: 'import_interviews_workbook',
    description:
      'Import selected sheets of an interview workbook into this team interview history (migrating spreadsheet history). BULK WRITE: this creates interview rows in bulk — re-running the same workbook is safe because already-imported rows are skipped as duplicates. Returns imported/duplicates/skipped/matched counts, unmatchedNames and per-sheet breakdown, exactly as the service reports them. Only interview tabs import; sheet names must match the workbook tabs exactly (preview on the web first if unsure).',
    schema: importInterviewsWorkbookSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) =>
      importInterviewWorkbook(scope, input.workbookBase64, input.sheetNames),
  }),
]

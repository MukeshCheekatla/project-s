import { createServerFn } from '@tanstack/react-start'
import { assertTeamCanWrite } from '@/features/billing/server'
import { z } from 'zod'
import { requireTeamContext } from '@/features/teams/context'
import { submissionStatusFilterSchema, submissionStatusSchema } from '@/contracts/submission-status'

export { dateInputToSubmissionDate, todayInputDate } from './dates'
import { submitToRequirementRecord } from './submit'
import {
  createSubmissionRecord,
  deleteSubmissionRecords,
  exportSubmissionsWorkbook,
  importSubmissionWorkbook,
  listDuplicateWarnings as listDuplicateWarningsRecords,
  listSubmissionMonths as listSubmissionMonthRecords,
  listSubmissionRecords,
  listSubmissionRecordsPage,
  previewSubmissionImport,
  updateSubmissionSheetRecord,
  updateSubmissionStatusRecord,
} from './service'

const chainSchema = z.enum(['direct_client', 'client_imp_v', 'client_pv_v', 'other'])

const createSubmissionSchema = z
  .object({
    candidateId: z.string().min(1).nullable().optional(),
    /** Outside/imported rows may not exist on the bench. */
    candidateName: z.string().trim().min(2).max(160).optional(),
    requirementId: z.string().min(1).nullable().optional(),
    /** Optional: most sheet rows never went through a consent event. */
    consentEventId: z.string().min(1).nullable().optional(),
    recipient: z.string().trim().min(2).max(120),
    rateUsd: z.number().int().nonnegative().nullable().optional(),
    rateNote: z.string().trim().max(120).optional(),
    recruiterId: z.string().min(1).nullable().optional(),
    recruiterName: z.string().trim().max(120).optional(),
    chain: chainSchema.optional(),
    technology: z.string().trim().max(120).optional(),
    vendorCompany: z.string().trim().max(120).optional(),
    implementationPartner: z.string().trim().max(120).optional(),
    clientName: z.string().trim().max(120).optional(),
    location: z.string().trim().max(120).optional(),
    status: submissionStatusSchema.optional(),
    feedback: z.string().trim().max(2000).optional(),
    note: z.string().trim().max(2000).optional(),
    submittedAt: z.coerce.date().optional(),
    customFields: z
      .record(z.string().trim().min(1).max(120), z.string().max(2000))
      .refine((fields) => Object.keys(fields).length <= 50, 'At most 50 custom fields')
      .optional(),
  })
  .refine((row) => Boolean(row.candidateId || row.candidateName), {
    message: 'Choose a consultant or type the outside consultant name',
  })

const submissionFiltersSchema = z.object({
  q: z.string().trim().max(120).default(''),
  candidateId: z.string().min(1).optional(),
  status: submissionStatusFilterSchema.default('all'),
  recruiterId: z.string().max(120).optional(),
  chain: chainSchema.or(z.literal('all')).default('all'),
  /** 'YYYY-MM' month tab, or 'all'. */
  month: z
    .string()
    .regex(/^(\d{4}-\d{2}|all)$/)
    .default('all'),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
})

export const submitToRequirement = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        candidateId: z.string().min(1),
        requirementId: z.string().min(1),
        consentEventId: z.string().min(1).nullish(),
        rateUsd: z.number().int().nonnegative().nullish(),
        note: z.string().trim().max(2000).optional(),
        holdOverrideReason: z.string().trim().max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    await assertTeamCanWrite(scope)
    return submitToRequirementRecord(scope, data)
  })

export const createSubmission = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createSubmissionSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return createSubmissionRecord(context, data)
  })

export const listSubmissions = createServerFn({ method: 'GET' })
  .validator((input: unknown) => submissionFiltersSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return listSubmissionRecords(context, { ...data, status: data.status })
  })

export const listSubmissionsPage = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    submissionFiltersSchema
      .extend({
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const { page, pageSize, ...filters } = data
    return listSubmissionRecordsPage(context, filters, page, pageSize)
  })

export const updateSubmissionStatus = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1),
        to: submissionStatusSchema,
        note: z.string().trim().max(2000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return updateSubmissionStatusRecord(context, data.id, data.to, { note: data.note })
  })

export const deleteSubmissions = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string().min(1)).min(1).max(500),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return deleteSubmissionRecords(context, data.ids)
  })

export const listSubmissionMonths = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    return listSubmissionMonthRecords(context)
  })

export const updateSubmissionSheet = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1),
        submittedAt: z.coerce.date().optional(),
        chain: chainSchema.optional(),
        candidateName: z.string().trim().min(1).max(160).optional(),
        technology: z.string().trim().max(120).optional(),
        recruiterName: z.string().trim().max(120).optional(),
        vendorCompany: z.string().trim().max(160).optional(),
        implementationPartner: z.string().trim().max(160).optional(),
        clientName: z.string().trim().max(160).optional(),
        rate: z.string().trim().max(40).optional(),
        location: z.string().trim().max(160).optional(),
        feedback: z.string().trim().max(2000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    const { id, ...patch } = data
    return updateSubmissionSheetRecord(context, id, patch)
  })

const workbookSchema = z.object({
  filename: z.string().max(200).optional(),
  base64: z.string().min(16).max(20_000_000),
})

export const previewSubmissionWorkbook = createServerFn({ method: 'POST' })
  .validator((input: unknown) => workbookSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return previewSubmissionImport(context, data.base64)
  })

export const importSubmissionSheets = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    workbookSchema
      .extend({ sheets: z.array(z.string().min(1).max(120)).min(1).max(20) })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return importSubmissionWorkbook(context, data.base64, data.sheets)
  })

export const exportSubmissions = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        q: z.string().trim().max(120).default(''),
        status: submissionStatusFilterSchema.default('all'),
        chain: chainSchema.or(z.literal('all')).default('all'),
        month: z
          .string()
          .regex(/^(\d{4}-\d{2}|all)$/)
          .default('all'),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return exportSubmissionsWorkbook(context, data)
  })

export const listDuplicateWarnings = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    return listDuplicateWarningsRecords(context)
  })

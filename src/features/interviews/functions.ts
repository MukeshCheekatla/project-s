import { createServerFn } from '@tanstack/react-start'
import { assertTeamCanWrite } from '@/features/billing/server'
import { z } from 'zod'
import { requireTeamContext } from '@/features/teams/context'
import {
  createInterviewRecord,
  deleteInterviewRecord,
  importInterviewWorkbook,
  listInterviewRecords,
  listInterviewRecordsPage,
  listUpcomingInterviews,
  previewInterviewImport,
  updateInterviewRecord,
} from './service'

const roundSchema = z.enum(['screening', 'l1', 'l2', 'l3', 'f2f', 'hr', 'other'])
const statusSchema = z.enum([
  'scheduled',
  'completed',
  'cleared',
  'rejected',
  'cancelled',
  'no_show',
  'pending_feedback',
])

const interviewInputSchema = z.object({
  candidateId: z.string().min(1).nullable().optional(),
  candidateName: z.string().trim().max(120).optional(),
  submissionId: z.string().min(1).nullable().optional(),
  salesPersonId: z.string().min(1).nullable().optional(),
  salesPersonName: z.string().trim().max(120).optional(),
  managerName: z.string().trim().max(120).optional(),
  scheduledAt: z.coerce.date(),
  round: roundSchema.optional(),
  status: statusSchema.optional(),
  durationMinutes: z.number().int().nonnegative().nullable().optional(),
  technology: z.string().trim().max(160).optional(),
  vendorCompany: z.string().trim().max(120).optional(),
  implementationPartner: z.string().trim().max(120).optional(),
  clientName: z.string().trim().max(120).optional(),
  companyName: z.string().trim().max(120).optional(),
  rateUsd: z.number().int().nonnegative().nullable().optional(),
  rateNote: z.string().trim().max(40).optional(),
  arrangedBy: z.string().trim().max(120).optional(),
  callWith: z.string().trim().max(120).optional(),
  feedback: z.string().trim().max(4000).optional(),
  customFields: z.record(z.string(), z.string()).optional(),
})

const interviewFiltersSchema = z.object({
  q: z.string().trim().max(120).default(''),
  status: z
    .enum([
      'scheduled',
      'completed',
      'cleared',
      'rejected',
      'cancelled',
      'no_show',
      'pending_feedback',
      'all',
    ])
    .default('all'),
  round: z.enum(['screening', 'l1', 'l2', 'l3', 'f2f', 'hr', 'other', 'all']).default('all'),
  salesPersonId: z.string().max(120).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
})

export const createInterview = createServerFn({ method: 'POST' })
  .validator((input: unknown) => interviewInputSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return createInterviewRecord(context, data)
  })

export const listInterviews = createServerFn({ method: 'GET' })
  .validator((input: unknown) => interviewFiltersSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return listInterviewRecords(context, data)
  })

export const listInterviewsPage = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    interviewFiltersSchema
      .extend({
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const { page, pageSize, ...filters } = data
    return listInterviewRecordsPage(context, filters, page, pageSize)
  })

export const listUpcoming = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z.object({ days: z.number().int().min(1).max(90).default(14) }).parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return listUpcomingInterviews(context, data.days)
  })

export const updateInterview = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    interviewInputSchema.partial().extend({ id: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    const { id, ...patch } = data
    return updateInterviewRecord(context, id, patch)
  })

export const deleteInterview = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return deleteInterviewRecord(context, data.id)
  })

const workbookSchema = z.object({
  filename: z.string().max(200).optional(),
  base64: z.string().min(16).max(20_000_000),
})

export const previewInterviewWorkbook = createServerFn({ method: 'POST' })
  .validator((input: unknown) => workbookSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return previewInterviewImport(context, data.base64)
  })

export const importInterviewSheets = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    workbookSchema
      .extend({ sheets: z.array(z.string().min(1).max(120)).min(1).max(20) })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return importInterviewWorkbook(context, data.base64, data.sheets)
  })

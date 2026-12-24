import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { requireTeamContext } from '@/features/teams/context'
import {
  listActivity as listActivityRecords,
  listActivityKinds as listActivityKindsRecord,
  listActivityPage as listActivityPageRecord,
} from './service'

const activityFiltersSchema = z.object({
  candidateId: z.string().min(1).optional(),
  submissionId: z.string().min(1).optional(),
  requirementId: z.string().min(1).optional(),
  kind: z.string().trim().max(120).optional(),
})

export const listActivity = createServerFn({ method: 'GET' })
  .validator((input: unknown) => activityFiltersSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return listActivityRecords(context, data)
  })

export const listActivityPage = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    activityFiltersSchema
      .extend({
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const { page, pageSize, ...filters } = data
    return listActivityPageRecord(context, filters, page, pageSize)
  })

export const listActivityKinds = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    return listActivityKindsRecord(context)
  })

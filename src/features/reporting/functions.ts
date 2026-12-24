import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { requireTeamContext } from '@/features/teams/context'
import {
  getConsultantVendorMatrix,
  getDashboardSummary,
  getInterviewFunnel,
  getRecruiterScoreboard,
  getSubmissionTrend,
  listFollowUps,
} from './service'

export const getDashboard = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    return getDashboardSummary(context)
  })

export const getTrend = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({
        from: z.coerce.date(),
        to: z.coerce.date(),
        bucket: z.enum(['day', 'week', 'month']).default('day'),
        personId: z.string().min(1).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return getSubmissionTrend(context, {
      from: data.from,
      to: data.to,
      bucket: data.bucket,
      recruiterId: data.personId,
    })
  })

export const getInterviewFunnelReport = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({
        from: z.coerce.date(),
        to: z.coerce.date(),
        personId: z.string().min(1).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return getInterviewFunnel(context, data.from, data.to, data.personId)
  })

const monthKeySchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM')

export const getScoreboard = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z.object({ month: monthKeySchema }).parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return getRecruiterScoreboard(context, data)
  })

export const getVendorMatrix = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({
        month: monthKeySchema,
        personId: z.string().min(1).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return getConsultantVendorMatrix(context, data)
  })

export const getFollowUps = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({
        silenceDays: z.number().int().min(1).max(90).default(7),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return listFollowUps(context, data)
  })

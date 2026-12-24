import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { requireTeamContext } from '@/features/teams/context'
import {
  createBillingCheckoutRecord,
  createBillingPortalRecord,
  getBillingOverviewRecord,
} from './service'

const intervalSchema = z.object({ interval: z.enum(['monthly', 'annual']) })
const emptySchema = z.object({}).default({})

export const getBillingOverview = createServerFn({ method: 'GET' })
  .validator((input: unknown) => emptySchema.parse(input ?? {}))
  .handler(async () => {
    const scope = await requireTeamContext()
    return getBillingOverviewRecord(scope)
  })

export const createBillingCheckout = createServerFn({ method: 'POST' })
  .validator((input: unknown) => intervalSchema.parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    return createBillingCheckoutRecord(scope, data.interval)
  })

export const openBillingPortal = createServerFn({ method: 'POST' })
  .validator((input: unknown) => emptySchema.parse(input ?? {}))
  .handler(async () => {
    const scope = await requireTeamContext()
    return createBillingPortalRecord(scope)
  })
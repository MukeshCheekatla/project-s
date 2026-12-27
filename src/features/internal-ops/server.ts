import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

/** Every handler below is operator-only: verify the session before touching data.
 * Dynamic import so the operator server function (and its auth/db graph) stays
 * out of the client bundle — a static import here leaks pg/dotenv into the
 * browser and kills hydration. */
async function requireOperator() {
  const { ensureOperator } = await import('../owner-console/server')
  await ensureOperator({ data: {} })
}

/** Company status change input */
const approveCompanySchema = z.object({
  companyId: z.string(),
  note: z.string().optional(),
})

const suspendCompanySchema = z.object({
  companyId: z.string(),
  note: z.string().optional(),
})

const restoreCompanySchema = z.object({
  companyId: z.string(),
  note: z.string().optional(),
})

/** User listing - simple schema */
const listUsersSchema = z.object({})

/** Server function: list companies */
export const listCompaniesFn = createServerFn({ method: 'GET' })
  .validator(() => z.object({}))
  .handler(async () => {
    await requireOperator()
    const { listCompanies } = await import('./service')
    return await listCompanies()
  })

/** Server function: approve company */
export const approveCompanyFn = createServerFn({ method: 'POST' })
  .validator(approveCompanySchema)
  .handler(async ({ data }) => {
    await requireOperator()
    const { approveCompany } = await import('./service')
    return await approveCompany(data)
  })

/** Server function: suspend company */
export const suspendCompanyFn = createServerFn({ method: 'POST' })
  .validator(suspendCompanySchema)
  .handler(async ({ data }) => {
    await requireOperator()
    const { suspendCompany } = await import('./service')
    return await suspendCompany(data)
  })

/** Server function: restore company */
export const restoreCompanyFn = createServerFn({ method: 'POST' })
  .validator(restoreCompanySchema)
  .handler(async ({ data }) => {
    await requireOperator()
    const { restoreCompany } = await import('./service')
    return await restoreCompany(data)
  })

/** Server function: list users */
export const listUsersFn = createServerFn({ method: 'GET' })
  .validator(listUsersSchema)
  .handler(async () => {
    await requireOperator()
    const { listUsers } = await import('./service')
    return await listUsers()
  })

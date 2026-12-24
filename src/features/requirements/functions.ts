import { createServerFn } from '@tanstack/react-start'
import { assertTeamCanWrite } from '@/features/billing/server'
import { z } from 'zod'
import { requireTeamContext } from '@/features/teams/context'
import { dispatchAlertsForCreatedRequirement } from '../alerts/server'
import {
  closeRequirementRecord,
  createClientRecord,
  createRequirementRecord,
  listClientRecords,
  listRequirementRecords,
  listRequirementRecordsPage,
  listRequirementVersionRecords,
  updateRequirementRecord,
} from './service'

const createClientSchema = z.object({
  name: z.string().trim().min(2).max(120),
  kind: z.enum(['client', 'vendor', 'both']),
  location: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(2000).optional(),
})

/**
 * Server-boundary validation for a versioned requirement. strict() means a client
 * cannot smuggle in teamId, ownerId or version: those are assigned from the session.
 */
export const createRequirementSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    clientId: z.string().min(1),
    source: z.string().trim().min(1).max(2000),
    skills: z.array(z.string().trim().min(1)).max(30).optional(),
    location: z.string().trim().max(120).optional(),
    workAuthorization: z.string().trim().max(40).optional(),
    rateUsd: z.number().int().nonnegative().optional(),
    expiresAt: z.coerce.date().optional(),
    notes: z.string().trim().max(2000).optional(),
    employmentType: z.enum(['c2c', 'w2', 'c2h', 'fulltime']).default('c2c'),
    workMode: z.enum(['onsite', 'remote', 'hybrid']).optional(),
    description: z.string().trim().max(20_000).optional(),
    experienceMin: z.number().int().nonnegative().max(60).optional(),
    experienceMax: z.number().int().nonnegative().max(60).optional(),
    recruiterEmail: z.string().trim().max(200).optional(),
    isPublic: z.boolean().default(false),
    publishedAt: z.coerce.date().optional(),
    slug: z.string().trim().min(1).max(200).optional(),
    status: z.enum(['open', 'closed', 'expired']).optional(),
    keyRequirements: z.array(z.string().trim().min(1)).max(30).optional(),
    city: z.string().trim().max(120).optional(),
    state: z.string().trim().max(120).optional(),
    ts: z.string().trim().min(1).max(40).optional(),
    workPref: z.string().trim().max(40).optional(),
    contract: z.string().trim().max(40).optional(),
  })
  .strict()

const requirementFiltersSchema = z.object({
  q: z.string().trim().max(120).default(''),
  status: z.enum(['open', 'closed', 'expired', 'all']).default('all'),
})

export const createClient = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createClientSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return createClientRecord(context, data)
  })

export const listClients = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    return listClientRecords(context)
  })

export const createRequirement = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createRequirementSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    const created = await createRequirementRecord(context, data)
    await dispatchAlertsForCreatedRequirement(context, created.id)
    return created
  })

export const listRequirements = createServerFn({ method: 'GET' })
  .validator((input: unknown) => requirementFiltersSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return listRequirementRecords(context, data)
  })

export const listRequirementsPage = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    requirementFiltersSchema
      .extend({
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const { page, pageSize, ...filters } = data
    return listRequirementRecordsPage(context, filters, page, pageSize)
  })

export const listRequirementVersions = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return listRequirementVersionRecords(context, data.id)
  })

export const closeRequirement = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({ id: z.string().min(1), status: z.enum(['closed', 'expired']) })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return closeRequirementRecord(context, data.id, data.status)
  })

export const updateRequirement = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1),
        patch: z.object({
          title: z.string().trim().min(2).max(200).optional(),
          location: z.string().trim().max(120).optional(),
          rateUsd: z.number().int().nonnegative().optional(),
          expiresAt: z.coerce.date().optional(),
          status: z.enum(['open', 'closed', 'expired']).optional(),
          workMode: z.enum(['onsite', 'remote', 'hybrid']).optional(),
          employmentType: z.enum(['c2c', 'w2', 'c2h', 'fulltime']).optional(),
          skills: z.array(z.string().trim().min(1)).max(30).optional(),
          description: z.string().trim().max(20_000).optional(),
          isPublic: z.boolean().optional(),
        }),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return updateRequirementRecord(context, data.id, data.patch)
  })

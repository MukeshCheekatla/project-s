import { createServerFn } from '@tanstack/react-start'
import { assertTeamCanWrite } from '@/features/billing/server'
import { z } from 'zod'
import { availabilitySchema } from '@/contracts/availability'
import { requireTeamContext } from '@/features/teams/context'
import { normalizeLinkedinUrl } from '@/features/provenance/identity'
import { deleteCandidateRecord, updateCandidateRecord } from './service'

/** Edit-time consultant email: empty/null clears (service maps both to null); non-empty must look like an address. */
export const candidateEmailSchema = z
  .string()
  .trim()
  .max(254)
  .nullable()
  .optional()
  .refine((value) => value === undefined || value === null || value === '' || /^\S+@\S+$/.test(value), {
    message: 'Invalid email',
  })

/** Edit-time consultant phone: empty/null clears (service maps both to null); stored digits-normalized. */
export const candidatePhoneSchema = z.string().trim().max(40).nullable().optional()

/** Edit-time LinkedIn: empty/null clears (service maps both to null); non-empty must normalize to a profile URL. Mirrors the refine in candidates/functions.ts, plus null. */
export const candidateLinkedinUrlSchema = z
  .string()
  .trim()
  .max(300)
  .nullable()
  .optional()
  .refine((value) => value === undefined || value === null || value === '' || normalizeLinkedinUrl(value) !== '', {
    message: 'Invalid LinkedIn URL: expected https://www.linkedin.com/in/<slug>',
  })

export const candidatePatchSchema = z.object({
  id: z.string().min(1),
  fullName: z.string().trim().min(1).max(120).optional(),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  skills: z.array(z.string().trim().min(1)).max(30).optional(),
  location: z.string().trim().max(120).optional(),
  workAuthorization: z.string().trim().max(40).optional(),
  experienceYears: z.number().int().nonnegative().nullable().optional(),
  rateUsd: z.number().int().nonnegative().nullable().optional(),
  availability: availabilitySchema.optional(),
  companyName: z.string().trim().max(120).optional(),
  workMode: z.enum(['onsite', 'remote', 'hybrid']).optional(),
  notes: z.string().trim().max(2000).optional(),
  customFields: z
    .record(z.string().trim().min(1).max(120), z.string().max(2000))
    .refine((fields) => Object.keys(fields).length <= 50, 'At most 50 custom fields')
    .optional(),
  assignedToId: z.string().min(1).nullable().optional(),
  linkedinUrl: candidateLinkedinUrlSchema,
  email: candidateEmailSchema,
  phone: candidatePhoneSchema,
})

export const updateCandidate = createServerFn({ method: 'POST' })
  .validator((input: unknown) => candidatePatchSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    const { id, ...patch } = data
    return updateCandidateRecord(context, id, patch)
  })

export const deleteCandidate = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return deleteCandidateRecord(context, data.id)
  })


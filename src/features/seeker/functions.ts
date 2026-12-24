import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { z } from 'zod'

import { availabilitySchema } from '@/contracts/availability'
import { clientIpFromHeaders } from '@/features/public-requirements/functions'
import { requireTeamContext } from '@/features/teams/context'
import { ensureSession, getSession } from '@/lib/auth.functions'
import { passwordSchema } from '@/contracts/password'
import { enforceRateLimit, RATE_WINDOW } from '@/lib/rate-limit'

import {
  applyToJobRecord,
  createIndividualAccountRecord,
  getJobApplyStateRecord,
  getMyProfileRecord,
  listJobApplicantsRecord,
  listMyApplicationsRecord,
  updateMyProfileRecord,
} from './service'

const emptyInput = z.object({}).default({})

export const registerIndividualSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Enter your first name').max(60),
    lastName: z.string().trim().min(1, 'Enter your last name').max(60),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
    password: passwordSchema,
    title: z.string().trim().min(2, 'Enter your job title').max(120),
  })
  .strict()

export const updateMyProfileSchema = z
  .object({
    title: z.string().trim().min(2, 'Enter your job title').max(120),
    skills: z.array(z.string().trim().min(1).max(60)).max(30),
    location: z.string().trim().max(120).optional().default(''),
    workAuthorization: z.string().trim().max(40).optional().default(''),
    experienceYears: z.number().int().min(0).max(60).nullable().optional(),
    rateUsd: z.number().int().min(0).max(100000).nullable().optional(),
    availability: availabilitySchema,
    workMode: z.enum(['onsite', 'remote', 'hybrid']).nullable().optional(),
    phone: z.string().trim().max(40).optional().default(''),
    linkedinUrl: z.string().trim().max(500).optional().default(''),
  })
  .strict()

export const applyToJobSchema = z
  .object({
    requirementId: z.string().trim().min(1).max(120),
    note: z.string().trim().max(2000).optional().default(''),
  })
  .strict()

function optionalText(value: string): string | null {
  return value.length > 0 ? value : null
}

export const seekerRegisterLimitPerHour = 10

/** Public individual signup: creates the account without a team, then the page signs in. */
export const registerIndividualFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => registerIndividualSchema.parse(input))
  .handler(async ({ data }) => {
    const ip = clientIpFromHeaders(getRequestHeaders())
    enforceRateLimit('seeker:register:' + ip, seekerRegisterLimitPerHour, RATE_WINDOW.hour)
    const { userId } = await createIndividualAccountRecord(data)
    return { ok: true as const, userId }
  })

/** The signed-in individual's profile for /my-profile, or signedIn: false. */
export const getMyProfileFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => emptyInput.parse(input ?? {}))
  .handler(async () => {
    const session = await getSession().catch(() => null)
    if (!session?.user) return { signedIn: false as const, profile: null }
    return { signedIn: true as const, profile: await getMyProfileRecord(session.user.id) }
  })

/** Update the caller's own profile; the user id comes from the session only. */
export const updateMyProfileFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => updateMyProfileSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await ensureSession()
    const kind = await updateMyProfileRecord(session.user.id, {
      title: data.title,
      skills: data.skills,
      location: optionalText(data.location),
      workAuthorization: optionalText(data.workAuthorization),
      experienceYears: data.experienceYears ?? null,
      rateUsd: data.rateUsd ?? null,
      availability: data.availability,
      workMode: data.workMode ?? null,
      phone: optionalText(data.phone),
      linkedinUrl: optionalText(data.linkedinUrl),
    })
    return { ok: true as const, kind }
  })

/** Apply the signed-in individual to a public job. */
export const applyToJobFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => applyToJobSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await ensureSession()
    enforceRateLimit('seeker:apply:' + session.user.id, 60, RATE_WINDOW.hour)
    const { applicationId } = await applyToJobRecord(session.user.id, {
      requirementId: data.requirementId,
      note: optionalText(data.note),
    })
    return { ok: true as const, applicationId }
  })

/** Viewer state for a job detail: account kind, whether applied, and applicant count. */
export const getJobApplyStateFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({ requirementId: z.string().trim().min(1).max(120) }).parse(input))
  .handler(async ({ data }) => {
    const session = await getSession().catch(() => null)
    return getJobApplyStateRecord(session?.user?.id ?? null, data.requirementId)
  })

/** Jobs the signed-in individual applied to. */
export const listMyApplicationsFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => emptyInput.parse(input ?? {}))
  .handler(async () => {
    const session = await getSession().catch(() => null)
    if (!session?.user) return { items: [] }
    return { items: await listMyApplicationsRecord(session.user.id) }
  })

/** Employer applicant inbox: only applications to the caller's team jobs. */
export const listJobApplicantsFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z.object({ requirementId: z.string().trim().min(1).max(120).optional() }).parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return { items: await listJobApplicantsRecord(context, { requirementId: data.requirementId ?? null }) }
  })

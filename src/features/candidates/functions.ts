import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { assertTeamCanWrite } from '@/features/billing/server'
import { z } from 'zod'
import { availabilityFilterSchema, availabilitySchema } from '@/contracts/availability'
import { requireTeamContext } from '@/features/teams/context'
import { ensureSession, getSession } from '@/lib/auth.functions'
import { passwordSchema } from '@/contracts/password'
import { sendEmail } from '@/lib/email'
import { appBaseUrl } from '@/lib/app-url'
import { enforceRateLimit, enforceRateLimitAsync, RATE_WINDOW } from '@/lib/rate-limit'
import {
  candidatesWorkbook,
  listImportProfiles as listProfiles,
  matchProfile,
  saveImportProfile as saveProfile,
  signatureOf,
  templateWorkbook,
} from './import'
import {
  assignCandidateRecord,
  countCandidateKeywordsRecord,
  setConsultantPublicVisibilityRecord,
  createCandidateRecord,
  findCandidateDuplicates,
  upsertVersionedConsultantRecord,
  getCandidateRecord,
  listCandidateRecords,
  listCandidateRecordsPage,
  createConsultantClaimLinkRecord,
  verifyConsultantClaimRecord,
  getClaimedConsultantProfileRecord,
} from './service'
import {
  importCandidateRecords,
  importConsultantWorkbook as importConsultantWorkbookRecords,
  parseWorkbook,
  previewConsultantWorkbook as previewConsultantWorkbookSheets,
  suggestMapping,
} from './import'
import { normalizeLinkedinUrl, sha256Hex } from '../provenance/identity'
import { assertImportProfileWritable } from './import-profile-gate'
import { clientIpFromHeaders } from '../public-requirements/functions'
import { getBenchFields } from '@/features/bench/server'
import { getCandidateProfileRecord } from './profile-record'
import {
  getPublicConsultantRecord,
  listPublicConsultantRecordsPage,
  type PublicConsultantFilters,
} from './public'

/** Private consultant LinkedIn identity signal; the service canonicalizes it before storage. */
const linkedinUrlSchema = z
  .string()
  .trim()
  .max(500)
  .optional()
  .refine((value) => value === undefined || value === '' || normalizeLinkedinUrl(value) !== '', {
    message: 'Invalid LinkedIn URL: expected https://www.linkedin.com/in/<slug>',
  })

const consultantEmailSchema = z
  .string()
  .trim()
  .max(254)
  .optional()
  .refine((value) => value === undefined || value === '' || /^\S+@\S+$/.test(value), {
    message: 'Invalid email',
  })

const consultantPhoneSchema = z.string().trim().max(40).optional()

/**
 * Creation abuse controls (docs/company-join-and-profile-safety.md §3.2 P1).
 * Enforced in these server-fn handlers, not in service.ts: MCP and other
 * modules call the service directly and have their own transport limits.
 * The limiter is in-memory and per-process (src/lib/rate-limit.ts), so this
 * is a defense-in-depth cap, not a distributed quota.
 *
 * Single-create endpoints are manual one-by-one entry (bulk onboarding goes
 * through import, one call per sheet), so 300/hour/user is far above human
 * pace yet caps scripted profile creation; both create endpoints share the
 * key so splitting calls between them gets no extra allowance.
 */
export const CANDIDATE_CREATE_LIMIT_PER_HOUR = 300
export const CANDIDATE_CREATE_WINDOW_MS = RATE_WINDOW.hour

/**
 * Import caps count calls, not rows: one call can carry up to 5,000 rows
 * (importCandidatesSchema), and a row-aware quota would need a pre-parse.
 * 30/day/user and 100/day/team are generous for legit onboarding (a firm
 * imports a handful of sheets a day) while bounding repeatable bulk imports.
 */
export const CANDIDATE_IMPORT_LIMIT_PER_USER_PER_DAY = 30
export const CANDIDATE_IMPORT_LIMIT_PER_TEAM_PER_DAY = 100
export const CANDIDATE_IMPORT_WINDOW_MS = 24 * RATE_WINDOW.hour

export function candidateCreateRateLimitKey(userId: string): string {
  return `candidate:create:${userId}`
}
export function candidateImportUserRateLimitKey(userId: string): string {
  return `candidate:import:user:${userId}`
}
export function candidateImportTeamRateLimitKey(teamId: string): string {
  return `candidate:import:team:${teamId}`
}

/**
 * Preview/parse parses a workbook of up to 20MB (20,000,000 chars) before any
 * row validation: that CPU cost is the abuse surface. Legit use is a few
 * previews per import, so 60/hour/user is far above human pace while bounding
 * scripted parsing. Both parse endpoints share this key so switching between
 * them cannot double the allowance.
 */
export const CANDIDATE_PREVIEW_LIMIT_PER_HOUR = 60
export const CANDIDATE_PREVIEW_WINDOW_MS = RATE_WINDOW.hour

export function candidatePreviewRateLimitKey(userId: string): string {
  return `candidate:preview:${userId}`
}

/**
 * Unauthenticated public consultant reads (mirrors the public-jobs limits in
 * public-requirements/functions.ts). Detail exposes recruiter name/email, so
 * per-IP caps bound harvesting by enumerating ids; humans view a handful per
 * hour, hence 60/hour detail and 120/hour list per IP, same rationale as the
 * jobs caps. In-memory per-process defense in depth; header-less clients
 * share the "unknown" IP bucket.
 */
export const CANDIDATE_PUBLIC_CONSULTANT_DETAIL_LIMIT_PER_HOUR = 120
export const CANDIDATE_PUBLIC_CONSULTANT_LIST_LIMIT_PER_HOUR = 600
export const CANDIDATE_PUBLIC_CONSULTANT_DETAIL_WINDOW_MS = RATE_WINDOW.hour
export const CANDIDATE_PUBLIC_CONSULTANT_LIST_WINDOW_MS = RATE_WINDOW.hour

export function candidatePublicConsultantDetailRateLimitKey(ip: string): string {
  return `candidate:public-consultant-detail:${ip}`
}
export function candidatePublicConsultantListRateLimitKey(ip: string): string {
  return `candidate:public-consultant-list:${ip}`
}

function enforceCandidateCreateRateLimit(userId: string): void {
  enforceRateLimit(
    candidateCreateRateLimitKey(userId),
    CANDIDATE_CREATE_LIMIT_PER_HOUR,
    CANDIDATE_CREATE_WINDOW_MS,
  )
}

function enforceCandidatePreviewRateLimit(userId: string): void {
  enforceRateLimit(
    candidatePreviewRateLimitKey(userId),
    CANDIDATE_PREVIEW_LIMIT_PER_HOUR,
    CANDIDATE_PREVIEW_WINDOW_MS,
  )
}

function enforceCandidatePublicConsultantDetailRateLimit(): void {
  enforceRateLimit(
    candidatePublicConsultantDetailRateLimitKey(clientIpFromHeaders(getRequestHeaders())),
    CANDIDATE_PUBLIC_CONSULTANT_DETAIL_LIMIT_PER_HOUR,
    CANDIDATE_PUBLIC_CONSULTANT_DETAIL_WINDOW_MS,
  )
}

function enforceCandidatePublicConsultantListRateLimit(): void {
  enforceRateLimit(
    candidatePublicConsultantListRateLimitKey(clientIpFromHeaders(getRequestHeaders())),
    CANDIDATE_PUBLIC_CONSULTANT_LIST_LIMIT_PER_HOUR,
    CANDIDATE_PUBLIC_CONSULTANT_LIST_WINDOW_MS,
  )
}

function enforceCandidateImportRateLimit(scope: { userId: string; teamId: string }): void {
  enforceRateLimit(
    candidateImportUserRateLimitKey(scope.userId),
    CANDIDATE_IMPORT_LIMIT_PER_USER_PER_DAY,
    CANDIDATE_IMPORT_WINDOW_MS,
  )
  enforceRateLimit(
    candidateImportTeamRateLimitKey(scope.teamId),
    CANDIDATE_IMPORT_LIMIT_PER_TEAM_PER_DAY,
    CANDIDATE_IMPORT_WINDOW_MS,
  )
}

export const createCandidateSchema = z.object({
  benchId: z.string().min(1),
  fullName: z.string().trim().min(2).max(120),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  title: z.string().trim().min(2).max(120),
  skills: z.array(z.string().trim().min(1)).max(30),
  location: z.string().trim().max(120).optional(),
  workAuthorization: z.string().trim().max(40).optional(),
  experienceYears: z.number().int().nonnegative().optional(),
  rateUsd: z.number().int().nonnegative().optional(),
  availability: availabilitySchema.optional(),
  companyName: z.string().trim().max(120).optional(),
  workMode: z.enum(['onsite', 'remote', 'hybrid']).optional(),
  notes: z.string().trim().max(2000).optional(),
  customFields: z
    .record(z.string().trim().min(1).max(120), z.string().max(2000))
    .refine((fields) => Object.keys(fields).length <= 50, 'At most 50 custom fields')
    .optional(),
  assignedToId: z.string().min(1).optional(),
  linkedinUrl: linkedinUrlSchema,
  email: consultantEmailSchema,
  phone: consultantPhoneSchema,
})

/**
 * Server-boundary validation for a versioned consultant. strict() means a client
 * cannot smuggle in teamId, ownerId or version: those are assigned from the session.
 */
export const createVersionedConsultantSchema = z
  .object({
    benchId: z.string().min(1),
    fullName: z.string().trim().min(2).max(120),
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
    title: z.string().trim().min(2).max(120),
    source: z.string().trim().min(1).max(2000),
    skills: z.array(z.string().trim().min(1)).max(30).optional(),
    location: z.string().trim().max(120).optional(),
    workAuthorization: z.string().trim().max(40).optional(),
    experience: z.number().int().nonnegative().nullable().optional(),
    availability: availabilitySchema.optional(),
    rate: z.number().int().nonnegative().nullable().optional(),
    resumeText: z.string().trim().min(1).max(200_000),
    linkedinUrl: linkedinUrlSchema,
    email: consultantEmailSchema,
    phone: consultantPhoneSchema,
  })
  .strict()

const emptyInput = z.object({}).default({})

export const listCandidatesSchema = z.object({
  q: z.string().trim().max(200).default(''),
  availability: z.enum(['all', 'available', 'on_project', 'on_hold', 'unavailable']).default('all'),
  assignedTo: z.string().trim().min(1).max(120).optional(),
  benchId: z.string().trim().min(1).max(120).optional(),
})

export const listCandidates = createServerFn({ method: 'GET' })
  .validator((input: unknown) => listCandidatesSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const { benchId, ...filters } = data
    return listCandidateRecords(context, benchId ?? null, filters)
  })

export const listCandidatesPage = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({
        q: z.string().trim().max(200).default(''),
        availability: z.enum(['all', 'available', 'on_project', 'on_hold', 'unavailable']).default('all'),
        benchId: z.string().trim().min(1).max(120).optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
        sort: z
          .enum([
            'position.asc',
            'fullName.asc',
            'fullName.desc',
            'experienceYears.asc',
            'experienceYears.desc',
            'rateUsd.asc',
            'rateUsd.desc',
            'updatedAt.asc',
            'updatedAt.desc',
          ])
          .default('position.asc'),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const { benchId, page, pageSize, sort, ...filters } = data
    const [sortField, sortDirection] = sort.split('.')
    const recordSort =
      sortField === 'position'
        ? null
        : {
            field: sortField as 'fullName' | 'experienceYears' | 'rateUsd' | 'updatedAt',
            direction: sortDirection as 'asc' | 'desc',
          }
    return listCandidateRecordsPage(context, benchId ?? null, filters, page, pageSize, recordSort)
  })

export const getCandidate = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return getCandidateRecord(context, data.id)
  })

/**
 * The permanent profile: identity row, bench shape, resume versions, and the
 * consultant's submissions and interview rounds, all team-scoped server-side.
 */
export const publicConsultantFiltersSchema = z.object({
  q: z.string().trim().max(200).default(''),
  skills: z.string().trim().max(200).default(''),
  mode: z.enum(['all', 'onsite', 'remote', 'hybrid']).default('all'),
  visa: z.string().trim().max(40).default(''),
  state: z.string().trim().max(80).default(''),
  city: z.string().trim().max(80).default(''),
  minRate: z.string().trim().max(10).default(''),
  sort: z.enum(['updatedAt.desc', 'rateUsd.asc', 'rateUsd.desc', 'experienceYears.desc']).default('updatedAt.desc'),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
})

/** Public, cross-team read: available bench consultants other recruiters can find. No session needed. */
export const listPublicConsultantsPageFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => publicConsultantFiltersSchema.parse(input))
  .handler(async ({ data }) => {
    try {
      enforceCandidatePublicConsultantListRateLimit()
      const { page, pageSize, ...filters } = data
      const result = await listPublicConsultantRecordsPage(
        filters as PublicConsultantFilters,
        page,
        pageSize,
      )
      return { ok: true as const, ...result, message: null }
    } catch {
      return {
        ok: false as const,
        items: [],
        total: 0,
        page: data.page,
        pageSize: data.pageSize,
        pageCount: 1,
        message: 'Could not load consultants right now. Try again in a minute.',
      }
    }
  })

/** Public profile by raw id; only available consultants resolve. */
export const getPublicConsultantFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    try {
      enforceCandidatePublicConsultantDetailRateLimit()
      return { row: await getPublicConsultantRecord(data.id) }
    } catch {
      return { row: null }
    }
  })

export const getCandidateProfile = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return getCandidateProfileRecord(context, data.id)
  })

export const createCandidate = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createCandidateSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    enforceCandidateCreateRateLimit(context.userId)
    const { benchId, ...input } = data
    return createCandidateRecord(context, benchId, input)
  })

export const createVersionedConsultant = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createVersionedConsultantSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    enforceCandidateCreateRateLimit(context.userId)
    // Idempotent intake: resume/linkedin/email/phone matches append a version
    // instead of duplicating the profile. Response stays the candidate row.
    const result = await upsertVersionedConsultantRecord(context, data)
    return result.candidate
  })

export const assignCandidate = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1),
        assignedToId: z.string().min(1).nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return assignCandidateRecord(context, data.id, data.assignedToId)
  })

export const setConsultantPublicVisibilitySchema = z
  .object({
    id: z.string().min(1),
    visible: z.boolean(),
  })
  .strict()

/** Publish/unpublish one consultant to the public marketplace (owner/admin only, enforced in the service). */
export const setConsultantPublicVisibility = createServerFn({ method: 'POST' })
  .validator((input: unknown) => setConsultantPublicVisibilitySchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return setConsultantPublicVisibilityRecord(context, { candidateId: data.id, visible: data.visible })
  })

export const createConsultantClaimLinkSchema = z
  .object({
    candidateId: z.string().min(1),
  })
  .strict()

/**
 * Mint a consultant claim link and email it to the consultant. The raw
 * token is returned to this authorized (owner/admin/assignee) session as
 * well as emailed, so the link can be delivered manually when mail is
 * unconfigured (v1; mirrors invite-link handling). `sent` reports mail
 * delivery only — a failed send still leaves a valid stored token.
 */
export const createConsultantClaimLink = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createConsultantClaimLinkSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    enforceRateLimit('candidate:claim-link:' + context.userId, 10, RATE_WINDOW.hour)
    const link = await createConsultantClaimLinkRecord(context, { candidateId: data.candidateId })
    const claimUrl = appBaseUrl() + '/claim?token=' + encodeURIComponent(link.token)
    let sent = false
    try {
      const result = await sendEmail({
        to: link.email,
        subject: 'Claim your consultant profile',
        text:
          'Claim your consultant profile by creating your own login:\n\n' +
          claimUrl +
          '\n\nThis link expires in 72 hours and can be used once. If you did not expect it, ignore this email.',
        html:
          '<p>Claim your consultant profile by creating your own login:</p>' +
          '<p><a href="' + claimUrl + '">Claim your profile</a></p>' +
          '<p>This link expires in 72 hours and can be used once. If you did not expect it, ignore this email.</p>',
      })
      sent = result.sent
    } catch {
      sent = false
    }
    return { token: link.token, expiresAt: link.expiresAt.toISOString(), sent }
  })

export const verifyConsultantClaimSchema = z
  .object({
    token: z.string().trim().min(1).max(200),
    email: z.string().trim().max(254),
    password: passwordSchema,
  })
  .strict()

/**
 * Public claim completion: the emailed token plus the consultant's own
 * email and a new password create their login. No team context exists for
 * this caller by design. Rate-limited per token hash (v1; not per-IP).
 */
export const verifyConsultantClaim = createServerFn({ method: 'POST' })
  .validator((input: unknown) => verifyConsultantClaimSchema.parse(input))
  .handler(async ({ data }) => {
    const tokenHash = await sha256Hex(data.token)
    await enforceRateLimitAsync(
      'candidate:claim-verify:' + tokenHash.slice(0, 16),
      10,
      RATE_WINDOW.hour,
      'claim-verify:',
    )
    return verifyConsultantClaimRecord(data)
  })

/**
 * The signed-in claimed consultant's own profile. The claimed login has
 * no team membership, so team context cannot be used; the session is read
 * directly (same pattern as tenancy pending-join state). Unauthenticated
 * or unclaimed simply yields { profile: null }.
 */
export const getMyClaimedProfile = createServerFn({ method: 'GET' })
  .validator((input: unknown) => emptyInput.parse(input ?? {}))
  .handler(async () => {
    const session = await getSession().catch(() => null)
    if (!session?.user) return { profile: null }
    return { profile: await getClaimedConsultantProfileRecord(session.user.id) }
  })
export const findDuplicates = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({ fullName: z.string().trim().max(120), benchId: z.string().min(1) })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    return findCandidateDuplicates(context, data.benchId, data.fullName)
  })

export const exportCandidates = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({
        q: z.string().max(200),
        availability: availabilityFilterSchema,
        assignedTo: z.string().max(120).optional(),
        benchId: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const { benchId, ...filters } = data
    const [rows, fields] = await Promise.all([
      listCandidateRecords(context, benchId, filters),
      getBenchFields(context, benchId),
    ])
    return candidatesWorkbook(fields, rows)
  })

export const parseSpreadsheetSchema = z.object({ base64: z.string().min(16).max(20_000_000) })

export const parseSpreadsheet = createServerFn({ method: 'POST' })
  .validator((input: unknown) => parseSpreadsheetSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await ensureSession()
    enforceCandidatePreviewRateLimit(session.user.id)
    const parsed = parseWorkbook(data.base64)
    const profiles = await listProfiles(session.user.id)

    const sheets = parsed.sheets.map((sheet) => {
      const signature = signatureOf(sheet.headers)
      const match = matchProfile(profiles, signature)
      const suggested = suggestMapping(sheet.headers, sheet.rows)
      const mapping = match ? { ...suggested, ...match.mapping } : suggested

      return {
        ...sheet,
        signature,
        mapping,
        customNames: match?.customNames ?? {},
      }
    })

    return { sheets }
  })

export const listImportProfiles = createServerFn({ method: 'GET' })
  .validator((input: unknown) => emptyInput.parse(input ?? {}))
  .handler(async () => {
    const session = await ensureSession()
    return listProfiles(session.user.id)
  })

export const saveImportProfileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  signature: z.string().min(1).max(5000),
  mapping: z
    .record(z.string().max(200), z.string().max(120))
    .refine((m) => Object.keys(m).length <= 200, 'At most 200 mapped columns'),
  customNames: z
    .record(z.string().max(200), z.string().max(120))
    .refine((m) => Object.keys(m).length <= 200, 'At most 200 custom names')
    .optional(),
})

export const saveImportProfile = createServerFn({ method: 'POST' })
  .validator((input: unknown) => saveImportProfileSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await ensureSession()
    await assertImportProfileWritable(session.user.id)
    return saveProfile(session.user.id, data)
  })

export const getTemplate = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({ benchId: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const fields = await getBenchFields(context, data.benchId)
    return templateWorkbook(fields)
  })

const workbookSchema = z.object({
  filename: z.string().max(200).optional(),
  base64: z.string().min(16).max(20_000_000),
})

export const previewConsultantWorkbook = createServerFn({ method: 'POST' })
  .validator((input: unknown) => workbookSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    enforceCandidatePreviewRateLimit(context.userId)
    return previewConsultantWorkbookSheets(context, data.base64)
  })

export const importConsultantWorkbookSheets = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    workbookSchema
      .extend({ sheets: z.array(z.string().min(1).max(120)).min(1).max(30) })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    enforceCandidateImportRateLimit(context)
    return importConsultantWorkbookRecords(context, data.base64, data.sheets)
  })

export const importCandidatesSchema = z
  .object({
    headers: z.array(z.string().min(1).max(200)).min(1).max(200),
    rows: z.array(z.array(z.string().max(5000)).max(200)).max(5000),
    mapping: z
      .record(z.string().max(200), z.string().max(120))
      .refine((m) => Object.keys(m).length <= 200, 'At most 200 mapped columns'),
    customNames: z
      .record(z.string().max(200), z.string().max(120))
      .refine((m) => Object.keys(m).length <= 200, 'At most 200 custom names')
      .optional(),
    benchId: z.string().min(1).optional(),
    newBenchName: z.string().trim().min(1).max(60).optional(),
  })
  .refine((value) => Boolean(value.benchId || value.newBenchName), {
    message: 'Choose a table to import into.',
  })

export const importCandidates = createServerFn({ method: 'POST' })
  .validator((input: unknown) => importCandidatesSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    enforceCandidateImportRateLimit(context)
    return importCandidateRecords(context, data)
  })

/**
 * Server-boundary validation for resume keyword counting. strict() means a client
 * cannot smuggle in teamId/ownerId: tenancy always comes from the session.
 */
export const countResumeKeywordsSchema = z
  .object({
    candidateId: z.string().trim().min(1),
    keywords: z.array(z.string().trim().min(1).max(80)).min(1).max(50),
  })
  .strict()

export const countResumeKeywords = createServerFn({ method: 'POST' })
  .validator((input: unknown) => countResumeKeywordsSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return countCandidateKeywordsRecord(context, data.candidateId, data.keywords)
  })

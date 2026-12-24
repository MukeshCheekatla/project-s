import { z } from 'zod'

import { getPublicRequirementBySlug, listPublicRequirements } from '@/api/public'
import { listPublicConsultantRecordsPage } from '@/features/candidates/server'
import { listJobApplicantsRecord } from '@/features/seeker/server'

import { defineTool, id, pageLimit, pageOffset, type RunContext } from './shared'

// Published, PII-safe records only: every role may search the public
// marketplace, but seeker/consultant/operator get no team-scoped records here.
const PUBLIC_MARKET_ROLES = ['bsr', 'tr', 'employer', 'consultant', 'seeker', 'operator'] as const

const searchPublicRequirementsSchema = z.strictObject({
  q: z.string().trim().max(500).default(''),
  state: z.string().trim().max(120).optional(),
  workMode: z.enum(['onsite', 'remote', 'hybrid']).optional(),
  limit: pageLimit(),
})

const searchPublicConsultantsSchema = z.strictObject({
  q: z.string().trim().max(200).default(''),
  skills: z.string().trim().max(200).default(''),
  mode: z.enum(['all', 'onsite', 'remote', 'hybrid']).default('all'),
  visa: z.string().trim().max(40).default(''),
  state: z.string().trim().max(80).default(''),
  city: z.string().trim().max(80).default(''),
  minRate: z.string().trim().max(10).default(''),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
})

const getPublicJobSchema = z.strictObject({
  slugOrId: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe('Public job slug from /jobs/<slug>, or the job id when the job has no slug'),
})

const listJobApplicantsSchema = z.strictObject({
  requirementId: id().optional(),
  limit: pageLimit(),
  offset: pageOffset(),
})

// Shared by search_public_requirements and its search_public_jobs alias: one schema/handler path.
const searchPublicRequirementsRun = async (
  _context: RunContext,
  input: z.output<typeof searchPublicRequirementsSchema>,
) =>
  listPublicRequirements({
    q: input.q,
    skills: [],
    workMode: input.workMode ?? 'all',
    employmentType: 'all',
    location: input.state ?? '',
    company: '',
    state: input.state ?? '',
    city: '',
    posted: 'any',
    visa: '',
    experience: 'all',
    workType: 'any',
    jobType: 'all',
    education: 'all',
    compensation: 'all',
    securityClearance: 'all',
    category: '',
    experienceLevel: 'all',
    minRate: null,
    maxRate: null,
    limit: input.limit ?? 20,
  })

export const seekerTools = [
  defineTool({
    name: 'search_public_requirements',
    description:
      'Search published, PII-safe jobs across teams (title, description, location, company keyword). Returns one page (limit, default 20); use get_public_job for one job in full detail. Seekers and consultants never receive team-scoped records.',
    schema: searchPublicRequirementsSchema,
    roles: PUBLIC_MARKET_ROLES,
    run: searchPublicRequirementsRun,
  }),
  defineTool({
    name: 'search_public_jobs',
    description:
      'Job alias of search_public_requirements. Search published, PII-safe jobs across teams (title, description, location, company keyword). Returns one page (limit, default 20); use get_public_job for one job in full detail. Seekers and consultants never receive team-scoped records.',
    schema: searchPublicRequirementsSchema,
    roles: PUBLIC_MARKET_ROLES,
    run: searchPublicRequirementsRun,
  }),
  defineTool({
    name: 'get_public_job',
    description:
      'Read one published, PII-safe job in full detail (description, skills, rate, location, work mode, experience, work authorization, public poster/company contacts) by slug or id, plus up to 6 similar published jobs with overlapping skills. Use after search_public_jobs. Returns an error when the job is closed, unpublished or expired.',
    schema: getPublicJobSchema,
    roles: PUBLIC_MARKET_ROLES,
    run: async (_context, input) => {
      const result = await getPublicRequirementBySlug(input.slugOrId)
      if (!result.row)
        throw new Error(
          'Public job not found: it may be closed, unpublished or expired. Use search_public_jobs to find open jobs.',
        )
      return { job: result.row, similar: result.similar }
    },
  }),
  defineTool({
    name: 'search_public_consultants',
    description:
      'Search consultants other recruiters have published to the public marketplace (available and visibility on; PII-safe projection with no bench, notes, resume or private fields). Use this for cross-team consultant discovery; use search_consultants/list_consultants for your own team private consultants at any availability or visibility, and search_public_requirements for the jobs side. skills is a comma-separated string; minRate is a USD/hour lower-bound string.',
    schema: searchPublicConsultantsSchema,
    roles: PUBLIC_MARKET_ROLES,
    run: async (_context, input) => {
      const { page, pageSize, ...filters } = input
      return listPublicConsultantRecordsPage(filters, page, pageSize)
    },
  }),
  defineTool({
    name: 'list_job_applicants',
    description:
      'List the individual applicants who applied to jobs posted by the caller team, newest first, with applicant name, email, job title, note and date. Team-scoped to your own jobs only; pass requirementId to filter to one job. Returns a page (limit/offset, default 50) with totalCount and hasMore. For candidates another company submitted through the marketplace use list_incoming_submissions instead.',
    schema: listJobApplicantsSchema,
    roles: ['bsr', 'tr', 'employer'],
    run: ({ scope }, input) =>
      listJobApplicantsRecord(scope, { requirementId: input.requirementId ?? null }),
  }),
]
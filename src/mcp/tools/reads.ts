import { z } from 'zod'

import { c2cHourlyToW2Salary, w2SalaryToC2cHourly } from '@/features/discovery'
import {
  rankOpenRequirementsForProfile,
  searchJobRecords,
  suggestRatesRecord,
} from '@/features/discovery/server'
import { consultantProfileFromResumeText } from '@/features/my-candidates'
import { listRequirementRecords } from '@/features/requirements/server'
import { listSubmissionRecords } from '@/features/submissions/server'

import { defineTool, pageLimit, pageOffset, submissionStatusSchema, type RunContext } from './shared'

const listRequirementsSchema = z.strictObject({
  q: z.string().trim().max(500).default(''),
  status: z.enum(['all', 'open', 'closed', 'expired']).default('all'),
  limit: pageLimit(),
  offset: pageOffset(),
})

const searchJobsSchema = z.strictObject({
  q: z.string().trim().max(200).default(''),
  posted: z.enum(['any', '24h', '7d', '30d']).default('any'),
  state: z.string().trim().max(40).default(''),
  city: z.string().trim().max(80).default(''),
  workMode: z.enum(['any', 'onsite', 'remote', 'hybrid']).default('any'),
  visa: z.string().trim().max(40).default(''),
  experienceMin: z.number().int().min(0).max(60).optional(),
  experienceMax: z.number().int().min(0).max(60).optional(),
  rateMin: z.number().int().nonnegative().optional(),
  rateMax: z.number().int().nonnegative().optional(),
  status: z.enum(['open', 'closed', 'expired', 'all']).default('all'),
  limit: z.number().int().min(1).max(100).default(50),
  cursor: z.string().max(500).optional(),
})

const searchRequirementsByResumeSchema = z.strictObject({
  resumeText: z.string().trim().min(1).max(200_000),
  limit: z.number().int().min(1).max(50).default(10),
})

const suggestRateSchema = z.strictObject({
  skills: z.array(z.string().trim().min(1).max(80)).min(1).max(10),
  location: z.string().trim().max(120).optional(),
  experienceYears: z.number().int().min(0).max(60).optional(),
})

const rateFields = {
  benefits: z.number().nonnegative().optional(),
  businessCosts: z.number().nonnegative().optional(),
  unpaidDaysPerYear: z.number().nonnegative().max(260).optional(),
  hoursPerWeek: z.number().positive().max(80).optional(),
  weeksPerYear: z.number().int().min(1).max(53).optional(),
  marginPercent: z.number().nonnegative().max(500).optional(),
}

const calculateC2cRateSchema = z.strictObject({
  annualSalary: z.number().nonnegative(),
  ...rateFields,
})

const calculateW2SalarySchema = z.strictObject({
  hourlyRate: z.number().nonnegative(),
  ...rateFields,
})

const listSubmissionsSchema = z.strictObject({
  q: z.string().trim().max(500).default(''),
  status: z.union([submissionStatusSchema, z.literal('all')]).default('all'),
  limit: pageLimit(),
  offset: pageOffset(),
})

// Shared by list_requirements and its list_jobs alias: one schema/handler path.
const listRequirementsRun = (
  { scope }: RunContext,
  input: z.output<typeof listRequirementsSchema>,
) => listRequirementRecords(scope, { q: input.q, status: input.status })

export const readTools = [
  defineTool({
    name: 'list_requirements',
    description:
      'Use this to browse the caller team jobs by status (all/open/closed/expired) with optional keyword search. Returns one page (limit/offset, default 50) with totalCount and hasMore; use list_requirement_versions for one job history.',
    schema: listRequirementsSchema,
    roles: ['bsr', 'tr'],
    run: listRequirementsRun,
  }),
  defineTool({
    name: 'list_jobs',
    description:
      'Job alias of list_requirements. Use this to browse the caller team jobs by status (all/open/closed/expired) with optional keyword search. Returns one page (limit/offset, default 50) with totalCount and hasMore; use list_job_versions for one job history.',
    schema: listRequirementsSchema,
    roles: ['bsr', 'tr'],
    run: listRequirementsRun,
  }),
  defineTool({
    name: 'list_submissions',
    description:
      'Use this to browse the caller team submissions, optionally filtered by status, with optional keyword search. Returns one page (limit/offset, default 50) with totalCount and hasMore. For submissions from other companies use list_incoming_submissions.',
    schema: listSubmissionsSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => listSubmissionRecords(scope, { q: input.q, status: input.status }),
  }),
  defineTool({
    name: 'search_jobs',
    description:
      'Use this to search the caller team jobs with the full discovery filters (boolean query in q, posted window, state/city, work mode, visa text, experience and rate ranges, status) and cursor paging. Returns {items, nextCursor}. Use list_requirements for a simple status/keyword browse of the same team jobs, get_job to read one result, and search_public_requirements for published jobs across other teams.',
    schema: searchJobsSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => searchJobRecords(scope, { ...input, availability: 'all' }),
  }),
  defineTool({
    name: 'search_requirements_by_resume',
    description:
      'Paste a consultant resume as text; returns scored open requirements (your team plus other teams public ones) with reasons and gaps, best match first, plus the profile parsed from the resume. Use before submitting to pick which job fits this consultant. The resume is scored in memory only and never stored. For structured field filtering instead use search_jobs; for one saved consultant use find_requirements_for_consultant.',
    schema: searchRequirementsByResumeSchema,
    roles: ['bsr', 'tr'],
    run: async ({ scope }, input) => {
      const profile = consultantProfileFromResumeText(input.resumeText)
      const items = await rankOpenRequirementsForProfile(scope, profile, input.limit)
      return {
        profile: {
          title: profile.title,
          skills: profile.skills,
          location: profile.location,
          workAuthorization: profile.workAuthorization,
          experienceYears: profile.experienceYears,
          rateUsd: profile.rateUsd,
        },
        items,
      }
    },
  }),
  defineTool({
    name: 'calculate_c2c_rate',
    description:
      'Convert an annual W2 salary (USD) into a billable C2C hourly rate, spreading salary, employer benefits and business costs over billable hours with an optional margin. Pure calculation, reads nothing and writes nothing; returns billableHours, effectiveAnnualCost, salaryHourly and hourlyRate. Use calculate_w2_salary for the reverse conversion.',
    schema: calculateC2cRateSchema,
    roles: ['bsr', 'tr'],
    run: (_context, input) => w2SalaryToC2cHourly(input),
  }),
  defineTool({
    name: 'calculate_w2_salary',
    description:
      'Convert a billable C2C hourly rate (USD) into the equivalent annual W2 salary after benefits, business costs and an optional margin. Pure calculation, reads nothing and writes nothing; returns billableHours, effectiveAnnualCost, salaryHourly and hourlyRate. Use calculate_c2c_rate for the reverse conversion.',
    schema: calculateW2SalarySchema,
    roles: ['bsr', 'tr'],
    run: (_context, input) => c2cHourlyToW2Salary(input),
  }),
  defineTool({
    name: 'suggest_rate',
    description:
      'Suggest a rate from your own workspace evidence: aggregates this team consultant profile rates and confirmed USD/hour rate records matching the skills (optionally location and minimum experience), returning count/min/p25/median/max with sources labelled. Use when quoting a consultant rate; list_rates shows the raw confirmed records behind this and confirm_rate records a new one. Based on your workspace only — not a market guarantee, and empty (count 0, no numbers) when nothing matches.',
    schema: suggestRateSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => suggestRatesRecord(scope, input),
  }),
]

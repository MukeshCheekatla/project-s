import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { availabilityFilterSchema } from '@/contracts/availability'
import { consultantProfileFromResumeText } from '@/features/my-candidates'
import { requireTeamContext } from '@/features/teams/context'
import { recordMetricEvents } from '../observability/server'
import { parseBooleanQuery } from './boolean-query'
import { c2cHourlyToW2Salary, w2SalaryToC2cHourly } from './rates'
import {
  findDuplicateJobRecords,
  findSimilarJobRecords,
  getJobRecord,
  listCityRecords,
  rankOpenRequirementsForProfile,
  recommendConsultants,
  searchConsultantPage,
  searchConsultantRecords,
  searchJobRecords,
} from './service'

const booleanQuery = z
  .string()
  .trim()
  .max(200)
  .default('')
  .refine(
    (value) => {
      try {
        parseBooleanQuery(value)
        return true
      } catch {
        return false
      }
    },
    { message: 'Invalid boolean search query' },
  )

const searchFiltersSchema = z.object({
  q: booleanQuery,
  posted: z.enum(['any', '24h', '3d', '5d', '7d', '15d', '30d']).default('any'),
  experienceLevel: z.enum(['entry', 'mid', 'senior', 'lead', 'manager', 'executive']).optional(),
  workType: z.enum(['remote', 'hybrid', 'onsite', 'travel']).optional(),
  jobType: z.enum(['fulltime', 'w2', 'c2h-w2', 'c2c', 'c2h-c2c', 'contract1099', 'parttime', 'temporary', 'internship', 'commission', 'fraction']).optional(),
  education: z.enum(['highschool', 'associate', 'bachelor', 'master', 'doctorate']).optional(),
  compensation: z.enum(['h15', 'h30', 'h45', 'h60', 'h80', 'h100', 'y24000', 'y35000', 'y60000', 'y80000', 'y100000', 'y125000', 'y150000']).optional(),
  securityClearance: z.enum(['confidential', 'secret', 'top-secret', 'sensitive', 'public-trust', 'homeland-security', 'dept-of-energy', 'ts-sci', 'ts-sci-polygraph', 'intelligence', 'q-clearance', 'l-clearance', 'yankee-white', 'sap']).optional(),
  category: z.string().trim().max(80).optional(),
  state: z.string().trim().max(40).default(''),
  city: z.string().trim().max(80).default(''),
  workMode: z.enum(['any', 'onsite', 'remote', 'hybrid']).default('any'),
  visa: z.string().trim().max(40).default(''),
  experienceMin: z.number().int().min(0).max(60).optional(),
  experienceMax: z.number().int().min(0).max(60).optional(),
  rateMin: z.number().int().nonnegative().optional(),
  rateMax: z.number().int().nonnegative().optional(),
  status: z.enum(['open', 'closed', 'expired', 'all']).default('all'),
  availability: availabilityFilterSchema.default('all'),
  openToRelocate: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).default(50),
  cursor: z.string().max(500).optional(),
})

const limitSchema = z.object({ id: z.string().min(1), limit: z.number().int().min(1).max(50).default(20) })

const consultantPageSchema = searchFiltersSchema
  .omit({ cursor: true, limit: true })
  .extend({
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(10),
    sort: z
      .enum([
        'updatedAt.desc',
        'updatedAt.asc',
        'fullName.desc',
        'fullName.asc',
        'rateUsd.desc',
        'rateUsd.asc',
        'experienceYears.desc',
        'experienceYears.asc',
      ])
      .default('updatedAt.desc'),
  })

export const searchJobs = createServerFn({ method: 'GET' })
  .validator((input: unknown) => searchFiltersSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    const result = await searchJobRecords(scope, data)
    await recordMetricEvents([
      {
        kind: result.items.length === 0 ? 'search.zero_results' : 'search.performed',
        teamId: scope.teamId,
        userId: scope.userId,
        metadata: { surface: 'jobs', queryLength: data.q.length, results: result.items.length },
      },
    ]).catch((error) => {
      console.warn("[discovery] recordMetricEvents failed", error instanceof Error ? error.name : "UnknownError")
      return 0
    })
    return result
  })

export const searchConsultants = createServerFn({ method: 'GET' })
  .validator((input: unknown) => searchFiltersSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    const result = await searchConsultantRecords(scope, data)
    await recordMetricEvents([
      {
        kind: result.items.length === 0 ? 'search.zero_results' : 'search.performed',
        teamId: scope.teamId,
        userId: scope.userId,
        metadata: { surface: 'consultants', queryLength: data.q.length, results: result.items.length },
      },
    ]).catch((error) => {
      console.warn("[discovery] recordMetricEvents failed", error instanceof Error ? error.name : "UnknownError")
      return 0
    })
    return result
  })

export const searchConsultantsPage = createServerFn({ method: 'GET' })
  .validator((input: unknown) => consultantPageSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    const { page, pageSize, sort, ...filters } = data
    const [field, direction] = sort.split('.') as [
      'updatedAt' | 'fullName' | 'rateUsd' | 'experienceYears',
      'asc' | 'desc',
    ]
    const result = await searchConsultantPage(scope, filters, page, pageSize, {
      field,
      direction,
    })
    await recordMetricEvents([
      {
        kind: result.items.length === 0 ? 'search.zero_results' : 'search.performed',
        teamId: scope.teamId,
        userId: scope.userId,
        metadata: { surface: 'consultants', queryLength: data.q.length, results: result.items.length },
      },
    ]).catch((error) => {
      console.warn("[discovery] recordMetricEvents failed", error instanceof Error ? error.name : "UnknownError")
      return 0
    })
    return result
  })

export const getJob = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    return getJobRecord(scope, data.id)
  })

export const recommendCandidates = createServerFn({ method: 'GET' })
  .validator((input: unknown) => limitSchema.parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    return recommendConsultants(scope, data.id, data.limit)
  })

export const findSimilarJobs = createServerFn({ method: 'GET' })
  .validator((input: unknown) => limitSchema.parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    return findSimilarJobRecords(scope, data.id, data.limit)
  })

export const findDuplicateJobs = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const scope = await requireTeamContext()
    return findDuplicateJobRecords(scope)
  })

export const listCities = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const scope = await requireTeamContext()
    return listCityRecords(scope)
  })

const rateFields = {
  benefits: z.number().nonnegative().optional(),
  businessCosts: z.number().nonnegative().optional(),
  unpaidDaysPerYear: z.number().nonnegative().max(260).optional(),
  hoursPerWeek: z.number().positive().max(80).optional(),
  weeksPerYear: z.number().int().min(1).max(53).optional(),
  marginPercent: z.number().nonnegative().max(500).optional(),
}

export const calculateC2cRate = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z.object({ annualSalary: z.number().nonnegative(), ...rateFields }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireTeamContext()
    return w2SalaryToC2cHourly(data)
  })

export const calculateW2Salary = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z.object({ hourlyRate: z.number().nonnegative(), ...rateFields }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireTeamContext()
    return c2cHourlyToW2Salary(data)
  })

const resumeSearchSchema = z
  .object({
    resumeText: z.string().trim().min(1).max(200_000),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .strict()

/**
 * Search by resume: parse pasted resume text with the shared paste parser,
 * then rank open requirements (own team + other teams' public ones) with the
 * explained matcher. The resume text is scored in memory only — nothing is
 * stored. Team scope comes from the session, never the browser.
 */
export const searchRequirementsByResume = createServerFn({ method: 'POST' })
  .validator((input: unknown) => resumeSearchSchema.parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    const profile = consultantProfileFromResumeText(data.resumeText)
    const items = await rankOpenRequirementsForProfile(scope, profile, data.limit)
    await recordMetricEvents([
      {
        kind: items.length === 0 ? 'search.zero_results' : 'search.performed',
        teamId: scope.teamId,
        userId: scope.userId,
        metadata: { surface: 'resume-search', queryLength: data.resumeText.length, results: items.length },
      },
    ]).catch(() => 0)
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
  })

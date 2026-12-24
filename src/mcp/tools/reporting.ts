import { z } from 'zod'

import {
  getConsultantVendorMatrix,
  getDashboardSummary,
  getInterviewFunnel,
  getRecruiterScoreboard,
  getSubmissionTrend,
} from '@/features/reporting/server'

import { defineTool, id, isoDate } from './shared'

const emptySchema = z.strictObject({})

const trendSchema = z.strictObject({
  from: isoDate(),
  to: isoDate(),
  bucket: z.enum(['day', 'week', 'month']).default('week'),
})

const funnelSchema = z.strictObject({
  from: isoDate(),
  to: isoDate(),
})

// Same month key the web dashboard sends (features/reporting/functions.ts);
// the service records require an explicit month, so the tool defaults an
// omitted month to the current YYYY-MM.
const monthKey = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM')

const scoreboardSchema = z.strictObject({
  month: monthKey.optional(),
})

const vendorMatrixSchema = z.strictObject({
  month: monthKey.optional(),
  personId: id().optional(),
})

const currentMonth = () => new Date().toISOString().slice(0, 7)

export const reportingTools = [
  defineTool({
    name: 'dashboard_summary',
    description:
      'Today, week and month submission counts, open pipeline, placements and interviews, split by recruiter. For a bench/open-jobs/contacts census use daily_bench_briefing; for one month versus the previous month per member use get_scoreboard.',
    schema: emptySchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }) => getDashboardSummary(scope),
  }),
  defineTool({
    name: 'submission_trend',
    description: 'Submission, interview and placement counts bucketed by day, week or month.',
    schema: trendSchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }, input) =>
      getSubmissionTrend(scope, {
        from: new Date(input.from),
        to: new Date(input.to),
        bucket: input.bucket,
      }),
  }),
  defineTool({
    name: 'interview_funnel',
    description: 'Use this to see interview counts by status over a date window when reviewing pipeline health. For upcoming interviews use upcoming_interviews.',
    schema: funnelSchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }, input) =>
      getInterviewFunnel(scope, new Date(input.from), new Date(input.to)),
  }),
  defineTool({
    name: 'get_scoreboard',
    description:
      'Use this for one chosen month (YYYY-MM, default current month) versus the previous month: one row per team member (including members with no activity) with submissions, interviews and placements, plus team totals and previous-month totals. For today/week/month snapshot counts use dashboard_summary; for a bucketed time series use submission_trend; for a bench/open-jobs/contacts census use daily_bench_briefing instead.',
    schema: scoreboardSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) =>
      getRecruiterScoreboard(scope, { month: input.month ?? currentMonth() }),
  }),
  defineTool({
    name: 'get_vendor_matrix',
    description:
      'Use this to see, for one month (YYYY-MM, default current month), which consultant went to which vendor/client and how often, with the latest status per pair; optionally filter to one recruiter with personId. Returns rows plus truncated/rowLimit when the month exceeds the source-row cap. For the raw submission list use list_submissions; for per-person month totals use get_scoreboard.',
    schema: vendorMatrixSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) =>
      getConsultantVendorMatrix(scope, {
        month: input.month ?? currentMonth(),
        personId: input.personId,
      }),
  }),
]

import { z } from 'zod'

import {
  findBenchOpportunities,
  getDailyBenchBriefing,
  getHotlist,
  listVendorContactRecords,
  prepareHotlistEmail,
  upsertVendorContactRecord,
} from '@/features/bench-sales/server'

import { defineTool, id, roleSets } from './shared'

const name = (max: number) => z.string().trim().min(1).max(max)

export const benchSalesTools = [
  defineTool({
    name: 'upsert_vendor_contact',
    description: 'Register or update a vendor/client contact in the caller team. Recruits never create companies implicitly.',
    schema: z.strictObject({
      companyId: id().nullable().optional(),
      firstName: name(120),
      lastName: name(120).nullable().optional(),
      email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
      phone: name(60).nullable().optional(),
      jobTitle: name(160).nullable().optional(),
      contactType: name(80).nullable().optional(),
      notes: name(4_000).nullable().optional(),
    }),
    roles: roleSets.bsr,
    run: ({ scope }, input) => upsertVendorContactRecord(scope, input),
  }),
  defineTool({
    name: 'list_vendor_contacts',
    description: 'List the caller team vendor contacts, optionally filtered by text/company.',
    schema: z.strictObject({ q: z.string().trim().max(120).optional().default(''), companyId: id().optional() }),
    roles: [...roleSets.bsr, ...roleSets.tr],
    run: ({ scope }, input) => listVendorContactRecords(scope, input),
  }),
  defineTool({
    name: 'get_hotlist',
    description: 'List available, marketable consultants. Partner supply needs an active authorization.',
    schema: z.strictObject({ q: z.string().trim().max(120).optional().default(''), skill: z.string().trim().max(80).optional() }),
    roles: [...roleSets.bsr, ...roleSets.tr],
    run: ({ scope }, input) => getHotlist(scope, input),
  }),
  defineTool({
    name: 'prepare_hotlist_email',
    description: 'Build the daily hotlist email (one message listing all available consultants) and record a draft per vendor contact. Does NOT send mail — send it from your mail client.',
    schema: z.strictObject({
      q: z.string().trim().max(120).optional().default(''),
      skill: z.string().trim().max(80).optional(),
      contactIds: z.array(id()).max(500).optional(),
    }),
    roles: roleSets.bsr,
    run: ({ scope }, input) => prepareHotlistEmail(scope, input),
  }),
  defineTool({
    name: 'find_bench_opportunities',
    description: 'Rank open jobs for one consultant with an explainable score. A match is not a submission eligibility.',
    schema: z.strictObject({ consultantId: id() }),
    roles: [...roleSets.bsr, ...roleSets.tr],
    run: ({ scope }, input) => findBenchOpportunities(scope, input),
  }),
  defineTool({
    name: 'daily_bench_briefing',
    description:
      'Counts of the caller team bench, open jobs and contacts (a bench census). Use this for bench size and coverage; for submission pipeline counts split by recruiter use dashboard_summary, and for one month versus the previous month per member use get_scoreboard.',
    schema: z.strictObject({ date: z.string().datetime().optional() }),
    roles: [...roleSets.bsr, ...roleSets.tr, ...roleSets.operator],
    run: ({ scope }, input) => getDailyBenchBriefing(scope, input),
  }),
]

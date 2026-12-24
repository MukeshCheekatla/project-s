import { z } from 'zod'

import {
  createInterviewRecord,
  listInterviewRecords,
  listUpcomingInterviews,
  updateInterviewRecord,
  type InterviewInput,
} from '@/features/interviews/server'

import { defineTool, id, isoDate, pageLimit, pageOffset } from './shared'

const roundSchema = z.enum(['screening', 'l1', 'l2', 'l3', 'f2f', 'hr', 'other'])
const statusSchema = z.enum([
  'scheduled',
  'completed',
  'cleared',
  'rejected',
  'cancelled',
  'no_show',
  'pending_feedback',
])

const createInterviewSchema = z.strictObject({
  candidateId: id().optional(),
  submissionId: id().optional(),
  candidateName: z.string().trim().max(200).optional(),
  salesPersonId: id().optional(),
  scheduledAt: isoDate(),
  round: roundSchema.optional(),
  status: statusSchema.optional(),
  durationMinutes: z.number().int().min(5).max(600).nullish(),
  technology: z.string().trim().max(200).optional(),
  vendorCompany: z.string().trim().max(200).optional(),
  implementationPartner: z.string().trim().max(200).optional(),
  clientName: z.string().trim().max(200).optional(),
  companyName: z.string().trim().max(200).optional(),
  rateUsd: z.number().min(0).nullish(),
  rateNote: z.string().trim().max(500).optional(),
  arrangedBy: z.string().trim().max(200).optional(),
  callWith: z.string().trim().max(200).optional(),
  feedback: z.string().trim().max(4_000).optional(),
})

const updateInterviewSchema = createInterviewSchema
  .partial()
  .extend({ interviewId: id() })
  .strict()

const listInterviewsSchema = z.strictObject({
  q: z.string().trim().max(500).default(''),
  status: z.union([statusSchema, z.literal('all')]).default('all'),
  round: z.union([roundSchema, z.literal('all')]).default('all'),
  salesPersonId: id().optional(),
  from: isoDate().optional(),
  to: isoDate().optional(),
  limit: pageLimit(),
  offset: pageOffset(),
})

const upcomingSchema = z.strictObject({
  days: z.number().int().min(1).max(90).default(14),
})

const cancelInterviewSchema = z.strictObject({
  interviewId: id(),
  reason: z.string().trim().max(1_000).optional(),
})

export const interviewTools = [
  defineTool({
    name: 'schedule_interview',
    description:
      'Schedule an interview for a consultant, optionally linked to a submission. Linking sets the submission to interview.',
    schema: createInterviewSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => {
      const { scheduledAt, ...rest } = input
      return createInterviewRecord(scope, {
        ...rest,
        scheduledAt: new Date(scheduledAt),
      } satisfies InterviewInput)
    },
  }),
  defineTool({
    name: 'list_interviews',
    description: 'List interviews with optional status, round, owner and date filters.',
    schema: listInterviewsSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) =>
      listInterviewRecords(scope, {
        q: input.q,
        status: input.status,
        round: input.round,
        salesPersonId: input.salesPersonId,
        from: input.from ? new Date(input.from) : undefined,
        to: input.to ? new Date(input.to) : undefined,
      }),
  }),
  defineTool({
    name: 'upcoming_interviews',
    description: 'List interviews scheduled in the next N days, soonest first.',
    schema: upcomingSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => listUpcomingInterviews(scope, input.days),
  }),
  defineTool({
    name: 'update_interview',
    description: 'Use this to change an interview schedule, outcome, feedback or owner. To cancel outright use cancel_interview so the cancellation reason is recorded.',
    schema: updateInterviewSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => {
      const { interviewId, scheduledAt, ...rest } = input
      return updateInterviewRecord(scope, interviewId, {
        ...rest,
        ...(scheduledAt ? { scheduledAt: new Date(scheduledAt) } : {}),
      })
    },
  }),
  defineTool({
    name: 'cancel_interview',
    description: 'Use this to cancel a scheduled interview with an optional reason. The record and history are kept; use update_interview to reschedule instead of cancelling.',
    schema: cancelInterviewSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) =>
      updateInterviewRecord(scope, input.interviewId, {
        status: 'cancelled',
        feedback: input.reason,
      }),
  }),
]

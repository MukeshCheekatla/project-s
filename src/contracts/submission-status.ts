import { z } from 'zod'

/**
 * The one declaration of submission status. The workflow rules (which
 * transitions are legal) stay in features/submissions/domain.ts.
 */
export const SUBMISSION_STATUS_VALUES = [
  'submitted',
  'reviewing',
  'interview',
  'placed',
  'rejected',
  'withdrawn',
] as const

export type SubmissionStatus = (typeof SUBMISSION_STATUS_VALUES)[number]

export const submissionStatusSchema = z.enum(SUBMISSION_STATUS_VALUES)

/** List filters add 'all' on top of the persisted values. */
export const submissionStatusFilterSchema = z.enum(['all', ...SUBMISSION_STATUS_VALUES])

import { z } from 'zod'

import {
  checkSubmissionEligibilityRecord,
  matchConsultantsForRequirementRecord,
  prepareSubmissionPackageRecord,
} from '@/features/recruiting/server'

import { defineTool, id, roleSets, type RunContext } from './shared'

const matchConsultantsSchema = z.strictObject({
  requirementId: id(),
  limit: z.number().int().min(1).max(50).optional().default(20),
  includeUnavailable: z.boolean().optional().default(false),
  minScore: z.number().int().min(0).max(100).optional().default(1),
})

// Shared by match_consultants_for_requirement and its match_consultants_for_job alias.
const matchConsultantsRun = (
  { scope }: RunContext,
  input: z.output<typeof matchConsultantsSchema>,
) => matchConsultantsForRequirementRecord(scope, input)

export const recruitingTools = [
  defineTool({
    name: 'match_consultants_for_requirement',
    description: 'Rank team consultants for a job and attach a separate submission eligibility decision.',
    schema: matchConsultantsSchema,
    roles: [...roleSets.bsr, ...roleSets.tr],
    run: matchConsultantsRun,
  }),
  defineTool({
    name: 'match_consultants_for_job',
    description:
      'Job alias of match_consultants_for_requirement. Rank team consultants for a job and attach a separate submission eligibility decision.',
    schema: matchConsultantsSchema,
    roles: [...roleSets.bsr, ...roleSets.tr],
    run: matchConsultantsRun,
  }),
  defineTool({
    name: 'check_submission_eligibility',
    description: 'Check authorization, rate, availability and duplicates for one C2C pair without creating a submission.',
    schema: z.strictObject({
      candidateId: id(),
      requirementId: id(),
      rateUsd: z.number().int().positive().max(100_000).nullable().optional(),
    }),
    roles: roleSets.bsr,
    run: ({ scope }, input) => checkSubmissionEligibilityRecord(scope, input),
  }),
  defineTool({
    name: 'prepare_submission_package',
    description: 'Prepare the exact proposed submission and versioned score payload when available. Writes nothing.',
    schema: z.strictObject({
      candidateId: id(),
      requirementId: id(),
      rateUsd: z.number().int().positive().max(100_000).nullable().optional(),
    }),
    roles: roleSets.bsr,
    run: ({ scope }, input) => prepareSubmissionPackageRecord(scope, input),
  }),
]
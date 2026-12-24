import { z } from 'zod'

import { listCandidateRecords } from '@/features/candidates/server'
import { getJobRecord } from '@/features/discovery/server'
import { dispatchAlertsForCreatedRequirement } from '@/features/alerts/server'
import { checkSubmissionHold } from '@/features/provenance/server'
import { queryRegistry } from '@/features/registry/server'
import {
  closeRequirementRecord,
  createRequirementRecord,
  getRequirementRecord,
  listRequirementVersionRecords,
} from '@/features/requirements/server'
import { buildScorePayloadFor } from '@/features/scoring/server'
import { listDuplicateWarnings, updateSubmissionStatusRecord } from '@/features/submissions/server'

import {
  availabilitySchema,
  defineTool,
  id,
  isoDate,
  pageLimit,
  pageOffset,
  roleSets,
  submissionStatusSchema,
  type RunContext,
} from './shared'

const createRequirementSchema = z.strictObject({
  title: z.string().trim().min(1),
  clientId: id(),
  source: z.string().trim().min(1),
  skills: z.array(z.string().trim().min(1)).optional(),
  location: z.string().trim().max(200).optional(),
  workAuthorization: z.string().trim().max(200).optional(),
  rateUsd: z.number().min(0).optional(),
  expiresAt: isoDate().optional(),
  notes: z.string().trim().max(4_000).optional(),
  employmentType: z.enum(['c2c', 'w2', 'c2h', 'fulltime']).optional(),
  workMode: z.enum(['onsite', 'remote', 'hybrid']).optional(),
  description: z.string().trim().max(20_000).optional(),
  experienceMin: z.number().min(0).max(60).optional(),
  experienceMax: z.number().min(0).max(60).optional(),
  recruiterEmail: z.string().trim().max(320).optional(),
  isPublic: z.boolean().optional(),
  publishedAt: isoDate().optional(),
  slug: z.string().trim().max(200).optional(),
  status: z.enum(['open', 'closed', 'expired']).optional(),
  keyRequirements: z.array(z.string().trim().min(1)).optional(),
  city: z.string().trim().max(200).optional(),
  state: z.string().trim().max(200).optional(),
  ts: z.string().trim().max(200).optional(),
  workPref: z.string().trim().max(200).optional(),
  contract: z.string().trim().max(200).optional(),
})

const searchConsultantsSchema = z.strictObject({
  q: z.string().trim().max(500).default(''),
  availability: z.union([availabilitySchema, z.literal('all')]).default('all'),
  assignedTo: id().optional(),
  limit: pageLimit(),
  offset: pageOffset(),
})

const requestResumeSchema = z.strictObject({
  candidateId: id(),
  requirementId: id(),
})

const shortlistSchema = z.strictObject({
  submissionId: id(),
  note: z.string().trim().max(2_000).optional(),
})

const updateSubmissionStatusSchema = z.strictObject({
  submissionId: id(),
  status: submissionStatusSchema,
  note: z.string().trim().max(4_000).optional(),
  feedback: z.string().trim().max(4_000).optional(),
})

const queryConflictsSchema = z.strictObject({
  candidateId: id().optional(),
  identityKey: id().optional(),
  clientName: z.string().trim().min(1).optional(),
  requirementKey: z.string().trim().max(200).optional(),
})

const requirementIdSchema = z.strictObject({ requirementId: id() })

const closeRequirementSchema = z.strictObject({
  requirementId: id(),
  status: z.enum(['closed', 'expired']).default('closed'),
})

// Shared by create_requirement and its create_job alias: one schema/handler path.
const createRequirementRun = async (
  { scope }: RunContext,
  input: z.output<typeof createRequirementSchema>,
) => {
  const created = await createRequirementRecord(scope, {
    title: input.title,
    clientId: input.clientId,
    source: input.source,
    skills: input.skills,
    location: input.location,
    workAuthorization: input.workAuthorization,
    rateUsd: input.rateUsd,
    expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined,
    notes: input.notes,
    employmentType: input.employmentType,
    workMode: input.workMode,
    description: input.description,
    experienceMin: input.experienceMin,
    experienceMax: input.experienceMax,
    recruiterEmail: input.recruiterEmail,
    isPublic: input.isPublic,
    publishedAt: input.publishedAt ? new Date(input.publishedAt) : undefined,
    slug: input.slug,
    status: input.status,
    keyRequirements: input.keyRequirements,
    city: input.city,
    state: input.state,
    ts: input.ts,
    workPref: input.workPref,
    contract: input.contract,
  })
  await dispatchAlertsForCreatedRequirement(scope, created.id)
  return created
}

// Shared by get_requirement and its get_job alias.
const getRequirementRun = (
  { scope }: RunContext,
  input: z.output<typeof requirementIdSchema>,
) => getRequirementRecord(scope, input.requirementId)

const getJobSchema = z
  .strictObject({
    id: id().optional(),
    requirementId: id().optional(),
  })
  .refine((value) => Boolean(value.id || value.requirementId), {
    message: 'Pass id or requirementId',
  })

// `id` reads the discovery projection (same shape as search_jobs items, null
// when absent); `requirementId` keeps the get_requirement alias behaviour
// (full job record, throws when absent from this team).
const getJobRun = ({ scope }: RunContext, input: z.output<typeof getJobSchema>) => {
  if (input.id) return getJobRecord(scope, input.id)
  return getRequirementRecord(scope, input.requirementId ?? '')
}

// Shared by close_requirement and its close_job alias.
const closeRequirementRun = (
  { scope }: RunContext,
  input: z.output<typeof closeRequirementSchema>,
) => closeRequirementRecord(scope, input.requirementId, input.status)

// Shared by list_requirement_versions and its list_job_versions alias.
const listRequirementVersionsRun = (
  { scope }: RunContext,
  input: z.output<typeof requirementIdSchema>,
) => listRequirementVersionRecords(scope, input.requirementId)

export const trTools = [
  defineTool({
    name: 'create_requirement',
    description:
      'Create a versioned job/JD record for the caller team from structured fields (requires an existing clientId). Use this when the fields are already known; for pasted raw JD text that needs extraction (and creates the client) use post_requirement/post_job instead.',
    schema: createRequirementSchema,
    roles: roleSets.tr,
    run: createRequirementRun,
  }),
  defineTool({
    name: 'create_job',
    description:
      'Job alias of create_requirement. Create a versioned job/JD record for the caller team from structured fields (requires an existing clientId); for pasted raw JD text use post_job instead.',
    schema: createRequirementSchema,
    roles: roleSets.tr,
    run: createRequirementRun,
  }),
  defineTool({
    name: 'search_consultants',
    description:
      'Use this (recruiter desk) to find consultants in the caller team by keyword, availability or assignee when shortlisting for a job. Returns one page (limit/offset, default 50) with totalCount and hasMore. Use this one on a recruiting (tr) token. The bench-sales twin list_consultants is the identical query on a bsr token — pick by your token desk, never both for one request.',
    schema: searchConsultantsSchema,
    roles: roleSets.tr,
    run: ({ scope }, input) =>
      listCandidateRecords(scope, null, {
        q: input.q,
        availability: input.availability,
        assignedTo: input.assignedTo,
      }),
  }),
  defineTool({
    name: 'request_resume',
    description: 'Build a score-ready payload from the latest resume and job versions.',
    schema: requestResumeSchema,
    roles: roleSets.tr,
    run: ({ scope }, input) =>
      buildScorePayloadFor(scope, {
        candidateId: input.candidateId,
        requirementId: input.requirementId,
      }),
  }),
  defineTool({
    name: 'shortlist',
    description: 'Use this to move one submission to reviewing as an explicit shortlist decision, optionally with a note. It changes submission state - confirm with the user first; use update_submission_status for other transitions.',
    schema: shortlistSchema,
    roles: roleSets.tr,
    run: ({ scope }, input) =>
      updateSubmissionStatusRecord(scope, input.submissionId, 'reviewing', { note: input.note }),
  }),
  defineTool({
    name: 'update_submission_status',
    description: 'Use this to transition one of your submissions to a new status (placed, rejected, withdrawn). For the shortlist decision specifically use shortlist; submissions from other firms use update_incoming_submission_status.',
    schema: updateSubmissionStatusSchema,
    roles: roleSets.tr,
    run: ({ scope }, input) =>
      updateSubmissionStatusRecord(scope, input.submissionId, input.status, {
        note: input.note,
        feedback: input.feedback,
      }),
  }),
  defineTool({
    name: 'get_requirement',
    description: 'Use this to read one job by id scoped to the caller team. For history after edits use list_requirement_versions; to browse use list_requirements.',
    schema: requirementIdSchema,
    roles: roleSets.tr,
    run: getRequirementRun,
  }),
  defineTool({
    name: 'get_job',
    description:
      'Use this to read one job by id scoped to the caller team. Pass id for the discovery projection (same shape as search_jobs items); requirementId is the get_requirement alias input and returns the full job record. For history after edits use list_requirement_versions/list_job_versions; to browse use list_requirements or search_jobs.',
    schema: getJobSchema,
    roles: ['bsr', 'tr'],
    run: getJobRun,
  }),
  defineTool({
    name: 'close_requirement',
    description: 'Use this to close or expire one job when it is filled or cancelled. Version history is kept and the closure is recorded.',
    schema: closeRequirementSchema,
    roles: roleSets.tr,
    run: closeRequirementRun,
  }),
  defineTool({
    name: 'close_job',
    description: 'Job alias of close_requirement. Use this to close or expire one job when it is filled or cancelled. Version history is kept and the closure is recorded.',
    schema: closeRequirementSchema,
    roles: roleSets.tr,
    run: closeRequirementRun,
  }),
  defineTool({
    name: 'list_requirement_versions',
    description: 'Use this to list immutable versions of one job, newest first, after update_requirement revisions. For the current record use get_requirement.',
    schema: requirementIdSchema,
    roles: roleSets.tr,
    run: listRequirementVersionsRun,
  }),
  defineTool({
    name: 'list_job_versions',
    description: 'Job alias of list_requirement_versions. Use this to list immutable versions of one job, newest first, after update_job revisions. For the current record use get_job.',
    schema: requirementIdSchema,
    roles: roleSets.tr,
    run: listRequirementVersionsRun,
  }),
  defineTool({
    name: 'query_conflicts',
    description: 'Report in-firm duplicate warnings and opt-in registry holds, labelled by source.',
    schema: queryConflictsSchema,
    roles: ['tr', 'registry_peer'],
    run: async ({ scope }, input) => {
      const warnings = await listDuplicateWarnings(scope)
      const hold =
        input.identityKey && input.clientName
          ? await checkSubmissionHold(scope, {
              identityKey: input.identityKey,
              clientName: input.clientName,
              requirementKey: input.requirementKey,
            })
          : null

      const at = new Date()
      const registry =
        input.clientName && (input.identityKey || input.candidateId)
          ? await queryRegistry(scope, {
              candidateId: input.candidateId,
              identityKey: input.identityKey,
              clientName: input.clientName,
              queryStart: new Date(at.getTime() - 90 * 86_400_000),
              queryEnd: at,
            })
          : []

      return {
        sources: ['in-firm', 'opt-in registry only'],
        warnings,
        hold,
        registry,
        claim:
          registry.length > 0
            ? 'Opt-in registry match; not a claim of global duplicate protection'
            : null,
      }
    },
  }),
]

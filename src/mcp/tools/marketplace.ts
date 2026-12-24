import { z } from 'zod'

import { createVersionedConsultantRecord } from '@/features/candidates/server'
import { dispatchAlertsForCreatedRequirement } from '@/features/alerts/server'
import { parseConsultantDraft, parseRequirementDraft } from '@/features/ingest'
import {
  findRequirementsForConsultant,
  getSubmissionResume,
  listIncomingSubmissions,
  submitToOpenRequirement,
  updateIncomingSubmissionStatus,
} from '@/features/marketplace/server'
import { sha256Hex } from '@/features/provenance'
import {
  createClientRecord,
  createRequirementRecord,
  updateRequirementRecord,
  type RequirementPatch,
} from '@/features/requirements/server'

import { defineTool, id, isoDate, roleSets, submissionStatusSchema, type RunContext } from './shared'

const postRequirementSchema = z.strictObject({
  rawText: z.string().trim().min(20).max(20_000),
  clientName: z.string().trim().min(1).max(200),
  source: z.string().trim().min(1).max(200).default('mcp'),
  title: z.string().trim().max(200).optional(),
})

const updateRequirementSchema = z
  .strictObject({
    requirementId: id(),
    rawText: z.string().trim().min(20).max(20_000).optional(),
    clientName: z.string().trim().min(1).max(200).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    source: z.string().trim().min(1).max(200).optional(),
    skills: z.array(z.string().trim().min(1)).optional(),
    location: z.string().trim().max(200).optional(),
    workAuthorization: z.string().trim().max(200).optional(),
    rateUsd: z.number().min(0).optional(),
    description: z.string().trim().max(20_000).optional(),
    experienceMin: z.number().int().min(0).max(60).optional(),
    experienceMax: z.number().int().min(0).max(60).optional(),
    workMode: z.enum(['onsite', 'remote', 'hybrid']).optional(),
    employmentType: z.enum(['c2c', 'w2', 'c2h', 'fulltime']).optional(),
    keyRequirements: z.array(z.string().trim().min(1)).optional(),
    isPublic: z.boolean().optional(),
    publishedAt: isoDate().optional(),
    status: z.enum(['open', 'closed', 'expired']).optional(),
  })
  .refine(
    (input) =>
      Boolean(input.rawText) ||
      Object.entries(input).some(([key, value]) => key !== 'requirementId' && value !== undefined),
    { message: 'Provide rawText or at least one field to update' },
  )

const postConsultantSchema = z.strictObject({
  rawText: z.string().trim().min(20).max(200_000),
  source: z.string().trim().min(1).max(200).default('mcp'),
  fullName: z.string().trim().max(200).optional(),
  title: z.string().trim().max(200).optional(),
  benchId: z.string().trim().max(120).optional(),
})

const findRequirementsSchema = z.strictObject({
  candidateId: id().optional(),
  q: z.string().trim().max(500).optional(),
  limit: z.number().int().min(1).max(50).default(20),
})

const submitOpenSchema = z.strictObject({
  candidateId: id(),
  requirementId: id(),
  rateUsd: z.number().min(0).nullish(),
  note: z.string().trim().max(4_000).optional(),
  holdOverrideReason: z.string().trim().min(1).max(2_000).optional(),
})

const incomingSchema = z.strictObject({
  status: z.union([submissionStatusSchema, z.literal('all')]).default('all'),
  limit: z.number().int().min(1).max(200).default(100),
})

const submissionIdSchema = z.strictObject({ submissionId: id() })

const updateIncomingSchema = z.strictObject({
  submissionId: id(),
  status: submissionStatusSchema,
  note: z.string().trim().max(4_000).optional(),
  feedback: z.string().trim().max(4_000).optional(),
})

// Shared by post_requirement and its post_job alias: one schema/handler path.
const postRequirementRun = async (
  { scope }: RunContext,
  input: z.output<typeof postRequirementSchema>,
) => {
  const parsed = parseRequirementDraft(input.rawText, input.title)
  const clientRow = await createClientRecord(scope, { name: input.clientName, kind: 'client' })
  const requirementRow = await createRequirementRecord(scope, {
    title: parsed.title,
    clientId: clientRow.id,
    source: input.source,
    skills: parsed.skills,
    location: parsed.location ?? undefined,
    workAuthorization: parsed.workAuthorization ?? undefined,
    rateUsd: parsed.rateUsd ?? undefined,
    description: parsed.description,
    experienceMin: parsed.experienceMin ?? undefined,
    experienceMax: parsed.experienceMax ?? undefined,
    workMode: parsed.workMode ?? undefined,
    employmentType: parsed.employmentType ?? 'c2c',
    keyRequirements: parsed.keyRequirements,
    isPublic: true,
    publishedAt: new Date(),
    status: 'open',
  })
  await dispatchAlertsForCreatedRequirement(scope, requirementRow.id)
  return { requirement: requirementRow, parsed }
}

// Shared by update_requirement and its update_job alias.
const updateRequirementRun = async (
  { scope }: RunContext,
  input: z.output<typeof updateRequirementSchema>,
) => {
  const parsed = input.rawText
    ? parseRequirementDraft(input.rawText, input.title)
    : null
  const patch: RequirementPatch = {}

  if (parsed) {
    Object.assign(patch, {
      title: parsed.title,
      skills: parsed.skills,
      location: parsed.location ?? undefined,
      workAuthorization: parsed.workAuthorization ?? undefined,
      rateUsd: parsed.rateUsd ?? undefined,
      description: parsed.description,
      experienceMin: parsed.experienceMin ?? undefined,
      experienceMax: parsed.experienceMax ?? undefined,
      workMode: parsed.workMode ?? undefined,
      employmentType: parsed.employmentType ?? undefined,
      keyRequirements: parsed.keyRequirements,
    })
  }

  Object.assign(
    patch,
    ...Object.entries({
      title: input.title,
      source: input.source,
      skills: input.skills,
      location: input.location,
      workAuthorization: input.workAuthorization,
      rateUsd: input.rateUsd,
      description: input.description,
      experienceMin: input.experienceMin,
      experienceMax: input.experienceMax,
      workMode: input.workMode,
      employmentType: input.employmentType,
      keyRequirements: input.keyRequirements,
      isPublic: input.isPublic,
      publishedAt: input.publishedAt ? new Date(input.publishedAt) : undefined,
      status: input.status,
    })
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => ({ [key]: value })),
  )

  if (input.clientName) {
    const clientRow = await createClientRecord(scope, {
      name: input.clientName,
      kind: 'client',
    })
    patch.clientId = clientRow.id
  }

  return updateRequirementRecord(scope, input.requirementId, patch)
}

// Shared by find_requirements_for_consultant and find_jobs_for_consultant.
const findRequirementsRun = (
  { scope }: RunContext,
  input: z.output<typeof findRequirementsSchema>,
) =>
  findRequirementsForConsultant(scope, {
    candidateId: input.candidateId,
    q: input.q,
    limit: input.limit,
  })

// Shared by submit_to_open_requirement and submit_to_open_job.
const submitOpenRun = (
  { scope }: RunContext,
  input: z.output<typeof submitOpenSchema>,
) => submitToOpenRequirement(scope, input)

export const marketplaceTools = [
  defineTool({
    name: 'post_requirement',
    description:
      'Paste a raw JD; the server extracts title, skills, location, visa, rate, work mode and experience into the job schema, creates the client if needed, and publishes it to the C2C marketplace. Use this for raw pasted JD text; when structured fields (and an existing clientId) are already known use create_requirement/create_job instead.',
    schema: postRequirementSchema,
    roles: roleSets.tr,
    run: postRequirementRun,
  }),
  defineTool({
    name: 'post_job',
    description:
      'Job alias of post_requirement. Paste a raw JD; the server extracts title, skills, location, visa, rate, work mode and experience into the job schema, creates the client if needed, and publishes the job to the C2C marketplace. Use this for raw pasted JD text; when structured fields are already known use create_job instead.',
    schema: postRequirementSchema,
    roles: roleSets.tr,
    run: postRequirementRun,
  }),
  defineTool({
    name: 'update_requirement',
    description:
      'Edit a job by pasting the revised JD or passing fields. Every edit writes a new immutable version and advances the current version.',
    schema: updateRequirementSchema,
    roles: roleSets.tr,
    run: updateRequirementRun,
  }),
  defineTool({
    name: 'update_job',
    description:
      'Job alias of update_requirement. Edit a job by pasting the revised JD or passing fields. Every edit writes a new immutable version and advances the current version.',
    schema: updateRequirementSchema,
    roles: roleSets.tr,
    run: updateRequirementRun,
  }),
  defineTool({
    name: 'post_consultant',
    description:
      'Paste a raw resume; the server extracts name, title, skills, location, visa, experience, rate and availability into the consultant schema and stores the full resume as a version.',
    schema: postConsultantSchema,
    roles: roleSets.bsr,
    run: async ({ scope }, input) => {
      const parsed = parseConsultantDraft(input.rawText, {
        fullName: input.fullName,
        title: input.title,
      })
      const benchId =
        input.benchId ?? 'resume_' + (await sha256Hex(input.rawText)).slice(0, 16)
      const record = await createVersionedConsultantRecord(scope, {
        benchId,
        fullName: parsed.fullName,
        title: parsed.title,
        source: input.source,
        skills: parsed.skills,
        location: parsed.location ?? undefined,
        workAuthorization: parsed.workAuthorization ?? undefined,
        experience: parsed.experienceYears,
        availability: parsed.availability,
        rate: parsed.rateUsd,
        resumeText: parsed.resumeText,
      })
      return { consultant: record, parsed }
    },
  }),
  defineTool({
    name: 'find_requirements_for_consultant',
    description:
      'Find open jobs from other companies for one of your consultants, ranked by an explainable 0-100 match score with reasons and gaps.',
    schema: findRequirementsSchema,
    roles: roleSets.bsr,
    run: findRequirementsRun,
  }),
  defineTool({
    name: 'find_jobs_for_consultant',
    description:
      'Job alias of find_requirements_for_consultant. Find open jobs from other companies for one of your consultants, ranked by an explainable 0-100 match score with reasons and gaps.',
    schema: findRequirementsSchema,
    roles: roleSets.bsr,
    run: findRequirementsRun,
  }),
  defineTool({
    name: 'submit_to_open_requirement',
    description:
      'Submit your consultant to another company’s open public job. Checks authorization, rate and the 90-day hold before writing.',
    schema: submitOpenSchema,
    roles: roleSets.bsr,
    run: submitOpenRun,
  }),
  defineTool({
    name: 'submit_to_open_job',
    description:
      'Job alias of submit_to_open_requirement. Submit your consultant to another company’s open public job. Checks authorization, rate and the 90-day hold before writing.',
    schema: submitOpenSchema,
    roles: roleSets.bsr,
    run: submitOpenRun,
  }),
  defineTool({
    name: 'list_incoming_submissions',
    description: 'List submissions other companies sent to this company’s jobs.',
    schema: incomingSchema,
    roles: ['tr', 'operator'],
    run: ({ scope }, input) =>
      listIncomingSubmissions(scope, { status: input.status, limit: input.limit }),
  }),
  defineTool({
    name: 'get_submission_resume',
    description:
      'Read the resume that came with a submission to your job. Only the job owner can read it, and a withdrawn submission is refused.',
    schema: submissionIdSchema,
    roles: ['tr', 'operator'],
    run: ({ scope }, input) => getSubmissionResume(scope, input.submissionId),
  }),
  defineTool({
    name: 'update_incoming_submission_status',
    description: 'Move an incoming submission through reviewing, interview, placed or rejected.',
    schema: updateIncomingSchema,
    roles: roleSets.tr,
    run: ({ scope }, input) => updateIncomingSubmissionStatus(scope, input),
  }),
]

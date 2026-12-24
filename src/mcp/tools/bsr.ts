import { z } from 'zod'

import {
  confirmRateRecord,
  listAuthorizationRecords,
  listExpiringAuthorizationRecords,
  listRateRecords,
  recordAuthorizationRecord,
  recordIdentityClaim,
  revokeAuthorizationRecord,
} from '@/features/authorization/server'
import {
  assignCandidateRecord,
  confirmCandidateFactRecord,
  findCandidateDuplicates,
  getVersionedConsultantRecord,
  listCandidateRecords,
  listConsultantVersionRecords,
  updateCandidateRecord,
  upsertVersionedConsultantRecord,
} from '@/features/candidates/server'
import { createBenchRecord, listBenchRecords } from '@/features/bench/server'
import { normalizeLinkedinUrl, sha256Hex } from '@/features/provenance'
import { exportProvenanceBundle, setCandidateIdentityRecord } from '@/features/provenance/server'
import { logResponse, listResponses } from '@/features/responses/server'
import { submitToRequirementRecord } from '@/features/submissions/server'

import {
  availabilitySchema,
  channelSchema,
  consentScopeSchema,
  defineTool,
  directionSchema,
  id,
  isoDate,
  pageLimit,
  pageOffset,
  roleSets,
} from './shared'

const linkedinUrlSchema = z
  .string()
  .trim()
  .max(500)
  .optional()
  .refine((value) => value === undefined || value === '' || normalizeLinkedinUrl(value) !== '', {
    message: 'Invalid LinkedIn URL: expected https://www.linkedin.com/in/<slug>',
  })

const upsertConsultantSchema = z.strictObject({
  benchId: id(),
  fullName: z.string().trim().min(1),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  title: z.string().trim().min(1),
  source: z.string().trim().min(1),
  skills: z.array(z.string().trim().min(1)).optional(),
  location: z.string().trim().max(200).optional(),
  workAuthorization: z.string().trim().max(200).optional(),
  experience: z.number().min(0).max(60).nullish(),
  availability: availabilitySchema.optional(),
  rate: z.number().min(0).nullish(),
  resumeText: z.string().min(1).max(200_000),
  linkedinUrl: linkedinUrlSchema,
  email: z.string().trim().max(254).optional(),
  phone: z.string().trim().max(40).optional(),
})

const attachResumeSchema = z.strictObject({
  candidateId: id(),
  resumeText: z.string().min(1).max(200_000),
})

const authorizationSchema = z.strictObject({
  candidateId: id().optional(),
  identityKey: id().optional(),
  clientName: z.string().trim().min(1),
  requirementKey: z.string().trim().max(200).optional(),
  rateUsd: z.number().min(0).nullish(),
  // Consent scope, not the MCP caller role.
  scope: consentScopeSchema,
  validFrom: isoDate(),
  validUntil: isoDate().nullable().optional(),
  rtrAt: isoDate().nullable().optional(),
  rtrNote: z.string().trim().max(2_000).optional(),
  sourceLabel: z.string().trim().max(200).optional(),
})

const createSubmissionSchema = z.strictObject({
  candidateId: id(),
  requirementId: id(),
  consentEventId: id().nullish(),
  rateUsd: z.number().min(0).nullish(),
  note: z.string().trim().max(4_000).optional(),
  holdOverrideReason: z.string().trim().min(1).max(2_000).optional(),
})

const checkDuplicateSchema = z.strictObject({
  benchId: id(),
  fullName: z.string().trim().min(1),
  linkedinUrl: linkedinUrlSchema,
})

const logResponseSchema = z.strictObject({
  submissionId: id().optional(),
  candidateId: id().optional(),
  requirementId: id().optional(),
  campaignId: id().optional(),
  recipientId: id().optional(),
  outcome: z.enum(['positive', 'negative', 'neutral', 'callback', 'info']).optional(),
  channel: channelSchema,
  direction: directionSchema,
  occurredAt: isoDate().optional(),
  rawRef: z.string().trim().max(500).optional(),
  note: z.string().trim().max(4_000).optional(),
})

const exportProvenanceSchema = z.strictObject({
  sourceLabel: z.string().trim().min(1),
  identityKey: id().optional(),
})

const confirmRateSchema = z.strictObject({
  submissionId: id().optional(),
  candidateId: id().optional(),
  rateType: z.enum([
    'expected',
    'agreed',
    'pay',
    'vendor_bill',
    'client_bill',
    'margin',
    'partner_split',
  ]),
  amount: z.number().int().min(0).max(100_000),
  currency: z.string().trim().length(3).optional(),
  rateUnit: z.enum(['hour', 'day', 'month', 'year']).optional(),
  source: z.string().trim().min(1).max(200),
  sourceMessageId: z.string().trim().max(300).optional(),
  supersedesId: id().optional(),
  effectiveFrom: isoDate().optional(),
  note: z.string().trim().max(4_000).optional(),
})

const identityClaimSchema = z.strictObject({
  candidateId: id(),
  claimType: z.enum(['name', 'visa', 'employer', 'experience', 'location', 'availability', 'other']),
  value: z.string().trim().min(1).max(500),
  channel: z.enum(['resume', 'email', 'phone', 'linkedin', 'manual', 'import']),
  assertedAt: isoDate().optional(),
  evidenceRef: z.string().trim().max(500).optional(),
})

const listConsultantsSchema = z.strictObject({
  q: z.string().trim().max(500).default(''),
  availability: z.union([availabilitySchema, z.literal('all')]).default('all'),
  assignedTo: id().optional(),
  limit: pageLimit(),
  offset: pageOffset(),
})

const listAuthorizationsSchema = z.strictObject({
  candidateId: id().optional(),
  activeOnly: z.boolean().default(false),
  limit: pageLimit(),
  offset: pageOffset(),
})

const listRatesSchema = z.strictObject({
  submissionId: id().optional(),
  candidateId: id().optional(),
  limit: pageLimit(),
  offset: pageOffset(),
})

const consultantIdSchema = z.strictObject({ candidateId: id() })

const updateConsultantSchema = z.strictObject({
  candidateId: id(),
  fullName: z.string().trim().min(1).max(200).optional(),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  skills: z.array(z.string().trim().min(1)).optional(),
  location: z.string().trim().max(200).optional(),
  workAuthorization: z.string().trim().max(200).optional(),
  experienceYears: z.number().min(0).max(60).nullish(),
  rateUsd: z.number().min(0).nullish(),
  availability: availabilitySchema.optional(),
  companyName: z.string().trim().max(200).optional(),
  workMode: z.enum(['onsite', 'remote', 'hybrid']).optional(),
  notes: z.string().trim().max(4_000).optional(),
  customFields: z.record(z.string(), z.string()).optional(),
  assignedToId: id().nullish(),
})

const assignConsultantSchema = z.strictObject({
  candidateId: id(),
  assigneeId: id().nullable(),
})

export const bsrTools = [
  defineTool({
    name: 'upsert_consultant',
    description:
      'Create a versioned consultant/resume record for the caller team, or append a new version when resume/linkedin/email/phone matches an existing profile in this firm.',
    schema: upsertConsultantSchema,
    roles: roleSets.bsr,
    run: async ({ scope }, input) => {
      const result = await upsertVersionedConsultantRecord(scope, {
        benchId: input.benchId,
        fullName: input.fullName,
        firstName: input.firstName,
        lastName: input.lastName,
        title: input.title,
        source: input.source,
        skills: input.skills,
        location: input.location,
        workAuthorization: input.workAuthorization,
        experience: input.experience,
        availability: input.availability,
        rate: input.rate,
        resumeText: input.resumeText,
        linkedinUrl: input.linkedinUrl,
        email: input.email,
        phone: input.phone,
      })
      return result.candidate
    },
  }),
  defineTool({
    name: 'attach_resume',
    description: 'Attach a resume to an existing consultant and derive its portable identity key.',
    schema: attachResumeSchema,
    roles: roleSets.bsr,
    run: async ({ scope }, input) => {
      const resumeSha256 = await sha256Hex(input.resumeText)
      return setCandidateIdentityRecord(scope, input.candidateId, { resumeSha256 })
    },
  }),
  defineTool({
    name: 'record_authorization',
    description:
      'Record representation or commercial-submission authorization for a consultant. Call before create_submission.',
    schema: authorizationSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      recordAuthorizationRecord(scope, {
        candidateId: input.candidateId,
        identityKey: input.identityKey,
        clientName: input.clientName,
        rateUsd: input.rateUsd,
        scope: input.scope,
        validFrom: new Date(input.validFrom),
        validUntil: input.validUntil ? new Date(input.validUntil) : null,
        note:
          [
            input.requirementKey ? 'Job: ' + input.requirementKey : null,
            input.rtrAt ? 'RTR: ' + input.rtrAt : null,
            input.rtrNote ?? null,
            input.sourceLabel ?? null,
          ]
            .filter(Boolean)
            .join(' | ') || null,
      }),
  }),
  // Withdrawal counterpart to record_authorization: sets revokedAt and
  // appends an authorization.revoked provenance event; history stays
  // readable and the submission gate closes immediately (shared service,
  // so the web UI sees the same state).
  defineTool({
    name: 'revoke_authorization',
    description:
      'Withdraw a recorded authorization by id when the consultant revokes consent. History is kept; the authorization no longer passes submission checks.',
    schema: z.strictObject({ id: id() }),
    roles: roleSets.bsr,
    run: ({ scope }, input) => revokeAuthorizationRecord(scope, input.id),
  }),
  defineTool({
    name: 'create_submission',
    description: 'Submit a consultant to a job through the consent- and hold-gated service.',
    schema: createSubmissionSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      submitToRequirementRecord(scope, {
        candidateId: input.candidateId,
        requirementId: input.requirementId,
        consentEventId: input.consentEventId,
        rateUsd: input.rateUsd,
        note: input.note,
        holdOverrideReason: input.holdOverrideReason,
      }),
  }),
  defineTool({
    name: 'check_duplicate',
    description:
      'Check for possible duplicate consultants across this firm (name and optional LinkedIn). Result is explicitly in-firm only.',
    schema: checkDuplicateSchema,
    roles: roleSets.bsr,
    run: async ({ scope }, input) => {
      const matches = await findCandidateDuplicates(scope, input.benchId, input.fullName, input.linkedinUrl)
      return {
        scope: 'in-firm only',
        warning: matches.length > 0 ? 'Possible duplicate in this firm' : null,
        matches,
      }
    },
  }),
  defineTool({
    name: 'log_response',
    description: 'Record a response event and return the submission response history.',
    schema: logResponseSchema,
    roles: roleSets.bsr,
    run: async ({ scope }, input) => {
      const response = await logResponse(scope, {
        submissionId: input.submissionId ?? null,
        candidateId: input.candidateId ?? null,
        requirementId: input.requirementId ?? null,
        campaignId: input.campaignId ?? null,
        recipientId: input.recipientId ?? null,
        outcome: input.outcome,
        channel: input.channel,
        direction: input.direction,
        occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
        rawRef: input.rawRef,
        note: input.note,
      })
      const history = input.submissionId
        ? await listResponses(scope, { submissionId: input.submissionId })
        : input.campaignId
          ? await listResponses(scope, { campaignId: input.campaignId })
          : []
      return { response, history }
    },
  }),
  defineTool({
    name: 'export_provenance',
    description: 'Use this to export one verifiable provenance bundle (with checksum) for offline dispute/audit checks. For a whole-team bundle use export_team_bundle; verify any bundle with verify_provenance_bundle. For a client submissions spreadsheet use export_client_submissions instead (different domain: no provenance).',
    schema: exportProvenanceSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      exportProvenanceBundle(scope, { sourceLabel: input.sourceLabel, identityKey: input.identityKey }),
  }),
  defineTool({
    name: 'confirm_rate',
    description: 'Record a sourced rate confirmation for a submission or consultant.',
    schema: confirmRateSchema,
    roles: roleSets.bsr,
    run: async ({ scope }, input) => {
      const record = await confirmRateRecord(scope, {
        submissionId: input.submissionId,
        candidateId: input.candidateId,
        rateType: input.rateType,
        amount: input.amount,
        currency: input.currency,
        rateUnit: input.rateUnit,
        source: input.source,
        sourceMessageId: input.sourceMessageId,
        supersedesId: input.supersedesId,
        effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : new Date(),
        note: input.note,
      })
      // A sourced rate confirmation also refreshes the consultant's rate clock.
      if (input.candidateId) await confirmCandidateFactRecord(scope, input.candidateId, ['rate'])
      return record
    },
  }),
  defineTool({
    name: 'record_identity_claim',
    description:
      'Record an asserted consultant fact with its channel and evidence. Never a verified badge.',
    schema: identityClaimSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      recordIdentityClaim(scope, {
        candidateId: input.candidateId,
        claimType: input.claimType,
        value: input.value,
        channel: input.channel,
        assertedAt: input.assertedAt ? new Date(input.assertedAt) : new Date(),
        evidenceRef: input.evidenceRef,
      }),
  }),
  defineTool({
    name: 'list_consultants',
    description:
      'Use this (bench sales desk) to browse your own bench by keyword, availability or assignee. Returns one page (limit/offset, default 50) with totalCount and hasMore. Use this one on a bench-sales (bsr) token. The recruiter-desk twin search_consultants is the identical query on a tr token — pick by your token desk, never both for one request.',
    schema: listConsultantsSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      listCandidateRecords(scope, null, {
        q: input.q,
        availability: input.availability,
        assignedTo: input.assignedTo,
      }),
  }),
  defineTool({
    name: 'list_authorizations',
    description:
      'Use this before submitting to list recorded representation/submission authorizations, optionally for one candidate. Set activeOnly to hide revoked and already-expired records. Returns one page (limit/offset, default 50). A valid authorization must cover the client and submission date; record gaps with record_authorization.',
    schema: listAuthorizationsSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      listAuthorizationRecords(scope, { candidateId: input.candidateId, activeOnly: input.activeOnly }),
  }),
  defineTool({
    name: 'list_expiring_authorizations',
    description:
      'List recorded authorizations whose validity window ends within the next withinDays days (default 30), soonest first, so consent can be re-confirmed before it lapses. Records what the team recorded; it verifies no consent.',
    schema: z.strictObject({
      candidateId: id().optional(),
      withinDays: z.number().int().min(0).max(365).default(30),
    }),
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      listExpiringAuthorizationRecords(scope, { candidateId: input.candidateId, withinDays: input.withinDays }),
  }),
  defineTool({
    name: 'list_rates',
    description: 'List sourced rate confirmations for a submission or consultant.',
    schema: listRatesSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      listRateRecords(scope, {
        submissionId: input.submissionId,
        candidateId: input.candidateId,
      }),
  }),
  defineTool({
    name: 'get_consultant',
    description: 'Read one consultant profile by id, scoped to the caller team.',
    schema: consultantIdSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) => getVersionedConsultantRecord(scope, input.candidateId),
  }),
  defineTool({
    name: 'update_consultant',
    description: 'Update consultant profile fields. Custom fields are merged, not replaced.',
    schema: updateConsultantSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) => {
      const { candidateId, ...patch } = input
      return updateCandidateRecord(scope, candidateId, patch)
    },
  }),
  defineTool({
    name: 'assign_consultant',
    description: 'Assign a consultant to a teammate, or clear the assignment with null.',
    schema: assignConsultantSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) =>
      assignCandidateRecord(scope, input.candidateId, input.assigneeId),
  }),
  defineTool({
    name: 'list_consultant_versions',
    description: 'List the immutable profile versions for one consultant, newest first.',
    schema: consultantIdSchema,
    roles: roleSets.bsr,
    run: ({ scope }, input) => listConsultantVersionRecords(scope, input.candidateId),
  }),
  defineTool({
    name: 'list_benches',
    description:
      'List this team\'s bench tables (id + name). Call this first to get a benchId for upsert_consultant and duplicate checks — never guess one.',
    schema: z.strictObject({}),
    roles: ['bsr', 'tr'],
    run: ({ scope }) => listBenchRecords(scope),
  }),
  defineTool({
    name: 'create_bench',
    description:
      'Create a new bench table for this team and return it (id + name). Use when list_benches is empty or a second bench is needed before upsert_consultant.',
    schema: z.strictObject({ name: z.string().trim().min(1).max(60) }),
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => createBenchRecord(scope, input.name),
  }),
]

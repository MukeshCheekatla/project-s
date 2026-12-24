import { z } from 'zod'

import {
  createConsentProofRecord,
  listConsentProofRecords,
  revokeConsentProofRecord,
} from '@/features/provenance/server'

import { consentScopeSchema, defineTool, id, isoDate, roleSets } from './shared'

const grantConsentSchema = z.strictObject({
  candidateId: id().optional(),
  identityKey: id().optional(),
  fullName: z.string().trim().max(200).optional(),
  email: z.string().trim().max(320).optional(),
  phone: z.string().trim().max(40).optional(),
  resumeSha256: z.string().trim().max(128).optional(),
  clientName: z.string().trim().min(1),
  requirementKey: z.string().trim().max(200).optional(),
  rateUsd: z.number().min(0).nullish(),
  scope: consentScopeSchema,
  validFrom: isoDate(),
  validUntil: isoDate().nullable().optional(),
  sourceLabel: z.string().trim().max(200).optional(),
})

const viewMyProvenanceSchema = z.strictObject({
  identityKey: id().optional(),
})

export const consultantTools = [
  defineTool({
    name: 'grant_consent',
    description: 'Record the consultant own representation or submission authorization.',
    schema: grantConsentSchema,
    roles: roleSets.consultant,
    run: ({ scope }, input) =>
      createConsentProofRecord(scope, {
        candidateId: input.candidateId,
        identityKey: input.identityKey,
        identity: {
          fullName: input.fullName,
          email: input.email,
          phone: input.phone,
          resumeSha256: input.resumeSha256,
        },
        clientName: input.clientName,
        requirementKey: input.requirementKey,
        rateUsd: input.rateUsd,
        scope: input.scope,
        validFrom: new Date(input.validFrom),
        validUntil: input.validUntil ? new Date(input.validUntil) : null,
        sourceLabel: input.sourceLabel,
      }),
  }),
  // Withdrawal counterpart to grant_consent (web twin: revokeConsentProof).
  defineTool({
    name: 'revoke_consent',
    description:
      'Withdraw a consent proof by id when the consultant revokes consent. The record is kept for audit; it no longer counts as active consent.',
    schema: z.strictObject({ id: id() }),
    roles: roleSets.consultant,
    run: ({ scope }, input) => revokeConsentProofRecord(scope, input.id),
  }),
  defineTool({
    name: 'view_my_provenance',
    description: 'Use this (consultant desk) to list provenance consent records visible to your team, optionally filtered by identity key. To withdraw one use revoke_consent.',
    schema: viewMyProvenanceSchema,
    roles: roleSets.consultant,
    run: ({ scope }, input) => listConsentProofRecords(scope, { identityKey: input.identityKey }),
  }),
]

import { consentCoversSubmission } from '../authorization/domain'
import type { SubmissionStatus } from '@/contracts/submission-status'

export type { SubmissionStatus }

export const CHAIN_LABELS = {
  direct_client: 'Direct Client',
  client_imp_v: 'Client/Imp/V',
  client_pv_v: 'Client/PV/V',
  other: 'Other',
} as const

export function chainLabel(chain: keyof typeof CHAIN_LABELS): string {
  return CHAIN_LABELS[chain] ?? CHAIN_LABELS.other
}

export type ConsentScope = 'representation' | 'submission'

export const SUBMISSION_TRANSITIONS: Record<SubmissionStatus, readonly SubmissionStatus[]> = {
  submitted: ['reviewing', 'interview', 'rejected', 'withdrawn'],
  reviewing: ['interview', 'placed', 'rejected', 'withdrawn'],
  interview: ['placed', 'rejected', 'withdrawn'],
  placed: [],
  rejected: [],
  withdrawn: [],
}

export function canTransition(from: SubmissionStatus, to: SubmissionStatus): boolean {
  return SUBMISSION_TRANSITIONS[from].includes(to)
}

export type ConsentForSubmission = {
  scope: ConsentScope
  validFrom: Date
  validUntil: Date | null
  recipient: string
  rateUsd: number | null
  revokedAt?: Date | null
}

export type SubmissionConsentInput = {
  recipient: string
  rateUsd: number
  at: Date
}

/** Delegates to the canonical authorization rule so there is one implementation. */
export function consentAllowsSubmission(
  consent: ConsentForSubmission,
  input: SubmissionConsentInput,
): boolean {
  return consentCoversSubmission(
    {
      scope: consent.scope,
      clientName: consent.recipient,
      rateUsd: consent.rateUsd,
      validFrom: consent.validFrom,
      validUntil: consent.validUntil,
      revokedAt: consent.revokedAt ?? null,
    },
    { clientName: input.recipient, rateUsd: input.rateUsd, at: input.at },
  )
}

export type ExistingSubmission = {
  candidateId: string
  requirementId: string
  status: SubmissionStatus
}

/** In-firm duplicate warning only: matches by candidate + requirement within one owner's records. */
export function isDuplicateSubmission(
  existing: Array<ExistingSubmission>,
  candidateId: string,
  requirementId: string,
): boolean {
  return existing.some(
    (submission) =>
      submission.candidateId === candidateId &&
      submission.requirementId === requirementId &&
      submission.status !== 'rejected' &&
      submission.status !== 'withdrawn',
  )
}

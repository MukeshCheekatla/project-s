import type { SubmissionStatus } from './domain'

export type VendorChain = 'direct_client' | 'client_imp_v' | 'client_pv_v' | 'other'

export type SubmissionFilters = {
  q: string
  candidateId?: string
  status: SubmissionStatus | 'all'
  /** 'all' | 'me' | a teammate's user id. */
  recruiterId?: string
  chain?: VendorChain | 'all'
  /** 'YYYY-MM', matching the monthly tabs the team already works in. */
  month?: string
  from?: Date
  to?: Date
  /** Internal cap; the UI never sets this. */
  limit?: number
}

export type CreateSubmissionInput = {
  candidateId?: string | null
  /** Required when the consultant is outside the bench; otherwise taken from the profile. */
  candidateName?: string
  requirementId?: string | null
  consentEventId?: string | null
  recipient: string
  rateUsd?: number | null
  rateNote?: string
  recruiterId?: string | null
  recruiterName?: string
  chain?: VendorChain
  technology?: string
  vendorCompany?: string
  implementationPartner?: string
  clientName?: string
  location?: string
  status?: SubmissionStatus
  feedback?: string
  note?: string
  submittedAt?: Date
  customFields?: Record<string, string>
  /**
   * Internal only: set by the marketplace after it has verified the requirement is
   * open and public in another company. Never accepted from a tool argument.
   */
  externalRequirementTeamId?: string
}

export type DuplicateWarning = {
  candidateId: string | null
  candidateName: string
  requirementId: string | null
  recipient: string
  submissionIds: string[]
  reason: string
}

export type SubmissionSheetPatch = {
  submittedAt?: Date
  chain?: VendorChain
  candidateName?: string
  technology?: string
  recruiterName?: string
  vendorCompany?: string
  implementationPartner?: string
  clientName?: string
  /** Raw text as typed, e.g. "$68/hr" or "68 on C2C". */
  rate?: string
  location?: string
  feedback?: string
  recipient?: string
}

import { dateInputToSubmissionDate } from '@/features/submissions'
import type { CreateSubmissionInput, SubmissionStatus, VendorChain } from '@/features/submissions'

/** The six persisted workflow states; 'all' is a filter-only value. */
export const SUBMISSION_STATUSES = [
  'submitted',
  'reviewing',
  'interview',
  'placed',
  'rejected',
  'withdrawn',
] as const satisfies readonly SubmissionStatus[]

export const SUBMISSION_CHAINS = [
  'direct_client',
  'client_imp_v',
  'client_pv_v',
  'other',
] as const satisfies readonly VendorChain[]

/** Raw string values from the new-submission form (native inputs only emit strings). */
export type NewSubmissionValues = {
  candidateId: string
  outsideName: string
  recipient: string
  submittedAt: string
  rateUsd: string
  chain: string
  technology: string
  vendorCompany: string
  implementationPartner: string
  clientName: string
  location: string
  feedback: string
  recruiterId: string
  status: string
}

export type SubmissionMonth = { month: string; count: number }

export type BuildSubmissionResult =
  | { ok: true; data: CreateSubmissionInput }
  | { ok: false; error: string }

function optional(value: string): string | undefined {
  const text = value.trim()
  return text ? text : undefined
}

/**
 * Pure form validation and payload mapping. Mirrors the server validator:
 * exactly one of a bench consultant or an outside name, a real recipient, a
 * non-negative whole-dollar rate, and a safe date. The server still validates
 * and authorizes; this exists so the route stays thin and the rules are testable.
 */
export function buildSubmissionInput(
  values: NewSubmissionValues,
  submittedAtFallback: Date = new Date(),
): BuildSubmissionResult {
  const candidateId = values.candidateId.trim()
  const outsideName = values.outsideName.trim()
  const recipient = values.recipient.trim()

  if (candidateId && outsideName) {
    return { ok: false, error: 'Choose a bench consultant or type an outside name, not both.' }
  }
  if (!candidateId && !outsideName) {
    return { ok: false, error: 'Choose a bench consultant or type the outside consultant name.' }
  }
  if (outsideName && outsideName.length < 2) {
    return { ok: false, error: 'An outside consultant name must be at least 2 characters.' }
  }
  if (recipient.length < 2) {
    return { ok: false, error: 'Recipient is required (at least 2 characters).' }
  }

  const rateText = values.rateUsd.trim()
  let rateUsd: number | undefined
  if (rateText) {
    const parsed = Number(rateText)
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
      return { ok: false, error: 'Rate must be a whole number of dollars per hour.' }
    }
    rateUsd = parsed
  }

  const chain = (SUBMISSION_CHAINS as readonly string[]).includes(values.chain)
    ? (values.chain as VendorChain)
    : undefined
  const status = (SUBMISSION_STATUSES as readonly string[]).includes(values.status)
    ? (values.status as SubmissionStatus)
    : undefined
  const recruiterId = optional(values.recruiterId)
  const technology = optional(values.technology)
  const vendorCompany = optional(values.vendorCompany)
  const implementationPartner = optional(values.implementationPartner)
  const clientName = optional(values.clientName)
  const location = optional(values.location)
  const feedback = optional(values.feedback)

  return {
    ok: true,
    data: {
      ...(candidateId ? { candidateId } : { candidateName: outsideName }),
      recipient,
      submittedAt: dateInputToSubmissionDate(values.submittedAt, submittedAtFallback),
      ...(rateUsd !== undefined ? { rateUsd } : {}),
      ...(chain ? { chain } : {}),
      ...(status ? { status } : {}),
      ...(recruiterId ? { recruiterId } : {}),
      ...(technology ? { technology } : {}),
      ...(vendorCompany ? { vendorCompany } : {}),
      ...(implementationPartner ? { implementationPartner } : {}),
      ...(clientName ? { clientName } : {}),
      ...(location ? { location } : {}),
      ...(feedback ? { feedback } : {}),
    },
  }
}

/**
 * Advisory matches only: an outside submission is valid even when the name
 * resembles a bench profile. Returns the full names that partially match,
 * case-insensitively, in either direction.
 */
export function partialCandidateMatches(
  outsideName: string,
  candidates: ReadonlyArray<{ fullName: string }>,
): string[] {
  const typed = outsideName.trim().toLowerCase()
  if (typed.length < 2) return []
  return candidates
    .map((candidate) => candidate.fullName.trim())
    .filter((fullName) => {
      const known = fullName.toLowerCase()
      return known.length >= 2 && (known.includes(typed) || typed.includes(known))
    })
}

/** The drill-down link for an outside name that might already be on the bench. */
export function outsideCandidateHref(name: string): string {
  return `/my-candidates?q=${encodeURIComponent(name.trim())}`
}

/**
 * Month URL param: an explicit YYYY-MM (or 'all') is preserved; a missing or
 * invalid value defaults to 'all' so imported history from earlier months is
 * not hidden behind the current month.
 */
export function resolveSubmissionMonth(value: unknown): string {
  const text = typeof value === 'string' ? value : ''
  return /^(\d{4}-\d{2}|all)$/.test(text) ? text : 'all'
}

/** Month dropdown label, including the row count already returned by the server. */
export function monthOptionLabel(month: string, count?: number): string {
  if (month === 'all' || count === undefined) return 'All months'
  return `${month} (${count} row${count === 1 ? '' : 's'})`
}

/**
 * Step through the newest-first month list. 'previous' is the older month,
 * 'next' the newer one. At a boundary the current value is kept so a disabled
 * button is never needed for correctness; from 'all' we enter at either end.
 */
export function adjacentMonth(
  current: string,
  direction: 'previous' | 'next',
  months: ReadonlyArray<SubmissionMonth>,
): string {
  if (months.length === 0) return 'all'
  const index = months.findIndex((entry) => entry.month === current)
  if (index === -1) {
    return direction === 'next' ? months[0]!.month : months[months.length - 1]!.month
  }
  const target = direction === 'previous' ? index + 1 : index - 1
  if (target < 0 || target >= months.length) return current
  return months[target]!.month
}
import type { BenchField } from '@/features/bench'
import { linkedinSlug } from '@/features/provenance/identity'

/** Serialisable consultant detail rendered by the permanent profile page. */
export type CandidateProfileDetail = {
  id: string
  fullName: string
  firstName: string
  lastName: string
  title: string
  location: string | null
  availability: string
  experienceYears: number | null
  skills: string[]
  workAuthorization: string | null
  rateUsd: number | null
  companyName: string | null
  workMode: string | null
  linkedinUrl: string | null
  /** Private team-only contact facts; never on the public projection. */
  email: string | null
  phone: string | null
  notes: string | null
  customFields: Record<string, string>
  version: number
  relocateTo: string[]
  anywhereUs: boolean
  remoteOnly: boolean
  assignedToId: string | null
  assigneeName: string | null
  /** ISO timestamp when published to the public marketplace; null = not public. */
  publicVisibleAt: string | null
  /** The consultant's own login id once they claim this profile; null until claimed. */
  claimedById: string | null
  /** True while an unexpired claim link exists (hash stored, expiry in future). The hash itself is never exposed. */
  claimLinkActive: boolean
  benchId: string
  createdAt: string
  updatedAt: string
}

/** One immutable resume snapshot, without the resume text itself. */
export type ConsultantVersionSummary = {
  version: number
  source: string
  resumeSha256: string
  createdAt: string
  isCurrent: boolean
}

export type CandidateSubmissionSummary = {
  id: string
  status: string
  submittedAt: string
  requirementId: string | null
  requirementTitle: string | null
  requirementClientName: string | null
  recipient: string
  vendorCompany: string | null
  implementationPartner: string | null
  clientName: string | null
  rateUsd: number | null
  rateNote: string | null
}

export type CandidateInterviewSummary = {
  id: string
  round: string
  status: string
  scheduledAt: string
  clientName: string | null
  vendorCompany: string | null
  technology: string | null
  durationMinutes: number | null
}

/** Everything the profile page needs, already team-scoped on the server. */
export type CandidateProfileRecord = {
  status: 'ok'
  candidate: CandidateProfileDetail
  bench: { id: string; name: string; fields: BenchField[] } | null
  versions: ConsultantVersionSummary[]
  currentResumeText: string | null
  submissions: CandidateSubmissionSummary[]
  interviews: CandidateInterviewSummary[]
}

export function availabilityLabel(value: string | null | undefined): string {
  switch (value) {
    case 'available':
      return 'Available'
    case 'on_project':
      return 'On project'
    case 'on_hold':
      return 'On hold'
    case 'unavailable':
      return 'Unavailable'
    default:
      return 'Not on file'
  }
}

export function workModeLabel(value: string | null | undefined): string {
  switch (value) {
    case 'remote':
      return 'Remote'
    case 'hybrid':
      return 'Hybrid'
    case 'onsite':
      return 'Onsite'
    default:
      return 'Not on file'
  }
}

export function formatRate(rateUsd: number | null | undefined): string | null {
  return rateUsd == null ? null : `$${rateUsd}/hr`
}

export function formatExperience(years: number | null | undefined): string | null {
  if (years == null) return null
  return `${years} ${years === 1 ? 'year' : 'years'}`
}

/** Date-only display that is identical on every machine: the ISO day is read in UTC. */
export function formatProfileDate(value: string | null | undefined): string | null {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return null
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

/** "on_hold" -> "On hold"; used for submission and interview statuses. */
export function humanizeStatus(value: string | null | undefined): string {
  if (!value) return 'Not on file'
  const words = value.replaceAll('_', ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function interviewRoundLabel(round: string | null | undefined): string {
  switch (round) {
    case 'l1':
      return 'L1'
    case 'l2':
      return 'L2'
    case 'l3':
      return 'L3'
    case 'f2f':
      return 'F2F'
    case 'hr':
      return 'HR'
    case 'screening':
      return 'Screening'
    case 'other':
      return 'Other'
    default:
      return 'Not on file'
  }
}

/** One line for the work-location axes that are recorded separately from `location`. */
export function locationPreferenceLine(input: {
  relocateTo?: string[]
  anywhereUs?: boolean
  remoteOnly?: boolean
}): string {
  const parts: string[] = []
  if (input.remoteOnly) parts.push('Remote only')
  if (input.anywhereUs) parts.push('Open to onsite anywhere in the US')
  if (input.relocateTo && input.relocateTo.length > 0) {
    parts.push(`Willing to relocate: ${input.relocateTo.join(', ')}`)
  }
  return parts.length > 0 ? parts.join(' \u00b7 ') : 'No location preference recorded'
}

/**
 * Bench custom fields that actually carry a value, in the bench's own field order.
 * Hidden bench columns stay hidden here too.
 */
export function benchCustomFieldRows(
  fields: Array<Pick<BenchField, 'key' | 'label' | 'hidden'>>,
  values: Record<string, string>,
): Array<{ key: string; label: string; value: string }> {
  return fields
    .filter((field) => !field.hidden)
    .map((field) => ({
      key: field.key,
      label: field.label,
      value: values[field.key]?.trim() ?? '',
    }))
    .filter((field) => field.value.length > 0)
}

/** Split a display name into the first/last name rule used on consultant profiles. */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { firstName: '', lastName: '' }
  return { firstName: parts[0]!, lastName: parts.slice(1).join(' ') }
}

export function joinName(input: { firstName?: string | null; lastName?: string | null }): string {
  return [input.firstName?.trim(), input.lastName?.trim()].filter(Boolean).join(' ')
}

/** Name tokens for the LinkedIn check: lowercase, digits stripped, tokens under 2 chars dropped. */
function linkedinNameTokens(fullName: string): Set<string> {
  return new Set(
    fullName
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .map((token) => token.replace(/\d/g, ''))
      .filter((token) => token.length >= 2),
  )
}

/**
 * Raw /in/ slug segment preserving case. linkedinSlug() lowercases the
 * canonical URL, which would erase camelCase boundaries (johnSmith), so the
 * tokeniser reads the segment as pasted and validity comes from linkedinSlug().
 */
function rawLinkedinSlug(value: string): string {
  const match = /\/in\/([^/?#\s/]+)/i.exec(value)
  if (!match?.[1]) return ''
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

/** Slug tokens: split on non-alphanumerics and camelCase/digit boundaries, lowercase, digits stripped. */
function linkedinSlugTokens(rawSlug: string): Set<string> {
  const spaced = rawSlug
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
  return new Set(
    spaced
      .split(/[^a-zA-Z0-9]+/)
      .map((token) => token.toLowerCase().replace(/\d/g, ''))
      .filter((token) => token.length > 0),
  )
}

/**
 * True only when a valid LinkedIn /in/ slug exists and shares no token with
 * the consultant's name. Unknown slug or name (empty after tokenising) never
 * warns: absence of evidence is not a mismatch.
 */
export function linkedinNameMismatch(
  fullName: string,
  linkedinUrl: string | null | undefined,
): boolean {
  if (!linkedinUrl || !linkedinSlug(linkedinUrl)) return false
  const nameTokens = linkedinNameTokens(fullName)
  if (nameTokens.size === 0) return false
  const slugTokens = linkedinSlugTokens(rawLinkedinSlug(linkedinUrl))
  if (slugTokens.size === 0) return false
  return ![...slugTokens].some((token) => nameTokens.has(token))
}

/** Display name for a consultant: stored first/last names win, legacy fullName is the fallback. */
export function consultantDisplayName(input: {
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
}): string {
  return joinName(input) || input.fullName?.trim() || ''
}

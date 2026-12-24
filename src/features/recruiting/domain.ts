import { isConsultantFactStale } from '../../contracts/freshness'
import { normalizeTokens, visaMatches } from '../discovery'

/** Predefined US states for anywhere-US preference (50 states + DC + PR = 52). */
export const US_STATE_CODES = [
  'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','PR','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY',
] as const

const STATE_NAME_TO_CODE: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'puerto rico': 'PR', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
}

/** Extract a US state code from free-text location (abbreviation or full name), else null. */
export function extractUSState(location: string | null | undefined): string | null {
  if (!location?.trim()) return null
  const text = location.trim()
  const lower = text.toLowerCase()
  for (const [name, code] of Object.entries(STATE_NAME_TO_CODE)) {
    if (new RegExp('\\b' + name + '\\b').test(lower)) return code
  }
  const match = new RegExp('(?:^|[^A-Z])(' + US_STATE_CODES.join('|') + ')(?:$|[^A-Z])').exec(text.toUpperCase())
  return match?.[1] ?? null
}

export type EligibilityFacts = {
  candidateAvailability: string
  candidateRateUsd: number | null
  candidateWorkAuthorization: string | null
  /** When each commercial fact was last confirmed. Stale facts are Unknown, never eligible. */
  availabilityConfirmedAt?: Date | null
  rateConfirmedAt?: Date | null
  workAuthorizationConfirmedAt?: Date | null
  /** Injectable clock for tests; defaults to now. */
  now?: Date
  staleAfterDays?: number
  requirementStatus: string
  requirementEmploymentType: string
  requirementRateUsd: number | null
  requirementWorkAuthorization: string | null
  recipient: string | null
  effectiveRateUsd: number | null
  hasActiveAuthorization: boolean
  authorizationScope?: string | null
  isHeld: boolean
  hasOpenDuplicate: boolean
  candidateExperienceYears?: number | null
  requiredExperienceYears?: number | null
  requireLocal?: boolean
  candidateLocation?: string | null
  requirementLocation?: string | null
  candidateRelocateTo?: string[]
  candidateAnywhereUS?: boolean
  candidateRemoteOnly?: boolean
  requirementWorkMode?: string | null
  requirementLocations?: string[]
}

export type EligibilityStatus = 'eligible' | 'ineligible' | 'unknown'

export type EligibilityResult = {
  eligible: boolean
  status: EligibilityStatus
  reasonCodes: string[]
  blockers: string[]
  warnings: string[]
  nextActions: string[]
}

const NEXT_ACTIONS: Record<string, string> = {
  requirement_not_open: 'choose_open_requirement',
  not_c2c_requirement: 'use_c2c_requirement',
  recipient_missing: 'attach_client_to_requirement',
  candidate_not_available: 'confirm_availability',
  work_authorization_mismatch: 'confirm_work_authorization',
  missing_rate: 'confirm_rate',
  rate_above_requirement: 'negotiate_rate',
  missing_authorization: 'record_authorization',
  submission_hold: 'resolve_submission_hold',
  open_duplicate_submission: 'resolve_open_duplicate',
  availability_stale: 'confirm_availability',
  rate_stale: 'confirm_rate',
  work_authorization_stale: 'confirm_work_authorization',
  exp_below_minimum: 'confirm_experience',
  not_local: 'confirm_locality',
  work_location_mismatch: 'confirm_locality',
}

/**
 * One pure eligibility rule for the C2C submission workflow. Matching can explain
 * why a consultant fits a requirement, but only these facts can make the pair
 * submittable. Keeping this separate prevents a high score from bypassing consent,
 * rate, duplicate or hold checks.
 */
export function evaluateEligibility(facts: EligibilityFacts): EligibilityResult {
  const blockers: string[] = []
  const warnings: string[] = []
  const unknownCodes: string[] = []

  if (facts.requirementStatus !== 'open') blockers.push('requirement_not_open')
  if (facts.requirementEmploymentType !== 'c2c') blockers.push('not_c2c_requirement')
  if (!facts.recipient?.trim()) blockers.push('recipient_missing')
  if (facts.candidateAvailability !== 'available') blockers.push('candidate_not_available')
  if (!visaMatches(facts.requirementWorkAuthorization, facts.candidateWorkAuthorization)) {
    blockers.push('work_authorization_mismatch')
  }
  // Freshness never blocks by itself: an old fact is Unknown until a human confirms it.
  const now = facts.now ?? new Date()
  if (isConsultantFactStale(facts.availabilityConfirmedAt, now, facts.staleAfterDays)) {
    warnings.push('availability_not_fresh')
    unknownCodes.push('availability_stale')
  }
  if (isConsultantFactStale(facts.rateConfirmedAt, now, facts.staleAfterDays)) {
    warnings.push('rate_not_fresh')
    unknownCodes.push('rate_stale')
  }
  if (isConsultantFactStale(facts.workAuthorizationConfirmedAt, now, facts.staleAfterDays)) {
    warnings.push('work_authorization_not_fresh')
    unknownCodes.push('work_authorization_stale')
  }
  if (facts.requiredExperienceYears != null) {
    if (facts.candidateExperienceYears == null) {
      warnings.push('experience_not_stated')
      unknownCodes.push('exp_not_stated')
    } else if (facts.candidateExperienceYears < facts.requiredExperienceYears) {
      blockers.push('exp_below_minimum')
    }
  }
  const reqStates = [
    ...new Set(
      (facts.requirementLocations?.length ? facts.requirementLocations : [facts.requirementLocation])
        .map((loc) => extractUSState(loc))
        .filter((code): code is string => Boolean(code)),
    ),
  ]
  const candState = extractUSState(facts.candidateLocation)
  const relocateStates = [
    ...new Set(
      (facts.candidateRelocateTo ?? [])
        .map((loc) => extractUSState(loc) ?? loc.trim().toUpperCase())
        .filter(Boolean),
    ),
  ]
  const reqMode = facts.requirementWorkMode ?? null
  if (facts.requireLocal) {
    // Founder rule: local-only = same state. Relocation does NOT pass a local-only requirement.
    if (!candState || reqStates.length === 0) {
      if (!candState) warnings.push('candidate_location_not_stated')
      unknownCodes.push('location_not_stated')
    } else if (!reqStates.includes(candState)) {
      blockers.push('not_local')
    }
  } else if (reqMode === 'remote') {
    // Geography gate passes; remote acceptance is a work-mode fact, not location.
  } else if (facts.candidateRemoteOnly && reqMode === 'hybrid') {
    // Undecided by founder pending LinkedIn evidence: never guess pass/fail.
    warnings.push('remote_only_hybrid_undecided')
    unknownCodes.push('remote_hybrid_undecided')
  } else if (facts.candidateRemoteOnly && reqMode === 'onsite') {
    blockers.push('work_location_mismatch')
  } else if (reqMode === 'onsite' || reqMode === 'hybrid' || reqStates.length > 0) {
    const anywhere = facts.candidateAnywhereUS === true
    const localMatch = candState !== null && reqStates.includes(candState)
    const relocateMatch = relocateStates.some((st) => reqStates.includes(st))
    if (!anywhere && !localMatch && !relocateMatch) {
      if (!candState && relocateStates.length === 0 && !facts.candidateAnywhereUS && !facts.candidateRemoteOnly) {
        warnings.push('candidate_location_not_stated')
        unknownCodes.push('location_not_stated')
      } else {
        blockers.push('not_local')
      }
    }
  }
  if (facts.effectiveRateUsd === null || facts.effectiveRateUsd <= 0) {
    blockers.push('missing_rate')
  } else if (facts.requirementRateUsd !== null && facts.effectiveRateUsd > facts.requirementRateUsd) {
    blockers.push('rate_above_requirement')
  }
  if (!facts.hasActiveAuthorization) blockers.push('missing_authorization')
  if (facts.isHeld) blockers.push('submission_hold')
  if (facts.hasOpenDuplicate) blockers.push('open_duplicate_submission')

  if (facts.candidateRateUsd === null && facts.effectiveRateUsd !== null) {
    warnings.push('candidate_rate_not_stated')
  }
  if (facts.authorizationScope === 'representation') {
    warnings.push('representation_authorization_will_derive_submission_consent')
  }
  if (facts.requirementWorkAuthorization && !facts.candidateWorkAuthorization) {
    warnings.push('candidate_work_authorization_not_stated')
  }

  const nextActions = [
    ...new Set([...blockers, ...unknownCodes].map((code) => NEXT_ACTIONS[code]).filter(Boolean)),
  ]
  const status: EligibilityStatus =
    blockers.length > 0 ? 'ineligible' : unknownCodes.length > 0 ? 'unknown' : 'eligible'
  if (status === 'eligible') nextActions.push('prepare_submission_package')
  if (status === 'unknown') nextActions.push('confirm_missing_details')

  return {
    eligible: status === 'eligible',
    status,
    reasonCodes: [...new Set([...blockers, ...unknownCodes])],
    blockers,
    warnings,
    nextActions,
  }
}

/** Whole-skill matching: "Spring Boot" matches a consultant listing both tokens. */
export function matchedSkills(required: readonly string[], held: readonly string[]): string[] {
  const available = new Set<string>()
  for (const skill of held) for (const token of normalizeTokens(skill)) available.add(token)
  return required.filter((skill) => {
    const tokens = normalizeTokens(skill)
    return tokens.length > 0 && tokens.every((token) => available.has(token))
  })
}
import type { MarketplaceErrorCode } from './errors'
import { MarketplaceError } from './errors'
import type { RequirementMatch } from './service'

/** Exactly what the browser may see about one cross-company requirement. */
export type PublicMatch = {
  id: string
  title: string
  skills: string[]
  location: string | null
  workMode: 'onsite' | 'remote' | 'hybrid' | null
  employmentType: 'c2c' | 'w2' | 'c2h' | 'fulltime'
  rateUsd: number | null
  experienceYears: number | null
  expiresAt: string | null
  description: string | null
  match: { score: number; reasons: string[]; gaps: string[] } | null
}

/**
 * Explicit allowlist. Client and company names, work authorization and every
 * internal id stay on the server; adding a field here is a visibility decision.
 */
export function toPublicMatch(row: RequirementMatch): PublicMatch {
  return {
    id: row.id,
    title: row.title,
    skills: [...row.skills],
    location: row.location,
    workMode: row.workMode,
    employmentType: row.employmentType,
    rateUsd: row.rateUsd,
    experienceYears: row.experienceYears,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    description: row.description ?? null,
    match: row.match
      ? {
          score: row.match.score,
          reasons: [...row.match.reasons],
          gaps: [...row.match.gaps],
        }
      : null,
  }
}

/** Fixed browser copy per code; it never repeats a service message. */
export const MARKETPLACE_ERROR_MESSAGES: Record<MarketplaceErrorCode, string> = {
  consultant_not_found: 'That consultant is not on your bench.',
  requirement_unavailable: 'This job is no longer open.',
  own_requirement: "This is your team's job. Use Submissions to submit to it.",
  rate_required: 'Enter the agreed rate before submitting.',
  authorization_missing: 'No active consent for this job at that rate. Record consent first.',
  hold: 'This consultant is on hold for this client. Add an override reason to continue.',
  unknown: 'Could not submit right now. Try again.',
}

export function marketplaceErrorCode(error: unknown): MarketplaceErrorCode {
  return error instanceof MarketplaceError ? error.code : 'unknown'
}

export function marketplaceErrorMessage(error: unknown): string {
  return MARKETPLACE_ERROR_MESSAGES[marketplaceErrorCode(error)]
}

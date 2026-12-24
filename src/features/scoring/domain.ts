import type { ConsultantVersionPayload, RequirementVersionPayload } from '../../db/schema'

/** The stored version row, narrowed to the fields a scorer is allowed to see. */
export type ScoreConsultantVersion = {
  id: string
  version: number
  source: string
  resumeSha256: string
  payload: ConsultantVersionPayload
}

export type ScoreRequirementVersion = {
  id: string
  version: number
  source: string
  payload: RequirementVersionPayload
}

/** Flat, stable keys: the seven resume fields plus version provenance. */
export type ScoreConsultant = ConsultantVersionPayload & {
  version: number
  source: string
  resumeSha256: string
}

/** Flat, stable keys: the 14 REA fields plus version provenance. */
export type ScoreRequirement = RequirementVersionPayload & {
  version: number
}

/**
 * Everything one AI call needs, in one object. Deterministic and synchronous:
 * no clock, model or network enters the payload, so the same inputs always score
 * the same way and the text can be hashed or cached.
 */
export type ScorePayload = {
  schemaVersion: 1
  consultant: ScoreConsultant
  requirement: ScoreRequirement
}

export const SCORE_PAYLOAD_SCHEMA_VERSION = 1 as const

/** Pure projection. Inputs are never mutated; nulls and empty arrays are preserved. */
export function buildScorePayload(
  consultant: ScoreConsultantVersion,
  requirement: ScoreRequirementVersion,
): ScorePayload {
  return {
    schemaVersion: SCORE_PAYLOAD_SCHEMA_VERSION,
    consultant: {
      ...consultant.payload,
      skills: [...consultant.payload.skills],
      version: consultant.version,
      source: consultant.source,
      resumeSha256: consultant.resumeSha256,
    },
    requirement: {
      ...requirement.payload,
      key_requirements: [...requirement.payload.key_requirements],
      version: requirement.version,
    },
  }
}

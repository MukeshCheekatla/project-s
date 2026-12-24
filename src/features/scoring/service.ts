import { listConsultantVersionRecords } from '../candidates/server'
import { listRequirementVersionRecords } from '../requirements/server'
import type { TeamScope } from '../teams/server'
import { buildScorePayload, type ScorePayload } from './domain'

export type ScorePayloadInput = {
  candidateId: string
  requirementId: string
}

/**
 * Resolve the current consultant and requirement versions from the caller's team
 * only, then project them into one score-ready payload. Both reads are team-scoped:
 * a foreign or missing id throws before any payload is built.
 */
export async function buildScorePayloadFor(
  scope: TeamScope,
  input: ScorePayloadInput,
): Promise<ScorePayload> {
  const [[consultantVersion], [requirementVersion]] = await Promise.all([
    listConsultantVersionRecords(scope, input.candidateId),
    listRequirementVersionRecords(scope, input.requirementId),
  ])

  if (!consultantVersion) throw new Error('No consultant version for this team')
  if (!requirementVersion) throw new Error('No job version for this team')

  return buildScorePayload(consultantVersion, requirementVersion)
}

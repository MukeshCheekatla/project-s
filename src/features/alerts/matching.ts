import { matchesBooleanQuery } from '../discovery'
import { visaMatches, type JobProfile } from '../discovery'
import { parseLocation, stateCode } from '../discovery'

export type AlertCriteria = {
  query: string
  filters: Record<string, string | number | boolean>
}

/** Pure evaluation of one requirement against a saved alert. */
export function matchesAlert(job: JobProfile, alert: AlertCriteria): boolean {
  const searchable = [
    job.title,
    job.skills.join(' '),
    job.location ?? '',
    job.description ?? '',
    job.clientName ?? '',
  ]
  if (!matchesBooleanQuery(alert.query, searchable)) return false

  const filters = alert.filters
  const workMode = filters.workMode
  if (typeof workMode === 'string' && workMode !== 'any' && job.workMode !== workMode) return false

  const employmentType = filters.employmentType
  if (
    typeof employmentType === 'string' &&
    employmentType !== 'any' &&
    job.employmentType !== employmentType
  ) {
    return false
  }

  const state = filters.state
  if (typeof state === 'string' && state) {
    const code = stateCode(state)
    if (parseLocation(job.location).state !== code) return false
  }

  const city = filters.city
  if (typeof city === 'string' && city.trim() && city.trim().toLowerCase() !== 'any') {
    if (parseLocation(job.location).city.toLowerCase() !== city.trim().toLowerCase()) {
      return false
    }
  }

  const visa = filters.visa
  if (typeof visa === 'string' && visa && !visaMatches(visa, job.workAuthorization)) return false

  const experienceMin = filters.experienceMin
  if (typeof experienceMin === 'number' && (job.experienceYears ?? 0) < experienceMin) return false

  const rateMin = filters.rateMin
  if (typeof rateMin === 'number' && (job.rateUsd ?? 0) < rateMin) return false

  return true
}

import { describe, expect, it } from 'vitest'

import { evaluateEligibility, matchedSkills, type EligibilityFacts } from './domain'

const ready: EligibilityFacts = {
  candidateAvailability: 'available',
  candidateRateUsd: 90,
  candidateWorkAuthorization: 'H1B',
  requirementStatus: 'open',
  requirementEmploymentType: 'c2c',
  requirementRateUsd: 100,
  requirementWorkAuthorization: 'H1B',
  recipient: 'Acme',
  effectiveRateUsd: 90,
  hasActiveAuthorization: true,
  authorizationScope: 'submission',
  isHeld: false,
  hasOpenDuplicate: false,
}

describe('evaluateEligibility', () => {
  it('allows a C2C pair with authorization, rate and no blockers', () => {
    expect(evaluateEligibility(ready)).toEqual({
      eligible: true,
      status: 'eligible',
      reasonCodes: [],
      blockers: [],
      warnings: [],
      nextActions: ['prepare_submission_package'],
    })
  })

  it('blocks a non-C2C or closed requirement', () => {
    const result = evaluateEligibility({ ...ready, requirementEmploymentType: 'w2', requirementStatus: 'closed' })
    expect(result.eligible).toBe(false)
    expect(result.blockers).toEqual(['requirement_not_open', 'not_c2c_requirement'])
    expect(result.nextActions).toContain('use_c2c_requirement')
  })

  it('blocks unavailable consultants and visa mismatches', () => {
    const result = evaluateEligibility({
      ...ready,
      candidateAvailability: 'on_project',
      candidateWorkAuthorization: 'US Citizen',
    })
    expect(result.blockers).toContain('candidate_not_available')
    expect(result.blockers).toContain('work_authorization_mismatch')
  })

  it('requires a positive rate within the requirement budget', () => {
    expect(evaluateEligibility({ ...ready, effectiveRateUsd: null }).blockers).toContain('missing_rate')
    expect(evaluateEligibility({ ...ready, effectiveRateUsd: 120 }).blockers).toContain('rate_above_requirement')
  })

  it('marks a 40-day-stale availability as unknown, never eligible', () => {
    const now = new Date('2026-12-07T00:00:00Z')
    const stale = new Date('2026-10-26T00:00:00Z') // 42 days earlier
    const result = evaluateEligibility({ ...ready, now, availabilityConfirmedAt: stale })
    expect(result.status).toBe('unknown')
    expect(result.eligible).toBe(false)
    expect(result.reasonCodes).toContain('availability_stale')
    expect(result.nextActions).toContain('confirm_availability')
    expect(result.nextActions).not.toContain('prepare_submission_package')

    const fresh = evaluateEligibility({
      ...ready,
      now,
      availabilityConfirmedAt: new Date('2026-12-01T00:00:00Z'),
    })
    expect(fresh.status).toBe('eligible')
  })

  it('marks stale rate and work authorization as unknown too', () => {
    const now = new Date('2026-12-07T00:00:00Z')
    const stale = new Date('2026-10-01T00:00:00Z')
    const result = evaluateEligibility({
      ...ready,
      now,
      rateConfirmedAt: stale,
      workAuthorizationConfirmedAt: stale,
    })
    expect(result.status).toBe('unknown')
    expect(result.eligible).toBe(false)
    expect(result.reasonCodes).toEqual(expect.arrayContaining(['rate_stale', 'work_authorization_stale']))
    expect(result.nextActions).toContain('confirm_rate')
    expect(result.nextActions).toContain('confirm_work_authorization')
  })

  it('separates missing authorization, holds and duplicates', () => {
    const result = evaluateEligibility({
      ...ready,
      hasActiveAuthorization: false,
      isHeld: true,
      hasOpenDuplicate: true,
    })
    expect(result.blockers).toEqual(['missing_authorization', 'submission_hold', 'open_duplicate_submission'])
    expect(result.nextActions).toEqual(['record_authorization', 'resolve_submission_hold', 'resolve_open_duplicate'])
  })

  it('gates mandatory experience: below minimum fails, missing becomes unknown', () => {
    const below = evaluateEligibility({ ...ready, requiredExperienceYears: 13, candidateExperienceYears: 12 })
    expect(below.status).toBe('ineligible')
    expect(below.reasonCodes).toContain('exp_below_minimum')

    const missing = evaluateEligibility({ ...ready, requiredExperienceYears: 10, candidateExperienceYears: null })
    expect(missing.status).toBe('unknown')
    expect(missing.eligible).toBe(false)
    expect(missing.reasonCodes).toContain('exp_not_stated')
    expect(missing.nextActions).toContain('confirm_missing_details')
    expect(missing.nextActions).not.toContain('prepare_submission_package')
  })

  it('gates locality only when explicitly required', () => {
    const notLocal = evaluateEligibility({
      ...ready,
      requireLocal: true,
      requirementLocation: 'Raleigh, NC',
      candidateLocation: 'San Jose, CA',
    })
    expect(notLocal.status).toBe('ineligible')
    expect(notLocal.reasonCodes).toContain('not_local')

    const local = evaluateEligibility({
      ...ready,
      requireLocal: true,
      requirementLocation: 'Raleigh, NC',
      candidateLocation: 'Raleigh, NC',
    })
    expect(local.status).toBe('eligible')

    const unstated = evaluateEligibility({
      ...ready,
      requireLocal: true,
      requirementLocation: 'Raleigh, NC',
      candidateLocation: null,
    })
    expect(unstated.status).toBe('unknown')
    expect(unstated.reasonCodes).toContain('location_not_stated')
  })

  it('local-only is same-state: relocation does not pass, other state fails', () => {
    const relocated = evaluateEligibility({
      ...ready,
      requireLocal: true,
      requirementLocation: 'Raleigh, NC',
      candidateLocation: 'Charlotte, NC',
      candidateRelocateTo: ['NC'],
    })
    expect(relocated.status).toBe('eligible')

    const otherState = evaluateEligibility({
      ...ready,
      requireLocal: true,
      requirementLocation: 'Raleigh, NC',
      candidateLocation: 'Austin, TX',
      candidateRelocateTo: ['NC'],
    })
    expect(otherState.status).toBe('ineligible')
    expect(otherState.reasonCodes).toContain('not_local')
  })

  it('relocate-to and anywhere-US pass a non-local-only onsite/hybrid requirement', () => {
    const relocated = evaluateEligibility({
      ...ready,
      requirementWorkMode: 'hybrid',
      requirementLocation: 'Dallas, TX',
      candidateLocation: 'Phoenix, AZ',
      candidateRelocateTo: ['TX'],
    })
    expect(relocated.status).toBe('eligible')

    const anywhere = evaluateEligibility({
      ...ready,
      requirementWorkMode: 'onsite',
      requirementLocation: 'Dallas, TX',
      candidateLocation: 'Phoenix, AZ',
      candidateAnywhereUS: true,
    })
    expect(anywhere.status).toBe('eligible')
  })

  it('remote-only vs hybrid stays unknown; remote-only vs onsite fails geography', () => {
    const hybrid = evaluateEligibility({
      ...ready,
      requirementWorkMode: 'hybrid',
      requirementLocation: 'Dallas, TX',
      candidateLocation: 'Dallas, TX',
      candidateRemoteOnly: true,
    })
    expect(hybrid.status).toBe('unknown')
    expect(hybrid.reasonCodes).toContain('remote_hybrid_undecided')

    const onsite = evaluateEligibility({
      ...ready,
      requirementWorkMode: 'onsite',
      requirementLocation: 'Dallas, TX',
      candidateLocation: 'Dallas, TX',
      candidateRemoteOnly: true,
    })
    expect(onsite.status).toBe('ineligible')
    expect(onsite.reasonCodes).toContain('work_location_mismatch')
  })

  it('warns when representation consent will derive submission consent', () => {
    const result = evaluateEligibility({ ...ready, authorizationScope: 'representation', candidateRateUsd: null, effectiveRateUsd: 100 })
    expect(result.eligible).toBe(true)
    expect(result.warnings).toContain('representation_authorization_will_derive_submission_consent')
    expect(result.warnings).toContain('candidate_rate_not_stated')
  })
})

describe('matchedSkills', () => {
  it('matches a whole multi-token skill against held tokens', () => {
    expect(matchedSkills(['Java', 'Spring Boot', 'AWS'], ['java', 'spring', 'boot'])).toEqual(['Java', 'Spring Boot'])
  })
})
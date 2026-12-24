import { describe, expect, it } from 'vitest'

import {
  compensationMinRate,
  findDuplicateJobs,
  findSimilarJobs,
  jobSimilarity,
  locationCompatible,
  matchesEducation,
  matchesExperienceLevel,
  matchesJobType,
  matchesSecurityClearance,
  matchesWorkType,
  postedDays,
  rankCandidates,
  visaSearchTerms,
  scoreCandidateForJob,
  visaMatches,
  workModeCompatible,
  type ConsultantProfile,
  type JobProfile,
} from './matching'

const job: JobProfile = {
  id: 'j1',
  title: 'Senior Java Developer',
  skills: ['Java', 'Spring Boot', 'Microservices'],
  location: 'Alpharetta, GA',
  workMode: 'hybrid',
  workAuthorization: 'H1B, GC',
  experienceYears: 10,
  rateUsd: 90,
}

const consultant: ConsultantProfile = {
  id: 'c1',
  fullName: 'Ada Lovelace',
  title: 'Senior Java Developer',
  skills: ['Java', 'Spring Boot', 'Microservices', 'Kafka'],
  location: 'Atlanta, GA',
  workMode: 'hybrid',
  workAuthorization: 'H1B',
  experienceYears: 12,
  rateUsd: 80,
}

describe('matching rules', () => {
  it('scores an exact-fit consultant highly and explains why', () => {
    const result = scoreCandidateForJob(job, consultant)
    expect(result.score).toBeGreaterThanOrEqual(95)
    expect(result.gaps).toEqual([])
    expect(result.reasons.join(' ')).toContain('Skills: Java')
    expect(result.reasons.join(' ')).toContain('Rate within budget')
  })

  it('penalises missing skills, low experience, visa and rate mismatches', () => {
    const result = scoreCandidateForJob(job, {
      ...consultant,
      skills: ['Python'],
      experienceYears: 4,
      workAuthorization: 'OPT',
      location: 'Seattle, WA',
      workMode: 'onsite',
      rateUsd: 110,
    })
    expect(result.score).toBeLessThan(40)
    expect(result.gaps.length).toBe(4)
  })

  it('handles multi-valued and aliased visas', () => {
    expect(visaMatches('H1B, GC', 'GC-EAD')).toBe(true)
    expect(visaMatches('All', 'OPT')).toBe(true)
    expect(visaMatches('H1B', 'OPT')).toBe(false)
    expect(visaMatches('H1B', null)).toBe(false)
  })

  it('understands locations and work preferences', () => {
    expect(locationCompatible('Alpharetta, GA', 'Atlanta, GA')).toBe(false)
    expect(locationCompatible('Alpharetta, GA', 'GA')).toBe(true)
    expect(locationCompatible('Remote', 'Seattle, WA')).toBe(true)
    expect(workModeCompatible('remote', 'onsite')).toBe(false)
    expect(workModeCompatible('onsite', 'hybrid')).toBe(true)
  })

  it('ranks candidates deterministically', () => {
    const weaker = { ...consultant, id: 'c2', fullName: 'Grace Hopper', skills: ['Python'], rateUsd: 120 }
    const ranked = rankCandidates(job, [weaker, consultant])
    expect(ranked[0].candidate.id).toBe('c1')
    expect(ranked[1].score).toBeLessThan(ranked[0].score)
  })

  it('finds similar requirements and groups duplicates', () => {
    const nearDuplicate: JobProfile = { ...job, id: 'j2', rateUsd: 95 }
    const unrelated: JobProfile = { ...job, id: 'j3', title: 'GPU System Engineer', skills: ['CUDA'], location: 'Remote' }
    expect(jobSimilarity(job, nearDuplicate)).toBe(100)
    expect(jobSimilarity(job, unrelated)).toBeLessThan(60)
    expect(findSimilarJobs(job, [nearDuplicate, unrelated]).map((m) => m.job.id)).toEqual(['j2', 'j3'])
    const groups = findDuplicateJobs([job, nearDuplicate, unrelated])
    expect(groups).toHaveLength(1)
    expect(groups[0].matches.map((m) => m.id)).toEqual(['j2'])
  })
})
describe('jobshorn filter parity buckets', () => {
  it('maps freshness buckets to days', () => {
    expect(postedDays('24h')).toBe(1)
    expect(postedDays('3d')).toBe(3)
    expect(postedDays('5d')).toBe(5)
    expect(postedDays('15d')).toBe(15)
    expect(postedDays('any')).toBeNull()
    expect(postedDays(undefined)).toBeNull()
  })

  it('buckets experience years, passes unknown, and title-matches role levels', () => {
    expect(matchesExperienceLevel({ title: 'Java Dev', experienceYears: 1 }, 'entry')).toBe(true)
    expect(matchesExperienceLevel({ title: 'Java Dev', experienceYears: 4 }, 'mid')).toBe(true)
    expect(matchesExperienceLevel({ title: 'Java Dev', experienceYears: 1 }, 'senior')).toBe(false)
    expect(matchesExperienceLevel({ title: 'Java Dev', experienceYears: null }, 'senior')).toBe(true)
    expect(matchesExperienceLevel({ title: 'Tech Lead', experienceYears: 9 }, 'lead')).toBe(true)
    expect(matchesExperienceLevel({ title: 'Delivery Manager', experienceYears: 9 }, 'manager')).toBe(true)
    expect(matchesExperienceLevel({ title: 'Chief Technology Officer', experienceYears: 9 }, 'executive')).toBe(true)
    expect(matchesExperienceLevel({ title: 'Java Dev', experienceYears: 9 }, 'executive')).toBe(false)
  })

  it('maps work types to workMode and travel to keywords', () => {
    const remote = { ...job, workMode: 'remote' as const }
    expect(matchesWorkType(remote, 'remote')).toBe(true)
    expect(matchesWorkType(remote, 'onsite')).toBe(false)
    expect(matchesWorkType({ ...job, description: '50% travel required' }, 'travel')).toBe(true)
    expect(matchesWorkType({ ...job, description: 'Hybrid 3 days onsite' }, 'travel')).toBe(false)
  })

  it('maps structured job types and keyword-buckets the rest', () => {
    const w2 = { ...job, employmentType: 'w2' as const }
    expect(matchesJobType(w2, 'w2')).toBe(true)
    expect(matchesJobType(w2, 'c2c')).toBe(false)
    expect(matchesJobType({ ...job, description: 'Contract 1099 engagement' }, 'contract1099')).toBe(true)
    expect(matchesJobType({ ...job, title: 'Engineering Intern' }, 'internship')).toBe(true)
    expect(matchesJobType({ ...job, description: 'Part-time weekend role' }, 'parttime')).toBe(true)
  })

  it('matches education keywords on the description', () => {
    expect(matchesEducation("Bachelor's degree required", 'bachelor')).toBe(true)
    expect(matchesEducation('PhD in CS preferred', 'doctorate')).toBe(true)
    expect(matchesEducation('No degree mentioned', 'master')).toBe(false)
  })

  it('converts hourly and yearly compensation buckets to a min hourly rate', () => {
    expect(compensationMinRate('h60')).toBe(60)
    expect(compensationMinRate('y100000')).toBe(Math.round(100000 / 2080))
    expect(compensationMinRate('y24000')).toBe(Math.round(24000 / 2080))
    expect(compensationMinRate(undefined)).toBeNull()
  })

  it('matches security clearance keywords over JD text', () => {
    expect(matchesSecurityClearance('Active TS/SCI with polygraph required', 'ts-sci-polygraph')).toBe(true)
    expect(matchesSecurityClearance('Public Trust clearance', 'public-trust')).toBe(true)
    expect(matchesSecurityClearance('Secret clearance', 'q-clearance')).toBe(false)
  })

  it('expands Jobshorn visa labels to stored-alias search terms', () => {
    expect(visaSearchTerms('US Citizens')).toContain('usc')
    expect(visaSearchTerms('Green Card')).toEqual(['green card', 'gc'])
    expect(visaSearchTerms('Will Sponsor H1B')).toContain('h1b')
    expect(visaSearchTerms('H1B')).toEqual(['h1b'])
    expect(visaSearchTerms('CustomVisa')).toEqual(['CustomVisa'])
    expect(visaMatches('US Citizens', 'USC')).toBe(true)
    expect(visaMatches('Green Card', 'GC-EAD')).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'

import { buildScorePayload, type ScoreConsultantVersion, type ScoreRequirementVersion } from './domain'

const consultant: ScoreConsultantVersion = {
  id: 'cv-1',
  version: 3,
  source: 'resume-v3.pdf',
  resumeSha256: 'a'.repeat(64),
  payload: {
    skills: ['Java', 'Spring Boot'],
    location: 'Atlanta, GA',
    workAuthorization: 'H1B',
    experience: 8,
    availability: 'available',
    rate: 95,
    resumeText: 'Ada Lovelace. Java. Spring Boot. Atlanta.',
  },
}

const requirement: ScoreRequirementVersion = {
  id: 'rv-1',
  version: 2,
  source: 'https://example.test/jds/1',
  payload: {
    title: 'Senior Java Developer',
    desc: 'Java and Spring Boot in Atlanta',
    key_requirements: ['Java', 'Spring Boot'],
    loc: 'Atlanta, GA',
    city: 'Atlanta',
    state: 'GA',
    exp: '8-12',
    visas: 'H1B',
    work_pref: 'hybrid',
    rate: 100,
    contract: 'c2c',
    status: 'open',
    ts: '2026-11-30T10:00:00Z',
    source: 'https://example.test/jds/1',
  },
}

const consultantKeys = [
  'availability',
  'experience',
  'location',
  'rate',
  'resumeSha256',
  'resumeText',
  'skills',
  'source',
  'version',
  'workAuthorization',
]

const requirementKeys = [
  'city',
  'contract',
  'desc',
  'exp',
  'key_requirements',
  'loc',
  'rate',
  'source',
  'state',
  'status',
  'title',
  'ts',
  'version',
  'visas',
  'work_pref',
]

describe('buildScorePayload', () => {
  it('puts every resume and JD field in one structured object', () => {
    const payload = buildScorePayload(consultant, requirement)

    expect(Object.keys(payload).sort()).toEqual(['consultant', 'requirement', 'schemaVersion'])
    expect(payload.schemaVersion).toBe(1)
    expect(Object.keys(payload.consultant).sort()).toEqual(consultantKeys)
    expect(Object.keys(payload.requirement).sort()).toEqual(requirementKeys)
    expect(payload.consultant).toMatchObject({
      version: 3,
      source: 'resume-v3.pdf',
      resumeSha256: consultant.resumeSha256,
      skills: ['Java', 'Spring Boot'],
      location: 'Atlanta, GA',
      workAuthorization: 'H1B',
      experience: 8,
      availability: 'available',
      rate: 95,
      resumeText: consultant.payload.resumeText,
    })
    expect(payload.requirement).toMatchObject({
      title: 'Senior Java Developer',
      desc: 'Java and Spring Boot in Atlanta',
      key_requirements: ['Java', 'Spring Boot'],
      city: 'Atlanta',
      state: 'GA',
      exp: '8-12',
      visas: 'H1B',
      work_pref: 'hybrid',
      contract: 'c2c',
      ts: '2026-11-30T10:00:00Z',
      source: requirement.payload.source,
    })
  })

  it('is deterministic and synchronous: no clock, AI or network in the payload', () => {
    const first = buildScorePayload(consultant, requirement)
    const second = buildScorePayload(consultant, requirement)
    expect(JSON.stringify(first)).toBe(JSON.stringify(second))
    expect(typeof (first as unknown as Promise<unknown>).then).toBe('undefined')
    expect(JSON.stringify(first)).not.toMatch(/generatedAt|scoredAt|model|confidence/)
  })

  it('preserves null and empty values exactly and does not mutate its inputs', () => {
    const sparseConsultant: ScoreConsultantVersion = {
      ...consultant,
      payload: {
        skills: [],
        location: null,
        workAuthorization: null,
        experience: null,
        availability: 'unavailable',
        rate: null,
        resumeText: '',
      },
    }
    const sparseRequirement: ScoreRequirementVersion = {
      ...requirement,
      payload: { ...requirement.payload, desc: null, key_requirements: [], rate: null },
    }
    const consultantBefore = JSON.stringify(sparseConsultant)
    const requirementBefore = JSON.stringify(sparseRequirement)

    const payload = buildScorePayload(sparseConsultant, sparseRequirement)
    expect(payload.consultant.location).toBeNull()
    expect(payload.consultant.rate).toBeNull()
    expect(payload.requirement.desc).toBeNull()
    expect(payload.requirement.key_requirements).toEqual([])
    expect(JSON.stringify(sparseConsultant)).toBe(consultantBefore)
    expect(JSON.stringify(sparseRequirement)).toBe(requirementBefore)
  })
})

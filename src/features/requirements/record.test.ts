import { describe, expect, it } from 'vitest'

import { createRequirementSchema } from './functions'
import { buildRequirementPayload } from './service'

const validInput = {
  title: 'Senior Java Developer',
  clientId: 'client-1',
  source: 'https://example.test/jds/123',
}

const reaKeys = [
  'title',
  'desc',
  'key_requirements',
  'loc',
  'city',
  'state',
  'exp',
  'visas',
  'work_pref',
  'rate',
  'contract',
  'status',
  'ts',
  'source',
]

describe('createRequirementSchema', () => {
  it('rejects a payload without source before any write', () => {
    const parsed = createRequirementSchema.safeParse({
      title: validInput.title,
      clientId: validInput.clientId,
    })
    expect(parsed.success).toBe(false)
  })

  it('never accepts client-supplied teamId, ownerId or version', () => {
    for (const key of ['teamId', 'ownerId', 'version'] as const) {
      const parsed = createRequirementSchema.safeParse({ ...validInput, [key]: 'forged' })
      expect(parsed.success, key).toBe(false)
    }
  })

  it('accepts the optional REA fields', () => {
    const parsed = createRequirementSchema.parse({
      ...validInput,
      keyRequirements: ['Java', 'Spring'],
      city: 'Atlanta',
      state: 'GA',
      ts: '2026-11-30T10:00:00Z',
      workPref: 'hybrid',
      contract: 'c2c',
    })
    expect(parsed.keyRequirements).toEqual(['Java', 'Spring'])
    expect(parsed).not.toHaveProperty('teamId')
  })
})

describe('requirement version payload', () => {
  it('stores all 14 REA fields with snake_case keys', () => {
    const payload = buildRequirementPayload({
      ...validInput,
      description: 'Java developer with Spring Boot',
      location: 'Atlanta, GA',
      skills: ['Java'],
      workAuthorization: 'H1B',
      workMode: 'hybrid',
      experienceMin: 8,
      experienceMax: 12,
      rateUsd: 95,
      keyRequirements: ['Java', 'Spring'],
      city: 'Atlanta',
      state: 'GA',
      ts: '2026-11-30T10:00:00Z',
      workPref: 'remote',
      contract: 'c2c',
    })

    expect(Object.keys(payload).sort()).toEqual([...reaKeys].sort())
    expect(payload).toMatchObject({
      title: validInput.title,
      desc: 'Java developer with Spring Boot',
      key_requirements: ['Java', 'Spring'],
      loc: 'Atlanta, GA',
      city: 'Atlanta',
      state: 'GA',
      exp: '8-12',
      visas: 'H1B',
      work_pref: 'remote',
      rate: 95,
      contract: 'c2c',
      status: 'open',
      ts: '2026-11-30T10:00:00Z',
      source: validInput.source,
    })
  })

  it('keeps every REA key present even when the optional fields are absent', () => {
    const payload = buildRequirementPayload(validInput)
    expect(Object.keys(payload).sort()).toEqual([...reaKeys].sort())
    expect(payload.desc).toBeNull()
    expect(payload.key_requirements).toEqual([])
    expect(payload.ts).toBeNull()
  })
})

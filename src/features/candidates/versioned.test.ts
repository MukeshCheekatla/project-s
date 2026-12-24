import { describe, expect, it } from 'vitest'

import { createVersionedConsultantSchema } from './functions'
import { buildConsultantVersionPayload, type ConsultantVersionInput } from './service'

const validInput: ConsultantVersionInput = {
  benchId: 'bench-1',
  fullName: 'Jane Doe',
  title: 'Senior Java Developer',
  source: 'https://example.test/resumes/123',
  skills: ['Java', 'Spring'],
  location: 'Atlanta, GA',
  workAuthorization: 'H1B',
  experience: 8,
  availability: 'available',
  rate: 95,
  resumeText: 'Jane Doe - Java developer with 8 years of Spring experience',
}

const payloadKeys = [
  'skills',
  'location',
  'workAuthorization',
  'experience',
  'availability',
  'rate',
  'resumeText',
]

describe('createVersionedConsultantSchema', () => {
  it('rejects a payload without source before any write', () => {
    const parsed = createVersionedConsultantSchema.safeParse({
      benchId: validInput.benchId,
      fullName: validInput.fullName,
      title: validInput.title,
      resumeText: validInput.resumeText,
    })
    expect(parsed.success).toBe(false)
  })

  it('rejects an empty or whitespace-only resumeText', () => {
    for (const resumeText of ['', '   ']) {
      const parsed = createVersionedConsultantSchema.safeParse({ ...validInput, resumeText })
      expect(parsed.success, JSON.stringify(resumeText)).toBe(false)
    }
  })

  it('never accepts client-supplied teamId, ownerId or version', () => {
    for (const key of ['teamId', 'ownerId', 'version'] as const) {
      const parsed = createVersionedConsultantSchema.safeParse({ ...validInput, [key]: 'forged' })
      expect(parsed.success, key).toBe(false)
    }
  })

  it('accepts the seven versioned fields', () => {
    const parsed = createVersionedConsultantSchema.parse(validInput)
    expect(parsed.skills).toEqual(['Java', 'Spring'])
    expect(parsed.experience).toBe(8)
    expect(parsed.rate).toBe(95)
    expect(parsed).not.toHaveProperty('teamId')
  })
})

describe('consultant version payload', () => {
  it('stores exactly the seven stable camelCase keys', () => {
    const payload = buildConsultantVersionPayload(validInput)
    expect(Object.keys(payload).sort()).toEqual([...payloadKeys].sort())
    expect(payload).toEqual({
      skills: ['Java', 'Spring'],
      location: 'Atlanta, GA',
      workAuthorization: 'H1B',
      experience: 8,
      availability: 'available',
      rate: 95,
      resumeText: validInput.resumeText,
    })
  })

  it('keeps every key present when the optional fields are absent', () => {
    const payload = buildConsultantVersionPayload({
      benchId: validInput.benchId,
      fullName: validInput.fullName,
      title: validInput.title,
      source: validInput.source,
      resumeText: validInput.resumeText,
    })
    expect(Object.keys(payload).sort()).toEqual([...payloadKeys].sort())
    expect(payload.skills).toEqual([])
    expect(payload.location).toBeNull()
    expect(payload.workAuthorization).toBeNull()
    expect(payload.experience).toBeNull()
    expect(payload.rate).toBeNull()
    expect(payload.availability).toBe('available')
  })
})

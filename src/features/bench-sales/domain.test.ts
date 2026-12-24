import { describe, expect, it } from 'vitest'

import { buildHotlistEmail, buildMarketingMessage, canonicalize, isMarketable, payloadHash, scoreOpportunity } from './domain'
import { createCampaignSchema } from './deferred/campaigns'
import { hotlistSchema, upsertVendorContactSchema } from './service'

describe('canonicalize and payloadHash', () => {
  it('is stable across object key order', () => {
    expect(canonicalize({ b: 2, a: { d: 4, c: 3 } })).toBe(canonicalize({ a: { c: 3, d: 4 }, b: 2 }))
  })

  it('binds the hash to the exact payload', () => {
    const payload = { recipients: [{ contactId: 'c1', consultantId: 'x' }], subject: 'Hi' }
    const hash = payloadHash(payload)
    expect(hash).toMatch(/^[a-f0-9]{64}$/)
    expect(payloadHash(payload)).toBe(hash)
    expect(payloadHash({ ...payload, subject: 'Changed' })).not.toBe(hash)
  })
})

describe('isMarketable', () => {
  const now = new Date('2026-12-01T00:00:00Z')

  it('treats a profile with no authorization row as own bench', () => {
    expect(isMarketable({ supplyAuthorization: null, now })).toEqual({ marketable: true, reason: 'own_bench' })
  })

  it('requires an active, in-window supply authorization for partner consultants', () => {
    const base = { status: 'authorized', validFrom: null, validUntil: null }
    expect(isMarketable({ supplyAuthorization: base, now }).marketable).toBe(true)
    expect(isMarketable({ supplyAuthorization: { ...base, status: 'pending' }, now })).toEqual({ marketable: false, reason: 'authorization_not_active' })
    expect(isMarketable({ supplyAuthorization: { ...base, validFrom: new Date('2026-12-02T00:00:00Z') }, now }).reason).toBe('authorization_not_started')
    expect(isMarketable({ supplyAuthorization: { ...base, validUntil: new Date('2026-11-30T00:00:00Z') }, now }).reason).toBe('authorization_expired')
  })
})

describe('scoreOpportunity', () => {
  const consultant = { skills: ['Java', 'Spring Boot', 'AWS'], location: 'Dallas, TX', rateUsd: 80, workAuthorization: 'H1B' }

  it('explains matched skills, location and rate compatibility', () => {
    const result = scoreOpportunity({
      consultant,
      requirement: { title: 'Java developer', skills: ['Java', 'Spring Boot'], location: 'Dallas', rateUsd: 100, workAuthorization: 'H1B' },
    })
    expect(result.score).toBeGreaterThan(50)
    expect(result.matchedSkills).toEqual(['java', 'spring boot'])
    expect(result.reasons).toContain('location match')
    expect(result.rateCompatible).toBe(true)
  })

  it('marks a rate above the requirement as incompatible', () => {
    const result = scoreOpportunity({
      consultant,
      requirement: { title: 'Java', skills: [], location: 'Remote', rateUsd: 60, workAuthorization: null },
    })
    expect(result.rateCompatible).toBe(false)
    expect(result.reasons).toContain('rate above the job')
  })
})

describe('buildMarketingMessage', () => {
  it('uses only recorded facts, never inventing authorization or verification', () => {
    const message = buildMarketingMessage({
      contactFirstName: 'Jane',
      consultantName: 'Ada Lovelace',
      consultantTitle: 'Java Developer',
      skills: ['Java'],
      location: 'Dallas, TX',
      rateUsd: 90,
      requirementTitle: 'Java Developer',
      requirementLocation: 'Dallas',
    })
    expect(message.subject).toContain('Java Developer')
    expect(message.body).toContain('Ada Lovelace')
    expect(message.body).toContain('$90/hr')
    expect(message.body).not.toMatch(/verified|authorized/i)
  })
})

describe('strict tool/service schemas', () => {
  it('rejects client-supplied teamId, ownerId and role on every mutation', () => {
    const base = { name: 'Campaign', consultantIds: ['c1'], contactIds: ['k1'] }
    expect(() => createCampaignSchema.parse({ ...base, teamId: 'evil' })).toThrow()
    expect(() => createCampaignSchema.parse({ ...base, ownerId: 'evil' })).toThrow()
    expect(() => createCampaignSchema.parse({ ...base, role: 'operator' })).toThrow()
    expect(() => upsertVendorContactSchema.parse({ firstName: 'Jane', teamId: 'evil' })).toThrow()
    expect(() => hotlistSchema.parse({ q: '', teamId: 'evil' })).toThrow()
  })
})
describe('buildHotlistEmail', () => {
  it('lists every available consultant in one message with recorded facts only', () => {
    const email = buildHotlistEmail({
      consultants: [
        { fullName: 'Ada Lovelace', title: 'Java Developer', skills: ['Java', 'Spring'], location: 'Dallas, TX', rateUsd: 90 },
        { fullName: 'Alan Turing', title: 'React Developer', skills: ['React'], location: null, rateUsd: null },
      ],
    })
    expect(email.subject).toContain('2 consultants')
    expect(email.body).toContain('Ada Lovelace')
    expect(email.body).toContain('Alan Turing')
    expect(email.body).toContain('rate on request')
    expect(email.body).not.toMatch(/verified|authorized/i)
  })
})

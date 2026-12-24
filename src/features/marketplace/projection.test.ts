import { describe, expect, it } from 'vitest'

import { MarketplaceError } from './errors'
import {
  MARKETPLACE_ERROR_MESSAGES,
  marketplaceErrorMessage,
  toPublicMatch,
} from './projection'
import type { RequirementMatch } from './service'

const row: RequirementMatch = {
  id: 'req-1',
  title: 'Senior Java Developer',
  skills: ['Java', 'Spring Boot'],
  location: 'Dallas, TX',
  workMode: 'hybrid',
  workAuthorization: 'H1B',
  experienceYears: 8,
  rateUsd: 95,
  description: 'Build services',
  employmentType: 'c2c',
  clientName: 'Acme Secret Client',
  companyName: 'Secret Staffing',
  expiresAt: new Date('2026-12-31T00:00:00.000Z'),
  match: { score: 88, reasons: ['Skills: Java'], gaps: ['Missing skills: Kafka'] },
}

const PUBLIC_MATCH_KEYS = [
  'id',
  'title',
  'skills',
  'location',
  'workMode',
  'employmentType',
  'rateUsd',
  'experienceYears',
  'expiresAt',
  'description',
  'match',
]

describe('toPublicMatch', () => {
  it('returns exactly the allowlisted keys', () => {
    expect(Object.keys(toPublicMatch(row)).sort()).toEqual([...PUBLIC_MATCH_KEYS].sort())
  })

  it('never serializes client, company or work authorization', () => {
    const serialized = JSON.stringify(toPublicMatch(row))
    for (const secret of ['Acme Secret Client', 'Secret Staffing', 'H1B']) {
      expect(serialized).not.toContain(secret)
    }
    expect(toPublicMatch(row).expiresAt).toBe('2026-12-31T00:00:00.000Z')
  })

  it('keeps a null match for unranked rows', () => {
    expect(toPublicMatch({ ...row, match: null }).match).toBeNull()
  })
})

describe('marketplace error copy', () => {
  it('maps a coded error to fixed copy that never echoes the client name', () => {
    const error = new MarketplaceError(
      'authorization_missing',
      'No active authorization for Acme Secret Client at this rate',
    )
    const message = marketplaceErrorMessage(error)
    expect(message).toBe(MARKETPLACE_ERROR_MESSAGES.authorization_missing)
    expect(message).not.toContain('Acme')
  })

  it('treats an unexpected error as unknown and hides its message', () => {
    const message = marketplaceErrorMessage(new Error('Acme Secret Client exploded'))
    expect(message).toBe(MARKETPLACE_ERROR_MESSAGES.unknown)
    expect(message).not.toContain('Acme')
  })
})

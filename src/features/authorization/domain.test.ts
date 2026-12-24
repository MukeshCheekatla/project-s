import { describe, expect, it } from 'vitest'

import {
  AUTHORIZATION_EXPIRING_SOON_DAYS,
  consentCoversSubmission,
  daysUntilExpiry,
  hasActiveAuthorization,
  isActiveAt,
  isExpiringSoon,
  rateAmountAt,
  validRateAt,
  type AuthorizationRecord,
} from './domain'

const at = new Date('2026-12-01T10:00:00.000Z')

function record(patch: Partial<AuthorizationRecord> = {}): AuthorizationRecord {
  return {
    scope: 'submission',
    clientName: 'Acme Vendor',
    rateUsd: 95,
    validFrom: new Date('2026-11-01T00:00:00.000Z'),
    validUntil: null,
    revokedAt: null,
    ...patch,
  }
}

describe('isActiveAt', () => {
  it('honours start, end and revocation', () => {
    expect(isActiveAt(record(), at)).toBe(true)
    expect(isActiveAt(record({ validFrom: new Date('2026-12-02T00:00:00.000Z') }), at)).toBe(false)
    expect(isActiveAt(record({ validUntil: new Date('2026-11-30T00:00:00.000Z') }), at)).toBe(false)
    expect(isActiveAt(record({ revokedAt: new Date('2026-11-20T00:00:00.000Z') }), at)).toBe(false)
  })
})

describe('consentCoversSubmission', () => {
  it('requires submission scope, the same client and the named rate', () => {
    expect(consentCoversSubmission(record(), { clientName: 'acme vendor', rateUsd: 95, at })).toBe(true)
    expect(consentCoversSubmission(record({ scope: 'representation' }), { clientName: 'Acme Vendor', rateUsd: 95, at })).toBe(false)
    expect(consentCoversSubmission(record({ clientName: 'Other' }), { clientName: 'Acme Vendor', rateUsd: 95, at })).toBe(false)
    expect(consentCoversSubmission(record({ rateUsd: 90 }), { clientName: 'Acme Vendor', rateUsd: 95, at })).toBe(false)
  })

  it('accepts any rate when the authorization leaves it open', () => {
    expect(consentCoversSubmission(record({ rateUsd: null }), { clientName: 'Acme Vendor', rateUsd: 120, at })).toBe(true)
  })
})

describe('hasActiveAuthorization', () => {
  it('accepts a representation authorization as the prerequisite', () => {
    expect(
      hasActiveAuthorization([record({ scope: 'representation', rateUsd: null })], {
        clientName: 'Acme Vendor',
        rateUsd: 95,
        at,
      }),
    ).toBe(true)
  })

  it('rejects every inactive or mismatched record', () => {
    const records = [
      record({ revokedAt: new Date('2026-11-02T00:00:00.000Z') }),
      record({ clientName: 'Other' }),
      record({ validFrom: new Date('2026-12-03T00:00:00.000Z') }),
    ]
    expect(hasActiveAuthorization(records, { clientName: 'Acme Vendor', rateUsd: 95, at })).toBe(false)
    expect(hasActiveAuthorization([], { clientName: 'Acme Vendor', rateUsd: 95, at })).toBe(false)
  })
})

describe('validRateAt', () => {
  const rates = [
    { amount: 80, effectiveFrom: new Date('2026-10-01T00:00:00.000Z'), effectiveUntil: new Date('2026-11-15T00:00:00.000Z') },
    { amount: 90, effectiveFrom: new Date('2026-11-15T00:00:00.000Z'), effectiveUntil: null },
    { amount: 120, effectiveFrom: new Date('2026-12-15T00:00:00.000Z'), effectiveUntil: null },
  ]

  it('returns the latest rate in force at an instant', () => {
    expect(validRateAt(rates, at)?.amount).toBe(90)
    expect(validRateAt(rates, new Date('2026-10-15T00:00:00.000Z'))?.amount).toBe(80)
    expect(validRateAt(rates, new Date('2026-12-20T00:00:00.000Z'))?.amount).toBe(120)
  })

  it('returns null before the first confirmation', () => {
    expect(validRateAt(rates, new Date('2026-09-01T00:00:00.000Z'))).toBeNull()
    expect(rateAmountAt(rates, at)).toBe(90)
  })

  it('does not mutate the caller array', () => {
    const copy = [...rates]
    validRateAt(copy, at)
    expect(copy).toEqual(rates)
  })
})

describe('isExpiringSoon / daysUntilExpiry', () => {
  const DAY = 24 * 60 * 60 * 1000
  const inDays = (days: number) => new Date(at.getTime() + days * DAY)

  it('defaults to a 30-day warning window', () => {
    expect(AUTHORIZATION_EXPIRING_SOON_DAYS).toBe(30)
    expect(isExpiringSoon(record({ validUntil: inDays(30) }), at)).toBe(true)
    expect(isExpiringSoon(record({ validUntil: inDays(31) }), at)).toBe(false)
  })

  it('treats expiry exactly at the instant as expiring now (still active, 0 days)', () => {
    const expiringNow = record({ validUntil: at })
    expect(isExpiringSoon(expiringNow, at)).toBe(true)
    expect(daysUntilExpiry(expiringNow, at)).toBe(0)
  })

  it('never flags no-end-date, revoked, not-yet-started or already-expired records', () => {
    expect(isExpiringSoon(record({ validUntil: null }), at)).toBe(false)
    expect(isExpiringSoon(record({ validUntil: inDays(3), revokedAt: at }), at)).toBe(false)
    expect(isExpiringSoon(record({ validUntil: inDays(40), validFrom: inDays(10) }), at)).toBe(false)
    expect(isExpiringSoon(record({ validUntil: inDays(-1) }), at)).toBe(false)
  })

  it('honours a custom window and reports whole days remaining', () => {
    const soon = record({ validUntil: inDays(7) })
    expect(isExpiringSoon(soon, at, 6)).toBe(false)
    expect(isExpiringSoon(soon, at, 7)).toBe(true)
    expect(daysUntilExpiry(soon, at)).toBe(7)
    expect(daysUntilExpiry(record({ validUntil: null }), at)).toBeNull()
  })
})

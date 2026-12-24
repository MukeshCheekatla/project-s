import { describe, expect, it } from 'vitest'

import { holdApplies, holdExpiresAt, HOLD_DAYS, proofKeyFor } from './proof'

describe('consent proof rules', () => {
  it('holds for 90 days from the first consent', () => {
    const at = new Date('2026-01-01T00:00:00.000Z')
    expect(HOLD_DAYS).toBe(90)
    expect(holdExpiresAt(at).toISOString()).toBe('2026-04-01T00:00:00.000Z')
    expect(holdApplies(at, new Date('2026-03-31T00:00:00.000Z'))).toBe(true)
    expect(holdApplies(at, new Date('2026-04-01T00:00:00.000Z'))).toBe(false)
    expect(holdApplies(at, new Date('2025-12-31T00:00:00.000Z'))).toBe(false)
  })

  it('produces a stable, content-sensitive proof key', async () => {
    const parts = {
      identityKey: 'email:ada@example.com',
      clientName: 'Acme',
      requirementKey: null,
      rateUsd: 90,
      scope: 'submission' as const,
      validFrom: new Date('2026-11-01T00:00:00.000Z'),
      sourceLabel: 'Acme Bench',
    }
    const first = await proofKeyFor(parts)
    expect(first).toBe(await proofKeyFor({ ...parts, clientName: ' acme ' }))
    expect(first).not.toBe(await proofKeyFor({ ...parts, rateUsd: 91 }))
  })
})

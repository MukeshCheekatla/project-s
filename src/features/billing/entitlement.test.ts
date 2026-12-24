import { describe, expect, it } from 'vitest'

import { resolveEntitlement, trialEndsAtFor, TRIAL_DAYS } from './index'

const now = new Date('2026-12-12T00:00:00.000Z')
const inTwoDays = new Date('2026-12-14T00:00:00.000Z')
const twoDaysAgo = new Date('2026-12-10T00:00:00.000Z')

describe('trialEndsAtFor', () => {
  it('adds the trial window to team creation', () => {
    const created = new Date('2026-12-01T00:00:00.000Z')
    expect(trialEndsAtFor(created).getTime() - created.getTime()).toBe(
      TRIAL_DAYS * 24 * 60 * 60 * 1000,
    )
  })
})

describe('resolveEntitlement', () => {
  it('grants full access on an active subscription', () => {
    expect(
      resolveEntitlement({ status: 'active', trialEndsAt: null, currentPeriodEnd: null, now }),
    ).toEqual({ access: 'full', reason: 'active' })
  })

  it('grants trial access before trial end and read-only after', () => {
    expect(
      resolveEntitlement({ status: null, trialEndsAt: inTwoDays, currentPeriodEnd: null, now }),
    ).toEqual({ access: 'full', reason: 'trial' })
    expect(
      resolveEntitlement({ status: null, trialEndsAt: twoDaysAgo, currentPeriodEnd: null, now }),
    ).toEqual({ access: 'read_only', reason: 'trial_expired' })
  })

  it('keeps past_due teams writable until the paid period ends', () => {
    expect(
      resolveEntitlement({ status: 'past_due', trialEndsAt: null, currentPeriodEnd: inTwoDays, now }),
    ).toEqual({ access: 'full', reason: 'past_due_grace' })
    expect(
      resolveEntitlement({ status: 'past_due', trialEndsAt: null, currentPeriodEnd: twoDaysAgo, now }),
    ).toEqual({ access: 'read_only', reason: 'period_ended' })
  })

  it('locks revoked and never-subscribed teams past trial', () => {
    expect(
      resolveEntitlement({ status: 'revoked', trialEndsAt: twoDaysAgo, currentPeriodEnd: inTwoDays, now }),
    ).toEqual({ access: 'read_only', reason: 'no_subscription' })
    // Revocation wins even inside a leftover trial window.
    expect(
      resolveEntitlement({ status: 'revoked', trialEndsAt: inTwoDays, currentPeriodEnd: null, now }),
    ).toEqual({ access: 'read_only', reason: 'no_subscription' })
    expect(
      resolveEntitlement({ status: 'canceled', trialEndsAt: null, currentPeriodEnd: null, now }),
    ).toEqual({ access: 'read_only', reason: 'no_subscription' })
  })

  it('grants the free tier to small teams past trial, and only to small teams', () => {
    // Trial expired with 5 members (and with 0) -> free tier full access.
    expect(
      resolveEntitlement({ status: null, trialEndsAt: twoDaysAgo, currentPeriodEnd: null, memberCount: 5, now }),
    ).toEqual({ access: 'full', reason: 'free_tier' })
    expect(
      resolveEntitlement({ status: null, trialEndsAt: twoDaysAgo, currentPeriodEnd: null, memberCount: 0, now }),
    ).toEqual({ access: 'full', reason: 'free_tier' })
    // Period ended with 5 members -> free tier as well.
    expect(
      resolveEntitlement({ status: 'past_due', trialEndsAt: null, currentPeriodEnd: twoDaysAgo, memberCount: 5, now }),
    ).toEqual({ access: 'full', reason: 'free_tier' })
    // 6 members -> read-only with the previous reason preserved.
    expect(
      resolveEntitlement({ status: null, trialEndsAt: twoDaysAgo, currentPeriodEnd: null, memberCount: 6, now }),
    ).toEqual({ access: 'read_only', reason: 'trial_expired' })
    // Legacy callers without memberCount keep prior behavior exactly.
    expect(
      resolveEntitlement({ status: null, trialEndsAt: twoDaysAgo, currentPeriodEnd: null, now }),
    ).toEqual({ access: 'read_only', reason: 'trial_expired' })
  })

  it('never lets the free tier downgrade paid or trial access', () => {
    expect(
      resolveEntitlement({ status: 'active', trialEndsAt: null, currentPeriodEnd: null, memberCount: 100, now }),
    ).toEqual({ access: 'full', reason: 'active' })
    expect(
      resolveEntitlement({ status: null, trialEndsAt: inTwoDays, currentPeriodEnd: null, memberCount: 100, now }),
    ).toEqual({ access: 'full', reason: 'trial' })
    expect(
      resolveEntitlement({ status: 'past_due', trialEndsAt: null, currentPeriodEnd: inTwoDays, memberCount: 100, now }),
    ).toEqual({ access: 'full', reason: 'past_due_grace' })
  })

  it('keeps revoked subscriptions locked even for small teams', () => {
    expect(
      resolveEntitlement({ status: 'revoked', trialEndsAt: twoDaysAgo, currentPeriodEnd: null, memberCount: 3, now }),
    ).toEqual({ access: 'read_only', reason: 'no_subscription' })
  })
})
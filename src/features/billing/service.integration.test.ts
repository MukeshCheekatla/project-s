import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { db } from '../../db'
import { billingWebhookEvent, team, teamBilling, teamMember, user } from '../../db/schema'
import { sendEmail } from '../../lib/email'
import type { TeamScope } from '../teams/server'
import {
  assertTeamCanWrite,
  createBillingCheckoutRecord,
  getBillingOverviewRecord,
  recordPolarWebhookEvent,
  sendTrialEndingReminders,
  sendTrialExpiredReminders,
} from './service'

vi.mock('../../lib/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/email')>()
  return { ...actual, sendEmail: vi.fn(async () => ({ sent: true }) as const) }
})

const sendEmailMock = vi.mocked(sendEmail)

const userId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const webhookId = 'wh-test-' + crypto.randomUUID()
const revokedWebhookId = 'wh-test-' + crypto.randomUUID()
const adminScope: TeamScope = { teamId, userId, role: 'admin' }
const recruiterScope: TeamScope = { teamId, userId, role: 'member' }

const activeSubscription = {
  teamId,
  polarCustomerId: 'cus_test_1',
  polarSubscriptionId: 'sub_test_1',
  polarProductId: 'prod_test_1',
  status: 'active' as const,
  seats: 2,
  currentPeriodEnd: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
  cancelAtPeriodEnd: false,
  trialEndsAt: null,
}

beforeAll(async () => {
  await db.insert(user).values({ id: userId, name: 'Billing Owner', email: 'billing-' + userId + '@example.test' })
  await db.insert(team).values({ id: teamId, name: 'Billing team', createdById: userId })
  await db.insert(teamMember).values({ teamId, userId, role: 'admin', isDefault: true })
})

afterAll(async () => {
  await db.delete(billingWebhookEvent).where(eq(billingWebhookEvent.webhookId, webhookId))
  await db.delete(billingWebhookEvent).where(eq(billingWebhookEvent.webhookId, revokedWebhookId))
  await db.delete(user).where(eq(user.id, userId))
  await db.delete(team).where(eq(team.id, teamId))
})

describe('billing overview, checkout guard and webhook sync', () => {
  it('starts on the card-less trial counted from team creation', async () => {
    const overview = await getBillingOverviewRecord(adminScope)
    expect(overview.status).toBeNull()
    expect(overview.memberCount).toBe(1)
    expect(overview.entitlement).toEqual({ access: 'full', reason: 'trial' })
    expect(overview.trialEndsAt).not.toBeNull()
    expect(overview.trialEndsAt!.getTime()).toBeGreaterThan(Date.now())
    expect(overview.seats).toBe(0)
    expect(overview.seatsExceeded).toBe(false)
    expect(overview.extraMembers).toBe(0)
  })

  it('rejects checkout for non-admins before any Polar call', async () => {
    await expect(createBillingCheckoutRecord(recruiterScope, 'monthly')).rejects.toThrow(/admin/)
  })

  it('applies a subscription webhook once and dedupes redelivery', async () => {
    const first = await recordPolarWebhookEvent({
      webhookId,
      eventType: 'subscription.created',
      payload: { type: 'subscription.created' },
      subscription: activeSubscription,
    })
    expect(first).toEqual({ duplicate: false })

    const second = await recordPolarWebhookEvent({
      webhookId,
      eventType: 'subscription.created',
      payload: { type: 'subscription.created' },
      subscription: activeSubscription,
    })
    expect(second).toEqual({ duplicate: true })

    const overview = await getBillingOverviewRecord(adminScope)
    expect(overview.status).toBe('active')
    expect(overview.seats).toBe(2)
    expect(overview.hasSubscription).toBe(true)
    expect(overview.entitlement).toEqual({ access: 'full', reason: 'active' })
    await expect(assertTeamCanWrite(adminScope)).resolves.toBeUndefined()
  })

  it('flags seat overage once members exceed purchased seats', async () => {
    const extraIds = [crypto.randomUUID(), crypto.randomUUID()]
    for (const [index, extraId] of extraIds.entries()) {
      await db.insert(user).values({ id: extraId, name: 'Extra Member ' + index, email: 'extra-' + extraId + '@example.test' })
      await db.insert(teamMember).values({ teamId, userId: extraId, role: 'member', isDefault: false })
    }

    const overview = await getBillingOverviewRecord(adminScope)
    expect(overview.memberCount).toBe(3)
    expect(overview.seats).toBe(2)
    expect(overview.seatsExceeded).toBe(true)
    expect(overview.extraMembers).toBe(1)
  })

  it('locks the team read-only after revocation', async () => {
    await recordPolarWebhookEvent({
      webhookId: revokedWebhookId,
      eventType: 'subscription.revoked',
      payload: { type: 'subscription.revoked' },
      subscription: { ...activeSubscription, status: 'revoked' },
    })
    const overview = await getBillingOverviewRecord(adminScope)
    expect(overview.status).toBe('revoked')
    expect(overview.entitlement.access).toBe('read_only')
    await expect(assertTeamCanWrite(adminScope)).rejects.toThrow(/read-only/)
  })

  it('keeps a trial-expired team writable on the free tier up to 5 members, then locks at 6', async () => {
    const freeOwnerId = crypto.randomUUID()
    const freeTeamId = crypto.randomUUID()
    const freeScope: TeamScope = { teamId: freeTeamId, userId: freeOwnerId, role: 'admin' }
    const extraIds: string[] = []
    const addExtraMember = async () => {
      const id = crypto.randomUUID()
      extraIds.push(id)
      await db.insert(user).values({ id, name: 'Free Member', email: 'free-' + id + '@example.test' })
      await db.insert(teamMember).values({ teamId: freeTeamId, userId: id, role: 'member', isDefault: false })
    }

    try {
      await db.insert(user).values({ id: freeOwnerId, name: 'Free Owner', email: 'free-' + freeOwnerId + '@example.test' })
      await db.insert(team).values({
        id: freeTeamId,
        name: 'Free tier team',
        createdById: freeOwnerId,
        createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      })
      await db.insert(teamMember).values({ teamId: freeTeamId, userId: freeOwnerId, role: 'admin', isDefault: true })

      await addExtraMember()
      await addExtraMember()
      let overview = await getBillingOverviewRecord(freeScope)
      expect(overview.memberCount).toBe(3)
      expect(overview.entitlement).toEqual({ access: 'full', reason: 'free_tier' })
      await expect(assertTeamCanWrite(freeScope)).resolves.toBeUndefined()

      await addExtraMember()
      await addExtraMember()
      overview = await getBillingOverviewRecord(freeScope)
      expect(overview.memberCount).toBe(5)
      expect(overview.entitlement).toEqual({ access: 'full', reason: 'free_tier' })
      await expect(assertTeamCanWrite(freeScope)).resolves.toBeUndefined()

      await addExtraMember()
      overview = await getBillingOverviewRecord(freeScope)
      expect(overview.memberCount).toBe(6)
      expect(overview.entitlement).toEqual({ access: 'read_only', reason: 'trial_expired' })
      await expect(assertTeamCanWrite(freeScope)).rejects.toThrow(/read-only/)
    } finally {
      await db.delete(team).where(eq(team.id, freeTeamId))
      await db.delete(user).where(eq(user.id, freeOwnerId))
      for (const id of extraIds) await db.delete(user).where(eq(user.id, id))
    }
  })
})

describe('trial ending reminders', () => {
  const now = new Date()
  const dayMs = 24 * 60 * 60 * 1000
  const trialEndsIn3d = new Date(now.getTime() + 3 * dayMs)
  const cleanupTeams: Array<{ teamId: string; userIds: string[] }> = []

  async function seedTeam(opts: { trialEndsAt: Date; members: number; subscribed?: boolean }) {
    const ownerId = crypto.randomUUID()
    const ownerEmail = 'reminder-owner-' + ownerId + '@example.test'
    const teamId = crypto.randomUUID()
    const userIds = [ownerId]
    await db.insert(user).values({ id: ownerId, name: 'Reminder Owner', email: ownerEmail })
    await db.insert(team).values({
      id: teamId,
      name: 'Reminder team',
      createdById: ownerId,
      createdAt: new Date(opts.trialEndsAt.getTime() - 14 * dayMs),
    })
    await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'owner', isDefault: true })
    for (let i = 1; i < opts.members; i++) {
      const memberId = crypto.randomUUID()
      userIds.push(memberId)
      await db
        .insert(user)
        .values({ id: memberId, name: 'Reminder Member ' + i, email: 'reminder-member-' + memberId + '@example.test' })
      await db.insert(teamMember).values({ teamId, userId: memberId, role: 'member', isDefault: false })
    }
    if (opts.subscribed) {
      await db.insert(teamBilling).values({
        id: crypto.randomUUID(),
        teamId,
        status: 'active',
        seats: 2,
        trialEndsAt: opts.trialEndsAt,
        currentPeriodEnd: new Date(now.getTime() + 30 * dayMs),
        polarSubscriptionId: 'sub_reminder_' + teamId,
      })
    }
    cleanupTeams.push({ teamId, userIds })
    return { teamId, ownerEmail }
  }

  const callsTo = (email: string) => sendEmailMock.mock.calls.filter((c) => c[0].to === email)

  beforeEach(() => {
    sendEmailMock.mockClear()
  })

  afterAll(async () => {
    for (const { teamId, userIds } of cleanupTeams) {
      await db.delete(team).where(eq(team.id, teamId))
      for (const id of userIds) await db.delete(user).where(eq(user.id, id))
    }
  })

  it('emails the owner once when the trial ends in 3 days', async () => {
    const { ownerEmail } = await seedTeam({ trialEndsAt: trialEndsIn3d, members: 1 })
    const first = await sendTrialEndingReminders(now)
    expect(first.sent).toBeGreaterThanOrEqual(1)
    expect(callsTo(ownerEmail)).toHaveLength(1)
    const input = callsTo(ownerEmail)[0]![0]
    expect(input.subject).toContain('trial ends')
    expect(input.text).toContain('/billing')
    expect(input.text).toContain('keep full access free')

    const second = await sendTrialEndingReminders(now)
    expect(callsTo(ownerEmail)).toHaveLength(1)
    expect(second.sent).toBeLessThanOrEqual(first.sent)
  })

  it('skips subscribed teams whose trial end falls in the window', async () => {
    const { ownerEmail } = await seedTeam({ trialEndsAt: trialEndsIn3d, members: 1, subscribed: true })
    await sendTrialEndingReminders(now)
    expect(callsTo(ownerEmail)).toHaveLength(0)
  })

  it('does not email teams whose trial ends outside the window', async () => {
    const { ownerEmail } = await seedTeam({
      trialEndsAt: new Date(now.getTime() + 10 * dayMs),
      members: 1,
    })
    await sendTrialEndingReminders(now)
    expect(callsTo(ownerEmail)).toHaveLength(0)
  })

  it('omits the free-tier note for teams over 5 members', async () => {
    const { ownerEmail } = await seedTeam({ trialEndsAt: trialEndsIn3d, members: 6 })
    await sendTrialEndingReminders(now)
    const calls = callsTo(ownerEmail)
    expect(calls).toHaveLength(1)
    expect(calls[0]![0].text).not.toContain('keep full access free')
    expect(calls[0]![0].text).toContain('/billing')
  })
})

describe('trial expired reminders', () => {
  const now = new Date()
  const dayMs = 24 * 60 * 60 * 1000
  const trialEnded2dAgo = new Date(now.getTime() - 2 * dayMs)
  const cleanupTeams: Array<{ teamId: string; userIds: string[] }> = []

  async function seedExpiredTeam(opts: { members: number; billingStatus?: 'active' | 'revoked' }) {
    const ownerId = crypto.randomUUID()
    const ownerEmail = 'expired-owner-' + ownerId + '@example.test'
    const teamId = crypto.randomUUID()
    const userIds = [ownerId]
    await db.insert(user).values({ id: ownerId, name: 'Expired Owner', email: ownerEmail })
    await db.insert(team).values({
      id: teamId,
      name: 'Expired team',
      createdById: ownerId,
      createdAt: new Date(trialEnded2dAgo.getTime() - 14 * dayMs),
    })
    await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'owner', isDefault: true })
    for (let i = 1; i < opts.members; i++) {
      const memberId = crypto.randomUUID()
      userIds.push(memberId)
      await db
        .insert(user)
        .values({ id: memberId, name: 'Expired Member ' + i, email: 'expired-member-' + memberId + '@example.test' })
      await db.insert(teamMember).values({ teamId, userId: memberId, role: 'member', isDefault: false })
    }
    if (opts.billingStatus) {
      await db.insert(teamBilling).values({
        id: crypto.randomUUID(),
        teamId,
        status: opts.billingStatus,
        seats: 2,
        trialEndsAt: trialEnded2dAgo,
        currentPeriodEnd: new Date(now.getTime() + 30 * dayMs),
        polarSubscriptionId: 'sub_expired_' + teamId,
      })
    }
    cleanupTeams.push({ teamId, userIds })
    return { teamId, ownerEmail }
  }

  const callsTo = (email: string) => sendEmailMock.mock.calls.filter((c) => c[0].to === email)

  beforeEach(() => {
    sendEmailMock.mockClear()
  })

  afterAll(async () => {
    for (const { teamId, userIds } of cleanupTeams) {
      await db.delete(team).where(eq(team.id, teamId))
      for (const id of userIds) await db.delete(user).where(eq(user.id, id))
    }
  })

  it('emails the owner of an expired over-limit team once', async () => {
    const { ownerEmail } = await seedExpiredTeam({ members: 6 })
    const first = await sendTrialExpiredReminders(now)
    expect(first.sent).toBeGreaterThanOrEqual(1)
    expect(callsTo(ownerEmail)).toHaveLength(1)
    const input = callsTo(ownerEmail)[0]![0]
    expect(input.subject).toBe('Your Project S workspace is read-only')
    expect(input.text).toContain('ended on')
    expect(input.text).toContain('/billing')
    expect(input.text).toContain('keeps full access free')
    await sendTrialExpiredReminders(now)
    expect(callsTo(ownerEmail)).toHaveLength(1)
  })

  it('skips expired teams at or under the free limit', async () => {
    const { ownerEmail } = await seedExpiredTeam({ members: 5 })
    await sendTrialExpiredReminders(now)
    expect(callsTo(ownerEmail)).toHaveLength(0)
  })

  it('skips revoked teams', async () => {
    const { ownerEmail } = await seedExpiredTeam({ members: 6, billingStatus: 'revoked' })
    await sendTrialExpiredReminders(now)
    expect(callsTo(ownerEmail)).toHaveLength(0)
  })

  it('skips subscribed teams', async () => {
    const { ownerEmail } = await seedExpiredTeam({ members: 6, billingStatus: 'active' })
    await sendTrialExpiredReminders(now)
    expect(callsTo(ownerEmail)).toHaveLength(0)
  })
})
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { db } from '../../db'
import { alertSubscription, client, metricEvent, notification, provenanceEvent, requirement, team, teamMember, user } from '../../db/schema'
import { getJobRecord } from '../discovery/server'
import { countMetricsByDay, listMetricRecords, recordMetricEvents } from '../observability/server'
import type { TeamScope } from '../teams/server'
import {
  createAlertRecord,
  dispatchAlertsForRequirement,
  hasUnreadRecords,
  listAlertRecords,
  listNotificationRecords,
  markAllNotificationsReadRecord,
  markNotificationReadRecord,
  previewAlertMatchesRecord,
  setAllAlertsActiveRecord,
  setAlertActiveRecord,
  updateAlertRecord,
} from './service'

const userId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const clientId = crypto.randomUUID()
const requirementId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values({ id: userId, name: 'Alert Owner', email: 'alert-' + userId + '@example.test' })
  await db.insert(team).values({ id: teamId, name: 'Alerts team', createdById: userId })
  await db.insert(teamMember).values({ teamId, userId, role: 'admin', isDefault: true })
  await db.insert(client).values({ id: clientId, teamId, createdById: userId, name: 'Alert Client', kind: 'client' })
  await db.insert(requirement).values({
    id: requirementId,
    teamId,
    createdById: userId,
    clientId,
    title: 'Senior Java Developer',
    skills: ['Java', 'Spring Boot'],
    location: 'Austin, TX',
    workMode: 'remote',
    workAuthorization: 'H1B',
    experienceMin: 8,
    rateUsd: 95,
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, userId))
  await db.delete(team).where(eq(team.id, teamId))
})

describe('alerts, notifications and metrics', () => {
  it('creates, lists, deactivates and deletes an alert', async () => {
    const created = await createAlertRecord(scope, { name: 'Java remote', query: 'java AND remote', filters: { state: 'TX', workMode: 'remote' } })
    expect(created.active).toBe(true)
    expect((await listAlertRecords(scope)).map((alert) => alert.id)).toContain(created.id)
    expect((await setAlertActiveRecord(scope, created.id, false)).active).toBe(false)
    await createAlertRecord(scope, { name: 'Java rate', query: 'java', filters: { rateMin: 90 } })
    const active = await listAlertRecords(scope)
    expect(active.find((alert) => alert.name === 'Java rate')?.active).toBe(true)
    await db.delete(alertSubscription).where(eq(alertSubscription.teamId, teamId))
  })

  it('dispatches matching alerts idempotently and tracks read state', async () => {
    const alert = await createAlertRecord(scope, { name: 'TX Java', query: 'java AND spring*', filters: { state: 'TX', visa: 'H1B' } })
    await createAlertRecord(scope, { name: 'Python only', query: 'python', filters: {} })
    const job = await getJobRecord(scope, requirementId)
    expect(job).not.toBeNull()

    const first = await dispatchAlertsForRequirement(scope, job!)
    expect(first).toHaveLength(1)
    expect(first[0].alertId).toBe(alert.id)

    const second = await dispatchAlertsForRequirement(scope, job!)
    expect(second).toHaveLength(0)
    expect(await hasUnreadRecords(scope)).toBe(true)

    const page = await listNotificationRecords(scope, 10)
    expect(page.items).toHaveLength(1)
    await markNotificationReadRecord(scope, page.items[0].id)
    expect(await hasUnreadRecords(scope)).toBe(false)
  })

  it('creates notifications but sends no email for alerts with email off', async () => {
    const logged: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: Array<unknown>) => {
      logged.push(args.map(String).join(' '))
    })
    const rustRequirementId = crypto.randomUUID()
    let emailOffId = ''
    let emailOnId = ''
    let rustOffId = ''
    try {
      const emailOff = await createAlertRecord(scope, {
        name: 'Email Off Java',
        query: 'java',
        filters: { email: 'off' },
      })
      const emailOn = await createAlertRecord(scope, {
        name: 'Email On Java',
        query: 'java',
        filters: {},
      })
      emailOffId = emailOff.id
      emailOnId = emailOn.id

      const job = await getJobRecord(scope, requirementId)
      const inserted = await dispatchAlertsForRequirement(scope, job!)
      // Both alerts still get notification rows; only the email copy differs.
      expect(inserted.map((row) => row.alertId).sort()).toEqual(
        [emailOff.id, emailOn.id].sort(),
      )
      const mailLines = logged.filter(
        (line) => line.includes('[mail:console]') || line.includes('New match for'),
      )
      expect(mailLines.filter((line) => line.includes('[mail:console]'))).toHaveLength(1)
      expect(
        mailLines.some((line) => line.includes('New match for Email On Java')),
      ).toBe(true)
      expect(
        mailLines.some((line) => line.includes('New match for Email Off Java')),
      ).toBe(false)

      // An owner whose only matching alert is opted out gets no email at all.
      await db.insert(requirement).values({
        id: rustRequirementId,
        teamId,
        createdById: userId,
        clientId,
        title: 'Rust Developer',
        skills: ['Rust'],
        workMode: 'remote',
      })
      const rustOff = await createAlertRecord(scope, {
        name: 'Email Off Rust',
        query: 'rust',
        filters: { email: 'off' },
      })
      rustOffId = rustOff.id
      const rustJob = await getJobRecord(scope, rustRequirementId)
      logged.length = 0
      const rustInserted = await dispatchAlertsForRequirement(scope, rustJob!)
      expect(rustInserted.map((row) => row.alertId)).toEqual([rustOff.id])
      expect(
        logged.filter(
          (line) => line.includes('[mail:console]') || line.includes('New match for'),
        ),
      ).toEqual([])
    } finally {
      spy.mockRestore()
      for (const alertId of [emailOffId, emailOnId, rustOffId]) {
        if (!alertId) continue
        await db.delete(notification).where(eq(notification.alertId, alertId))
        await db.delete(alertSubscription).where(eq(alertSubscription.id, alertId))
      }
      await db.delete(requirement).where(eq(requirement.id, rustRequirementId))
    }
  })

  it('pauses and resumes all of the caller alerts in bulk', async () => {
    const bulkOne = await createAlertRecord(scope, { name: 'Bulk One', query: 'bulkone', filters: {} })
    const bulkTwo = await createAlertRecord(scope, { name: 'Bulk Two', query: 'bulktwo', filters: {} })
    const bulkThree = await createAlertRecord(scope, { name: 'Bulk Three', query: 'bulkthree', filters: {} })
    await setAlertActiveRecord(scope, bulkThree.id, false)

    const otherUserId = crypto.randomUUID()
    const otherScope: TeamScope = { teamId, userId: otherUserId, role: 'member' }
    await db.insert(user).values({ id: otherUserId, name: 'Bulk Other', email: 'bulk-other-' + otherUserId + '@example.test' })
    await db.insert(teamMember).values({ teamId, userId: otherUserId, role: 'member', isDefault: false })
    const other = await createAlertRecord(otherScope, { name: 'Bulk Other Alert', query: 'bulkother', filters: {} })

    const myIds = [bulkOne.id, bulkTwo.id, bulkThree.id]
    const activeChangedCount = async () => {
      const rows = await db
        .select()
        .from(provenanceEvent)
        .where(eq(provenanceEvent.teamId, teamId))
      return rows.filter(
        (event) =>
          event.eventType === 'alert.active_changed' && myIds.includes(event.subjectId),
      ).length
    }

    try {
      const before = await activeChangedCount()
      expect(before).toBe(1)
      // Other tests left active alerts for this owner (e.g. TX Java), so
      // pause-all updates every currently-active alert of the caller.
      const activeBefore = (await listAlertRecords(scope)).filter(
        (alert) => alert.active,
      ).length
      expect(activeBefore).toBeGreaterThanOrEqual(2)

      expect(await setAllAlertsActiveRecord(scope, false)).toEqual({
        updated: activeBefore,
      })
      const paused = await listAlertRecords(scope)
      for (const id of myIds) {
        expect(paused.find((alert) => alert.id === id)?.active).toBe(false)
      }
      expect(
        (await listAlertRecords(otherScope)).find((alert) => alert.id === other.id)?.active,
      ).toBe(true)
      expect(await activeChangedCount()).toBe(before + 2)

      expect(await setAllAlertsActiveRecord(scope, false)).toEqual({ updated: 0 })
      expect(await activeChangedCount()).toBe(before + 2)

      const pausedBefore = (await listAlertRecords(scope)).filter(
        (alert) => !alert.active,
      ).length
      expect(await setAllAlertsActiveRecord(scope, true)).toEqual({
        updated: pausedBefore,
      })
      const resumed = await listAlertRecords(scope)
      for (const id of myIds) {
        expect(resumed.find((alert) => alert.id === id)?.active).toBe(true)
      }
      expect(
        (await listAlertRecords(otherScope)).find((alert) => alert.id === other.id)?.active,
      ).toBe(true)
      expect(await activeChangedCount()).toBe(before + 5)
    } finally {
      for (const id of myIds) {
        await db.delete(alertSubscription).where(eq(alertSubscription.id, id))
      }
      await db.delete(user).where(eq(user.id, otherUserId))
    }
  })

  it('purges read notifications older than the retention window on list', async () => {
    const day = 24 * 60 * 60 * 1000
    const now = Date.now()
    const otherUserId = crypto.randomUUID()
    await db.insert(user).values({ id: otherUserId, name: 'Retention Other', email: 'retention-other-' + otherUserId + '@example.test' })
    await db.insert(teamMember).values({ teamId, userId: otherUserId, role: 'member', isDefault: false })

    const oldReadId = crypto.randomUUID()
    const oldUnreadId = crypto.randomUUID()
    const freshReadId = crypto.randomUUID()
    const otherOldReadId = crypto.randomUUID()
    await db.insert(notification).values([
      { id: oldReadId, teamId, userId, title: 'Old read', createdAt: new Date(now - 100 * day), readAt: new Date(now - 99 * day) },
      { id: oldUnreadId, teamId, userId, title: 'Old unread', createdAt: new Date(now - 100 * day), readAt: null },
      { id: freshReadId, teamId, userId, title: 'Fresh read', createdAt: new Date(now - day), readAt: new Date(now) },
      { id: otherOldReadId, teamId, userId: otherUserId, title: 'Other old read', createdAt: new Date(now - 100 * day), readAt: new Date(now - 99 * day) },
    ])

    try {
      const page = await listNotificationRecords(scope, 50)
      const listed = page.items.map((item) => item.id)
      expect(listed).not.toContain(oldReadId)
      expect(listed).toContain(oldUnreadId)
      expect(listed).toContain(freshReadId)

      const remaining = await db
        .select({ id: notification.id })
        .from(notification)
        .where(eq(notification.teamId, teamId))
      const remainingIds = remaining.map((row) => row.id)
      expect(remainingIds).not.toContain(oldReadId)
      expect(remainingIds).toContain(oldUnreadId)
      expect(remainingIds).toContain(freshReadId)
      // Another user's old read notification is untouched by this scope's purge.
      expect(remainingIds).toContain(otherOldReadId)
    } finally {
      for (const id of [oldReadId, oldUnreadId, freshReadId, otherOldReadId]) {
        await db.delete(notification).where(eq(notification.id, id))
      }
      await db.delete(user).where(eq(user.id, otherUserId))
    }
  })

  it('writes and reads metrics scoped to the team', async () => {
    const written = await recordMetricEvents([
      { kind: 'search.performed', teamId, userId, metadata: { surface: 'jobs', results: 1 } },
      { kind: 'job.viewed', teamId, userId, metadata: { id: requirementId } },
    ])
    expect(written).toBe(2)
    const events = await listMetricRecords(scope, 'search.performed', 10)
    expect(events).toHaveLength(1)
    expect(events[0].metadata.results).toBe(1)
    const counts = await countMetricsByDay(scope, 'search.performed')
    expect(counts.reduce((total, row) => total + row.count, 0)).toBe(1)
    await db.delete(metricEvent).where(eq(metricEvent.teamId, teamId))
    await db.delete(notification).where(eq(notification.teamId, teamId))
  })

  it('marks all unread notifications read for the scope only and returns count', async () => {
    const otherUserId = crypto.randomUUID()
    const otherScope: TeamScope = { teamId, userId: otherUserId, role: 'member' }
    await db.insert(user).values({ id: otherUserId, name: 'Alert Other', email: 'alert-' + otherUserId + '@example.test' })
    await db.insert(teamMember).values({ teamId, userId: otherUserId, role: 'member', isDefault: false })
    try {
      await db.insert(notification).values([
        { id: crypto.randomUUID(), teamId, userId, title: 'Unread one' },
        { id: crypto.randomUUID(), teamId, userId, title: 'Unread two' },
        { id: crypto.randomUUID(), teamId, userId, title: 'Already read', readAt: new Date() },
        { id: crypto.randomUUID(), teamId, userId: otherUserId, title: 'Other user unread' },
      ])
      expect(await markAllNotificationsReadRecord(scope)).toBe(2)
      expect(await hasUnreadRecords(scope)).toBe(false)
      expect(await hasUnreadRecords(otherScope)).toBe(true)
      const otherPage = await listNotificationRecords(otherScope, 10)
      expect(otherPage.items).toHaveLength(1)
      expect(otherPage.items[0].readAt).toBeNull()
      expect(await markAllNotificationsReadRecord(scope)).toBe(0)
    } finally {
      await db.delete(notification).where(eq(notification.teamId, teamId))
      await db.delete(teamMember).where(eq(teamMember.userId, otherUserId))
      await db.delete(user).where(eq(user.id, otherUserId))
    }
  })

  it('previews current matches without writing notifications', async () => {
    const before = await listNotificationRecords(scope, 10)
    const matched = await previewAlertMatchesRecord(scope, {
      query: 'java',
      filters: {},
    })
    expect(matched.evaluatedCount).toBeGreaterThanOrEqual(1)
    expect(matched.matchedCount).toBeGreaterThanOrEqual(1)
    const found = matched.items.find((item) => item.id === requirementId)
    expect(found?.title).toBe('Senior Java Developer')
    expect(found?.location).toBe('Austin, TX')
    expect(found?.source).toBe('own')

    const none = await previewAlertMatchesRecord(scope, {
      query: 'zzzznotarealskill',
      filters: {},
    })
    expect(none.matchedCount).toBe(0)
    expect(none.items).toEqual([])

    const inCity = await previewAlertMatchesRecord(scope, {
      query: 'java',
      filters: { city: 'austin' },
    })
    expect(inCity.items.some((item) => item.id === requirementId)).toBe(true)
    const wrongCity = await previewAlertMatchesRecord(scope, {
      query: 'java',
      filters: { city: 'Dallas' },
    })
    expect(wrongCity.items.some((item) => item.id === requirementId)).toBe(false)

    const after = await listNotificationRecords(scope, 10)
    expect(after.items).toHaveLength(before.items.length)
  })

  it('fans public requirements out to other teams but keeps private ones scoped', async () => {
    const teamBId = crypto.randomUUID()
    const userBId = crypto.randomUUID()
    const scopeB: TeamScope = { teamId: teamBId, userId: userBId, role: 'admin' }
    const publicRequirementId = crypto.randomUUID()
    const privateRequirementId = crypto.randomUUID()
    await db.insert(user).values({ id: userBId, name: 'Alert B Owner', email: 'alert-b-' + userBId + '@example.test' })
    await db.insert(team).values({ id: teamBId, name: 'Alerts team B', createdById: userBId })
    await db.insert(teamMember).values({ teamId: teamBId, userId: userBId, role: 'admin', isDefault: true })
    try {
      const alertB = await createAlertRecord(scopeB, {
        name: 'B Java watcher',
        query: 'java',
        filters: {},
      })
      await db.insert(requirement).values([
        {
          id: publicRequirementId,
          teamId,
          createdById: userId,
          clientId,
          title: 'Public Java Role',
          skills: ['Java'],
          location: 'Austin, TX',
          workMode: 'remote',
          isPublic: true,
          publishedAt: new Date(),
        },
        {
          id: privateRequirementId,
          teamId,
          createdById: userId,
          clientId,
          title: 'Private Java Role',
          skills: ['Java'],
          location: 'Austin, TX',
          workMode: 'remote',
          isPublic: false,
        },
      ])

      const publicJob = await getJobRecord(scope, publicRequirementId)
      expect(publicJob).not.toBeNull()
      const dispatched = await dispatchAlertsForRequirement(scope, publicJob!)
      expect(
        dispatched.some(
          (row) => row.teamId === teamBId && row.userId === userBId && row.alertId === alertB.id,
        ),
      ).toBe(true)
      const bPublic = await listNotificationRecords(scopeB, 10)
      expect(
        bPublic.items.filter((item) => item.requirementId === publicRequirementId),
      ).toHaveLength(1)

      const redispatched = await dispatchAlertsForRequirement(scope, publicJob!)
      expect(redispatched.filter((row) => row.teamId === teamBId)).toHaveLength(0)
      const bAfterRetry = await listNotificationRecords(scopeB, 10)
      expect(
        bAfterRetry.items.filter((item) => item.requirementId === publicRequirementId),
      ).toHaveLength(1)

      const bNotification = bAfterRetry.items.find(
        (item) => item.requirementId === publicRequirementId,
      )
      const provenanceRows = await db
        .select()
        .from(provenanceEvent)
        .where(eq(provenanceEvent.teamId, teamBId))
      const notificationEvents = provenanceRows.filter(
        (event) => event.eventType === 'alert.notification_created',
      )
      expect(notificationEvents).toHaveLength(1)
      expect(notificationEvents[0].subjectType).toBe('alert')
      expect(notificationEvents[0].subjectId).toBe(alertB.id)
      expect(notificationEvents[0].actorId).toBe(userBId)
      expect(notificationEvents[0].payload.notificationId).toBe(bNotification?.id)
      expect(notificationEvents[0].payload.requirementId).toBe(publicRequirementId)

      const privateJob = await getJobRecord(scope, privateRequirementId)
      expect(privateJob).not.toBeNull()
      const privateDispatched = await dispatchAlertsForRequirement(scope, privateJob!)
      expect(privateDispatched.some((row) => row.teamId === teamBId)).toBe(false)
      const bPrivate = await listNotificationRecords(scopeB, 10)
      expect(bPrivate.items.some((item) => item.requirementId === privateRequirementId)).toBe(false)
    } finally {
      await db.delete(notification).where(eq(notification.teamId, teamBId))
      await db.delete(alertSubscription).where(eq(alertSubscription.teamId, teamBId))
      await db.delete(requirement).where(eq(requirement.id, publicRequirementId))
      await db.delete(requirement).where(eq(requirement.id, privateRequirementId))
      await db.delete(teamMember).where(eq(teamMember.userId, userBId))
      await db.delete(user).where(eq(user.id, userBId))
      await db.delete(team).where(eq(team.id, teamBId))
    }
  })

  it('previews other teams public requirements but not their private ones', async () => {
    const teamBId = crypto.randomUUID()
    const userBId = crypto.randomUUID()
    const scopeB: TeamScope = { teamId: teamBId, userId: userBId, role: 'admin' }
    const publicRequirementId = crypto.randomUUID()
    const privateRequirementId = crypto.randomUUID()
    await db.insert(user).values({ id: userBId, name: 'Preview B Owner', email: 'preview-b-' + userBId + '@example.test' })
    await db.insert(team).values({ id: teamBId, name: 'Preview team B', createdById: userBId })
    await db.insert(teamMember).values({ teamId: teamBId, userId: userBId, role: 'admin', isDefault: true })
    try {
      await db.insert(requirement).values([
        {
          id: publicRequirementId,
          teamId,
          createdById: userId,
          clientId,
          title: 'Public Preview Role',
          skills: ['Java'],
          location: 'Austin, TX',
          workMode: 'remote',
          isPublic: true,
          publishedAt: new Date(),
        },
        {
          id: privateRequirementId,
          teamId,
          createdById: userId,
          clientId,
          title: 'Private Preview Role',
          skills: ['Java'],
          location: 'Austin, TX',
          workMode: 'remote',
          isPublic: false,
        },
      ])

      const result = await previewAlertMatchesRecord(scopeB, {
        query: 'java',
        filters: {},
      })
      const found = result.items.find((item) => item.id === publicRequirementId)
      expect(found?.title).toBe('Public Preview Role')
      expect(found?.source).toBe('public')
      expect(result.matchedCount).toBeGreaterThanOrEqual(1)
      expect(result.items.some((item) => item.id === privateRequirementId)).toBe(false)
    } finally {
      await db.delete(requirement).where(eq(requirement.id, publicRequirementId))
      await db.delete(requirement).where(eq(requirement.id, privateRequirementId))
      await db.delete(teamMember).where(eq(teamMember.userId, userBId))
      await db.delete(user).where(eq(user.id, userBId))
      await db.delete(team).where(eq(team.id, teamBId))
    }
  })

  it('updates an alert with provenance and rejects other users alerts', async () => {
    const created = await createAlertRecord(scope, {
      name: 'Editable alert',
      query: 'java',
      filters: { workMode: 'remote' },
    })
    await createAlertRecord(scope, {
      name: 'Taken name',
      query: 'java',
      filters: {},
    })

    const updated = await updateAlertRecord(scope, {
      id: created.id,
      name: 'Edited alert',
      query: 'java AND spring*',
      filters: { state: 'TX' },
    })
    expect(updated.name).toBe('Edited alert')
    expect(updated.query).toBe('java AND spring*')
    expect(updated.filters).toEqual({ state: 'TX' })
    expect(updated.active).toBe(created.active)
    const listed = await listAlertRecords(scope)
    expect(listed.find((alert) => alert.id === created.id)?.name).toBe('Edited alert')

    await expect(
      updateAlertRecord(scope, {
        id: created.id,
        name: 'Taken name',
        query: 'java',
        filters: {},
      }),
    ).rejects.toThrow('An alert with that name already exists')

    const otherScope: TeamScope = {
      teamId,
      userId: crypto.randomUUID(),
      role: 'member',
    }
    await expect(
      updateAlertRecord(otherScope, {
        id: created.id,
        name: 'Hijacked alert',
        query: 'java',
        filters: {},
      }),
    ).rejects.toThrow('Alert not found')

    const events = await db
      .select()
      .from(provenanceEvent)
      .where(eq(provenanceEvent.teamId, teamId))
    const updatedEvents = events.filter(
      (event) => event.eventType === 'alert.updated' && event.subjectId === created.id,
    )
    expect(updatedEvents).toHaveLength(1)
    expect(updatedEvents[0].payload.name).toBe('Edited alert')
    expect(updatedEvents[0].payload.query).toBe('java AND spring*')

    await db.delete(alertSubscription).where(eq(alertSubscription.teamId, teamId))
  })

  it('reports per-alert match counts and last notified time', async () => {
    const alert = await createAlertRecord(scope, {
      name: 'Stats alert',
      query: 'java',
      filters: {},
    })
    const fresh = await createAlertRecord(scope, {
      name: 'Fresh stats alert',
      query: 'pythononlyterm',
      filters: {},
    })
    const requirementIds = [crypto.randomUUID(), crypto.randomUUID()]
    await db.insert(requirement).values(
      requirementIds.map((id, index) => ({
        id,
        teamId,
        createdById: userId,
        clientId,
        title: 'Stats Java Role ' + index,
        skills: ['Java'],
        location: 'Austin, TX',
        workMode: 'remote' as const,
      })),
    )
    try {
      for (const requirementId of requirementIds) {
        const job = await getJobRecord(scope, requirementId)
        expect(job).not.toBeNull()
        await dispatchAlertsForRequirement(scope, job!)
      }

      const rows = await listAlertRecords(scope)
      const stats = rows.find((row) => row.id === alert.id)
      expect(stats?.matchCount).toBe(2)
      expect(stats?.lastNotifiedAt).not.toBeNull()
      const freshRow = rows.find((row) => row.id === fresh.id)
      expect(freshRow?.matchCount).toBe(0)
      expect(freshRow?.lastNotifiedAt).toBeNull()

      const otherScope: TeamScope = {
        teamId,
        userId: crypto.randomUUID(),
        role: 'member',
      }
      expect(await listAlertRecords(otherScope)).toEqual([])
    } finally {
      await db.delete(alertSubscription).where(eq(alertSubscription.teamId, teamId))
      for (const id of requirementIds) {
        await db.delete(requirement).where(eq(requirement.id, id))
      }
    }
  })
})

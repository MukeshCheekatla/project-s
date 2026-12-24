import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { interview, responseEvent, submission, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { getDashboardSummary, listFollowUps } from './service'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }

const DAY = 24 * 60 * 60 * 1000

beforeAll(async () => {
  await db.insert(user).values({ id: ownerId, name: 'Report Owner', email: `report-${ownerId}@example.test` })
  await db.insert(team).values({ id: teamId, name: 'Report team', createdById: ownerId })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'admin', isDefault: true })

  const now = new Date()
  await db.insert(interview).values([
    // One minute ahead keeps it inside today and inside the upcoming window.
    { id: crypto.randomUUID(), teamId, createdById: ownerId, candidateName: 'Today', scheduledAt: new Date(now.getTime() + 60_000) },
    { id: crypto.randomUUID(), teamId, createdById: ownerId, candidateName: 'Next week', scheduledAt: new Date(now.getTime() + 8 * DAY) },
    { id: crypto.randomUUID(), teamId, createdById: ownerId, candidateName: 'Far future', scheduledAt: new Date(now.getTime() + 20 * DAY) },
  ])
})

afterAll(async () => {
  await db.delete(responseEvent).where(eq(responseEvent.teamId, teamId))
  await db.delete(submission).where(eq(submission.teamId, teamId))
  await db.delete(interview).where(eq(interview.teamId, teamId))
  await db.delete(teamMember).where(eq(teamMember.teamId, teamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, ownerId))
})

describe('dashboard interview windows', () => {
  it('counts only interviews inside today, this week and the next 14 days', async () => {
    const summary = await getDashboardSummary(scope)
    expect(summary.interviews.today).toBe(1)
    expect(summary.interviews.thisWeek).toBe(1)
    expect(summary.interviews.upcoming).toBe(2)
  })
})

describe('follow-up queue', () => {
  it('surfaces silent open submissions and overdue feedback; an inbound response resets silence', async () => {
    const now = new Date()
    const silentId = crypto.randomUUID()
    const respondedId = crypto.randomUUID()
    const closedId = crypto.randomUUID()
    const overdueId = crypto.randomUUID()

    await db.insert(submission).values([
      {
        id: silentId,
        teamId,
        createdById: ownerId,
        candidateName: 'Silent Sam',
        recipient: 'VendorCo',
        status: 'submitted',
        submittedAt: new Date(now.getTime() - 10 * DAY),
      },
      {
        id: respondedId,
        teamId,
        createdById: ownerId,
        candidateName: 'Replied Rita',
        recipient: 'VendorCo',
        status: 'submitted',
        submittedAt: new Date(now.getTime() - 10 * DAY),
      },
      {
        id: closedId,
        teamId,
        createdById: ownerId,
        candidateName: 'Placed Pete',
        recipient: 'VendorCo',
        status: 'placed',
        submittedAt: new Date(now.getTime() - 20 * DAY),
      },
    ])
    await db.insert(responseEvent).values({
      id: crypto.randomUUID(),
      teamId,
      createdById: ownerId,
      submissionId: respondedId,
      channel: 'email',
      direction: 'inbound',
      occurredAt: new Date(now.getTime() - DAY),
    })
    await db.insert(interview).values({
      id: overdueId,
      teamId,
      createdById: ownerId,
      candidateName: 'Silent Sam',
      scheduledAt: new Date(now.getTime() - 3 * DAY),
      status: 'pending_feedback',
      submissionId: silentId,
    })

    try {
      const queue = await listFollowUps(scope, { silenceDays: 7, now })
      const staleIds = queue.staleSubmissions.map((row) => row.id)
      expect(staleIds).toContain(silentId)
      expect(staleIds).not.toContain(respondedId)
      expect(staleIds).not.toContain(closedId)
      expect(queue.overdueFeedback.map((row) => row.id)).toContain(overdueId)

      const otherScope = { teamId: crypto.randomUUID(), userId: ownerId, role: 'admin' as const }
      const other = await listFollowUps(otherScope, { silenceDays: 7, now })
      expect(other.counts.staleSubmissions).toBe(0)
      expect(other.counts.overdueFeedback).toBe(0)
    } finally {
      await db.delete(responseEvent).where(eq(responseEvent.teamId, teamId))
      await db.delete(submission).where(eq(submission.teamId, teamId))
      await db.delete(interview).where(eq(interview.id, overdueId))
    }
  })
})

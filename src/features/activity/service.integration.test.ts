import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '@/db'
import { activityEvent, team, user } from '@/db/schema'
import { appendActivity, listActivityKinds, listActivityPage } from './service'

/**
 * Kind filtering against PostgreSQL: exact-match filter, blank/'all' means
 * no filter, and pagination totals follow the filter.
 */
const teamId = crypto.randomUUID()
const userId = crypto.randomUUID()
const scope = { teamId, userId }

beforeAll(async () => {
  await db.insert(user).values({
    id: userId,
    name: 'Activity Test User',
    email: 'activity-' + teamId.slice(0, 8) + '@example.test',
  })
  await db.insert(team).values({ id: teamId, name: 'Activity test team', createdById: userId })
  await appendActivity(scope, { kind: 'submission.created', summary: 'Submitted one' })
  await appendActivity(scope, { kind: 'submission.created', summary: 'Submitted two' })
  await appendActivity(scope, { kind: 'membership.joined', summary: 'Joined the company' })
})

afterAll(async () => {
  await db.delete(activityEvent).where(eq(activityEvent.teamId, teamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, userId))
})

describe('listActivityPage kind filter', () => {
  it('returns everything unfiltered', async () => {
    const page = await listActivityPage(scope, {}, 1, 20)
    expect(page.total).toBe(3)
    expect(page.items).toHaveLength(3)
  })

  it('filters by exact kind and reports filtered totals', async () => {
    const page = await listActivityPage(scope, { kind: 'submission.created' }, 1, 20)
    expect(page.total).toBe(2)
    expect(page.items.every((row) => row.kind === 'submission.created')).toBe(true)
  })

  it('treats blank and all as no filter, and trims the kind', async () => {
    expect((await listActivityPage(scope, { kind: 'all' }, 1, 20)).total).toBe(3)
    expect((await listActivityPage(scope, { kind: '  ' }, 1, 20)).total).toBe(3)
    expect((await listActivityPage(scope, { kind: '  membership.joined  ' }, 1, 20)).total).toBe(1)
  })

  it('lists distinct kinds for the team, alphabetical', async () => {
    await expect(listActivityKinds(scope)).resolves.toEqual([
      'membership.joined',
      'submission.created',
    ])
  })
})

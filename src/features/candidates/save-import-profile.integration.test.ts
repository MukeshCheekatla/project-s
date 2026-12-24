import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { importProfile, team, teamMember, user } from '../../db/schema'
import { assertImportProfileWritable } from './import-profile-gate'
import { saveImportProfile as saveProfileRecord } from './import'

/**
 * The saveImportProfile handler is a two-step composition — session check,
 * then assertImportProfileWritable, then the personal-profile write — and
 * server fns cannot be invoked outside the Start runtime in tests. So this
 * exercises the exported gate helper (the handler's first step after the
 * session) against real team fixtures, and composes it with the same
 * record write the handler performs, asserting persistence outcomes.
 */
const agedUserId = crypto.randomUUID()
const agedTeamId = crypto.randomUUID()
const freshUserId = crypto.randomUUID()
const freshTeamId = crypto.randomUUID()
const loneUserId = crypto.randomUUID()
// The free tier keeps a lapsed team writable up to 5 members (see billing's
// "locks at 6" test), so the aged team needs six members to be read-only.
const agedExtraUserIds = Array.from({ length: 5 }, () => crypto.randomUUID())
const DAY = 24 * 60 * 60 * 1000

function payload(ownerId: string) {
  return {
    name: 'Profile ' + ownerId.slice(0, 8),
    signature: 'sig-' + ownerId,
    mapping: { 'Full Name': 'fullName' },
  }
}

beforeAll(async () => {
  await db.insert(user).values([
    { id: agedUserId, name: 'Aged Owner', email: 'aged-' + agedUserId + '@example.test' },
    ...agedExtraUserIds.map((id, index) => ({
      id,
      name: 'Aged Member ' + index,
      email: 'aged-' + id + '@example.test',
    })),
    { id: freshUserId, name: 'Fresh Owner', email: 'fresh-' + freshUserId + '@example.test' },
    // Unique domain so domain auto-join reconciliation can never attach this
    // user to a company: a genuinely team-less (pending signup) account.
    { id: loneUserId, name: 'Lone User', email: 'lone-' + loneUserId + '@no-team-' + loneUserId.slice(0, 8) + '.test' },
  ])
  await db.insert(team).values([
    // Trial is counted from team creation; 60 days ago is long past it. With
    // six members (past the free tier) and no subscription it is read-only.
    {
      id: agedTeamId,
      name: 'Aged team',
      createdById: agedUserId,
      createdAt: new Date(Date.now() - 60 * DAY),
      updatedAt: new Date(Date.now() - 60 * DAY),
    },
    { id: freshTeamId, name: 'Fresh team', createdById: freshUserId },
  ])
  await db.insert(teamMember).values([
    { teamId: agedTeamId, userId: agedUserId, role: 'owner', isDefault: true },
    ...agedExtraUserIds.map((userId) => ({
      teamId: agedTeamId,
      userId,
      role: 'member' as const,
      isDefault: false,
    })),
    { teamId: freshTeamId, userId: freshUserId, role: 'owner', isDefault: true },
  ])
})

afterAll(async () => {
  await db.delete(importProfile).where(inArray(importProfile.ownerId, [agedUserId, freshUserId, loneUserId]))
  await db.delete(team).where(inArray(team.id, [agedTeamId, freshTeamId]))
  await db.delete(user).where(inArray(user.id, [agedUserId, freshUserId, loneUserId, ...agedExtraUserIds]))
})

describe('saveImportProfile team gate', () => {
  it('rejects a user whose team is read-only (lapsed trial), so nothing is written', async () => {
    await expect(assertImportProfileWritable(agedUserId)).rejects.toThrow(/read-only/)
    const rows = await db.select().from(importProfile).where(eq(importProfile.ownerId, agedUserId))
    expect(rows).toEqual([])
  })

  it('allows a user on a fresh team still within trial, and the write persists', async () => {
    await expect(assertImportProfileWritable(freshUserId)).resolves.toBeUndefined()
    const result = await saveProfileRecord(freshUserId, payload(freshUserId))
    expect(result.id).toBeTruthy()
    const rows = await db.select().from(importProfile).where(eq(importProfile.ownerId, freshUserId))
    expect(rows).toHaveLength(1)
  })

  it('allows a user with no team membership at all, and the write persists', async () => {
    await expect(assertImportProfileWritable(loneUserId)).resolves.toBeUndefined()
    const result = await saveProfileRecord(loneUserId, payload(loneUserId))
    expect(result.id).toBeTruthy()
    const rows = await db.select().from(importProfile).where(eq(importProfile.ownerId, loneUserId))
    expect(rows).toHaveLength(1)
  })
})

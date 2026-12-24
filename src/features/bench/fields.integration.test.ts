import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { deleteBenchRecord } from './fields'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const emptyBenchId = crypto.randomUUID()
const occupiedBenchId = crypto.randomUUID()
const candidateId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values({ id: ownerId, name: 'Bench Owner', email: 'bench-owner-' + ownerId + '@example.test' })
  await db.insert(team).values({ id: teamId, name: 'Bench team', createdById: ownerId })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'admin', isDefault: true })
  await db.insert(bench).values([
    { id: emptyBenchId, teamId, createdById: ownerId, name: 'Empty bench' },
    { id: occupiedBenchId, teamId, createdById: ownerId, name: 'Occupied bench' },
  ])
  await db.insert(candidate).values({
    id: candidateId,
    teamId,
    benchId: occupiedBenchId,
    createdById: ownerId,
    fullName: 'Keep Me',
    title: 'Java Developer',
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(team).where(eq(team.id, teamId))
})

describe('deleteBenchRecord against PostgreSQL', () => {
  it('refuses to delete a bench that still holds consultants (no cascade wipe)', async () => {
    await expect(deleteBenchRecord(scope, occupiedBenchId)).rejects.toThrow(/consultants/)
    const survivors = await db.select().from(candidate).where(eq(candidate.id, candidateId))
    expect(survivors).toHaveLength(1)
  })

  it('still deletes an empty bench', async () => {
    await expect(deleteBenchRecord(scope, emptyBenchId)).resolves.toMatchObject({ deleted: true })
  })
})

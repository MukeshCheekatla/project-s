import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import {
  exportTeamBundleRecord,
  placeLegalHoldRecord,
  releaseLegalHoldRecord,
  setRetentionPolicyRecord,
} from './service'

const adminId = crypto.randomUUID()
const recruiterId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const candidateId = crypto.randomUUID()
const adminScope: TeamScope = { teamId, userId: adminId, role: 'admin' }
const recruiterScope: TeamScope = { teamId, userId: recruiterId, role: 'member' }

beforeAll(async () => {
  await db.insert(user).values([
    { id: adminId, name: 'Ops Admin', email: 'ops-admin-' + adminId + '@example.test' },
    { id: recruiterId, name: 'Ops Recruiter', email: 'ops-recruiter-' + recruiterId + '@example.test' },
  ])
  await db.insert(team).values({ id: teamId, name: 'Ops team', createdById: adminId })
  await db.insert(teamMember).values([
    { teamId, userId: adminId, role: 'admin', isDefault: true },
    { teamId, userId: recruiterId, role: 'member', isDefault: false },
  ])
  await db.insert(bench).values({ id: benchId, teamId, createdById: adminId, name: 'Ops bench' })
  await db.insert(candidate).values({
    id: candidateId,
    teamId,
    benchId,
    createdById: adminId,
    fullName: 'Held Person',
    title: 'Java',
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, adminId))
  await db.delete(user).where(eq(user.id, recruiterId))
  await db.delete(team).where(eq(team.id, teamId))
})

describe('operations manager gate against PostgreSQL', () => {
  it('rejects legal hold, retention and bundle export for non-admin members', async () => {
    await expect(
      placeLegalHoldRecord(recruiterScope, { subjectType: 'candidate', subjectId: candidateId, reason: 'audit' }),
    ).rejects.toThrow(/company admin/)
    await expect(releaseLegalHoldRecord(recruiterScope, crypto.randomUUID())).rejects.toThrow(/company admin/)
    await expect(
      setRetentionPolicyRecord(recruiterScope, { eventType: 'x', retainDays: 30, action: 'delete' }),
    ).rejects.toThrow(/company admin/)
    await expect(exportTeamBundleRecord(recruiterScope, {})).rejects.toThrow(/company admin/)
  })

  it('allows a company admin to place and release a legal hold', async () => {
    const hold = await placeLegalHoldRecord(adminScope, {
      subjectType: 'candidate',
      subjectId: candidateId,
      reason: 'audit hold',
    })
    const released = await releaseLegalHoldRecord(adminScope, hold.id)
    expect(released).toBeTruthy()
  })
})

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import {
  confirmRateRecord,
  findActiveAuthorization,
  latestRateRecord,
  listAuthorizationRecords,
  listExpiringAuthorizationRecords,
  listRateRecords,
  recordAuthorizationRecord,
  revokeAuthorizationRecord,
} from './service'

const ownerId = crypto.randomUUID()
const otherId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const otherBenchId = crypto.randomUUID()
const candidateId = crypto.randomUUID()
const otherCandidateId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const other: TeamScope = { teamId: otherTeamId, userId: otherId, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Auth Owner', email: 'auth-' + ownerId + '@example.test' },
    { id: otherId, name: 'Auth Other', email: 'auth2-' + otherId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Auth team', createdById: ownerId },
    { id: otherTeamId, name: 'Other auth team', createdById: otherId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: otherId, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values([
    { id: benchId, teamId, createdById: ownerId, name: 'Auth bench', fields: [] },
    { id: otherBenchId, teamId: otherTeamId, createdById: otherId, name: 'Other bench', fields: [] },
  ])
  await db.insert(candidate).values([
    { id: candidateId, teamId, benchId, createdById: ownerId, fullName: 'Ada Lovelace', title: 'Java Developer' },
    { id: otherCandidateId, teamId: otherTeamId, benchId: otherBenchId, createdById: otherId, fullName: 'Grace Hopper', title: 'Engineer' },
  ])
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, otherId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('authorization services against PostgreSQL', () => {
  it('records a representation authorization and never reads another team', async () => {
    const row = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Acme Vendor',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
    })
    expect(row.candidateId).toBe(candidateId)
    expect(row.recipient).toBe('Acme Vendor')

    await expect(
      recordAuthorizationRecord(other, {
        candidateId,
        clientName: 'Acme Vendor',
        scope: 'representation',
        validFrom: new Date('2026-01-01T00:00:00.000Z'),
      }),
    ).rejects.toThrow(/not found/i)

    const rows = await listAuthorizationRecords(scope, { candidateId })
    expect(rows.some((authorization) => authorization.id === row.id)).toBe(true)
    expect((await listAuthorizationRecords(other, { candidateId })).length).toBe(0)
  })

  it('finds an active authorization only inside its window and rate', async () => {
    const row = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Window Client',
      rateUsd: 95,
      scope: 'submission',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2027-01-01T00:00:00.000Z'),
    })

    const found = await findActiveAuthorization(scope, {
      candidateId,
      clientName: 'window client',
      rateUsd: 95,
      at: new Date('2026-06-01T00:00:00.000Z'),
    })
    expect(found?.id).toBe(row.id)

    expect(
      await findActiveAuthorization(scope, {
        candidateId,
        clientName: 'Window Client',
        rateUsd: 120,
        at: new Date('2026-06-01T00:00:00.000Z'),
      }),
    ).toBeNull()

    expect(
      await findActiveAuthorization(scope, {
        candidateId,
        clientName: 'Window Client',
        rateUsd: 95,
        at: new Date('2028-01-01T00:00:00.000Z'),
      }),
    ).toBeNull()
  })

  it('returns the qualifying authorization, not a newer record for another client', async () => {
    const qualifying = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Selection Client',
      rateUsd: 80,
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
    })
    await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Newer Other Client',
      rateUsd: 80,
      scope: 'representation',
      validFrom: new Date('2026-02-01T00:00:00.000Z'),
    })

    const found = await findActiveAuthorization(scope, {
      candidateId,
      clientName: 'selection client',
      rateUsd: 80,
      at: new Date('2026-06-01T00:00:00.000Z'),
    })
    expect(found?.id).toBe(qualifying.id)
  })

  it('withdraws an authorization without deleting its history', async () => {
    const row = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Withdrawn Client',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
    })
    const revoked = await revokeAuthorizationRecord(scope, row.id)
    expect(revoked.revokedAt).toBeInstanceOf(Date)

    expect(
      await findActiveAuthorization(scope, {
        candidateId,
        clientName: 'Withdrawn Client',
        rateUsd: 10,
        at: new Date('2026-06-01T00:00:00.000Z'),
      }),
    ).toBeNull()

    const rows = await listAuthorizationRecords(scope, { candidateId })
    expect(rows.some((authorization) => authorization.id === row.id)).toBe(true)
    await expect(revokeAuthorizationRecord(other, row.id)).rejects.toThrow(/not found/i)
  })

  it('keeps rate confirmations sourced and superseding', async () => {
    await expect(
      confirmRateRecord(scope, { candidateId, rateType: 'agreed', amount: 95, source: '  ' }),
    ).rejects.toThrow(/source/i)

    const first = await confirmRateRecord(scope, {
      candidateId,
      rateType: 'agreed',
      amount: 95,
      source: 'call notes',
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
    })
    const second = await confirmRateRecord(scope, {
      candidateId,
      rateType: 'agreed',
      amount: 100,
      source: 'client email',
      supersedesId: first.id,
      effectiveFrom: new Date('2026-06-01T00:00:00.000Z'),
    })

    expect(second.supersedesId).toBe(first.id)
    expect(second.source).toBe('client email')

    const records = await listRateRecords(scope, { candidateId })
    expect(records.length).toBeGreaterThanOrEqual(2)

    const at = new Date('2026-07-01T00:00:00.000Z')
    expect((await latestRateRecord(scope, { candidateId, at }))?.amount).toBe(100)
    expect((await latestRateRecord(other, { candidateId, at }))).toBeNull()
  })

  it('excludes expired records from the active listing (validUntil honoured)', async () => {
    const at = new Date('2026-06-01T00:00:00.000Z')
    const expired = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Expired Listing Client',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-05-01T00:00:00.000Z'),
    })
    const boundary = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Boundary Listing Client',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: at,
    })
    const noExpiry = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Open-Ended Listing Client',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
    })

    const rows = await listAuthorizationRecords(scope, { candidateId, activeOnly: true, at })
    const ids = rows.map((row) => row.id)
    expect(ids).not.toContain(expired.id)
    expect(ids).toContain(boundary.id)
    expect(ids).toContain(noExpiry.id)
  })

  it('lists only consent expiring inside the window, soonest first, team-scoped', async () => {
    const at = new Date('2026-06-01T00:00:00.000Z')
    const soon = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Soon Client',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-06-10T00:00:00.000Z'),
    })
    const later = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Later Client',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-08-15T00:00:00.000Z'),
    })
    const alreadyExpired = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Already Expired Client',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-05-20T00:00:00.000Z'),
    })
    const revokedSoon = await recordAuthorizationRecord(scope, {
      candidateId,
      clientName: 'Revoked Soon Client',
      scope: 'representation',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-06-05T00:00:00.000Z'),
    })
    await revokeAuthorizationRecord(scope, revokedSoon.id)

    const rows = await listExpiringAuthorizationRecords(scope, { candidateId, at, withinDays: 30 })
    const ids = rows.map((row) => row.id)
    expect(ids).toContain(soon.id)
    expect(ids).not.toContain(later.id)
    expect(ids).not.toContain(alreadyExpired.id)
    expect(ids).not.toContain(revokedSoon.id)
    expect(rows.find((row) => row.id === soon.id)?.daysUntilExpiry).toBe(9)
    const expiries = rows.map((row) => row.validUntil?.getTime() ?? 0)
    expect(expiries).toEqual([...expiries].sort((a, b) => a - b))

    expect(await listExpiringAuthorizationRecords(other, { candidateId: otherCandidateId, at, withinDays: 30 })).toEqual([])

    await expect(
      recordAuthorizationRecord(scope, {
        candidateId,
        clientName: 'Backwards Window Client',
        scope: 'representation',
        validFrom: new Date('2026-06-01T00:00:00.000Z'),
        validUntil: new Date('2026-05-01T00:00:00.000Z'),
      }),
    ).rejects.toThrow(/ends before it starts/i)
  })
})

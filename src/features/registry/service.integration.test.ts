import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, fingerprintShare, registryHit, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import {
  listFingerprintRecords,
  publishFingerprintRecord,
  queryRegistry,
  withdrawFingerprintRecord,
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

const windowStart = new Date('2026-11-01T00:00:00.000Z')
const windowEnd = new Date('2026-12-31T00:00:00.000Z')

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Reg Owner', email: 'reg-' + ownerId + '@example.test' },
    { id: otherId, name: 'Reg Other', email: 'reg2-' + otherId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Reg team', createdById: ownerId },
    { id: otherTeamId, name: 'Other reg team', createdById: otherId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: otherId, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values([
    { id: benchId, teamId, createdById: ownerId, name: 'Reg bench', fields: [] },
    { id: otherBenchId, teamId: otherTeamId, createdById: otherId, name: 'Other bench', fields: [] },
  ])
  await db.insert(candidate).values([
    {
      id: candidateId,
      teamId,
      benchId,
      createdById: ownerId,
      fullName: 'Ada Lovelace',
      title: 'Java Developer',
      identityKey: 'email:shared@example.com',
    },
    {
      id: otherCandidateId,
      teamId: otherTeamId,
      benchId: otherBenchId,
      createdById: otherId,
      fullName: 'Ada L',
      title: 'Java Developer',
      identityKey: 'email:shared@example.com',
    },
  ])
})

afterAll(async () => {
  await db.delete(registryHit).where(eq(registryHit.teamId, teamId))
  await db.delete(registryHit).where(eq(registryHit.teamId, otherTeamId))
  await db.delete(fingerprintShare).where(eq(fingerprintShare.teamId, teamId))
  await db.delete(fingerprintShare).where(eq(fingerprintShare.teamId, otherTeamId))
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, otherId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('hashed registry against PostgreSQL', () => {
  let shareId: string

  it('publishes only hashes and a pseudonym, never raw PII', async () => {
    const row = await publishFingerprintRecord(scope, {
      candidateId,
      clientName: 'Acme Vendor',
      windowStart,
      windowEnd,
    })
    shareId = row.id
    expect(row.teamPseudonym).not.toBe(teamId)
    expect(row.fingerprint).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(row)).not.toContain('shared@example.com')
    expect(JSON.stringify(row)).not.toContain('Acme Vendor')

    const again = await publishFingerprintRecord(scope, {
      candidateId,
      clientName: 'Acme Vendor',
      windowStart,
      windowEnd,
    })
    expect(again.id).toBe(row.id)
    expect((await listFingerprintRecords(scope)).length).toBe(1)
  })

  it('returns an overlapping cross-firm hit and records the query', async () => {
    const hits = await queryRegistry(other, {
      candidateId: otherCandidateId,
      clientName: 'acme vendor',
      queryStart: new Date('2026-11-15T00:00:00.000Z'),
      queryEnd: new Date('2026-12-15T00:00:00.000Z'),
    })

    expect(hits.length).toBe(1)
    expect(hits[0].teamPseudonym).toMatch(/^[a-f0-9]{64}$/)
    expect(hits[0].warning).toMatch(/opt-in registry/i)
    expect(JSON.stringify(hits)).not.toContain('teamId')

    const audit = await db.select().from(registryHit).where(eq(registryHit.teamId, otherTeamId))
    expect(audit.length).toBe(1)
  })

  it('never matches a non-overlapping window or the caller own share', async () => {
    expect(
      await queryRegistry(other, {
        candidateId: otherCandidateId,
        clientName: 'Acme Vendor',
        queryStart: new Date('2027-02-01T00:00:00.000Z'),
        queryEnd: new Date('2027-03-01T00:00:00.000Z'),
      }),
    ).toEqual([])

    expect(
      await queryRegistry(scope, {
        candidateId,
        clientName: 'Acme Vendor',
        queryStart: windowStart,
        queryEnd: windowEnd,
      }),
    ).toEqual([])
  })

  it('withdraws a share and rejects another team withdrawing it', async () => {
    await expect(withdrawFingerprintRecord(other, shareId)).rejects.toThrow(/not found/i)
    const withdrawn = await withdrawFingerprintRecord(scope, shareId)
    expect(withdrawn.revokedAt).toBeInstanceOf(Date)

    expect(
      await queryRegistry(other, {
        candidateId: otherCandidateId,
        clientName: 'Acme Vendor',
        queryStart: windowStart,
        queryEnd: windowEnd,
      }),
    ).toEqual([])
  })
})

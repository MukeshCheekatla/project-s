import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, provenanceEvent, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { GENESIS_HASH, hashEvent, latestValue } from './domain'
import {
  appendEvent,
  checkSubmissionHold,
  createConsentProofRecord,
  exportBundle,
  exportProvenanceBundle,
  importProvenanceBundle,
  listConsentProofRecords,
  replaySubject,
  revokeConsentProofRecord,
  setCandidateIdentityRecord,
  verifyBundle,
  verifyChain,
  type AppendEventInput,
} from './service'

const ownerId = crypto.randomUUID()
const otherId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const otherBenchId = crypto.randomUUID()
const candidateId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const other: TeamScope = { teamId: otherTeamId, userId: otherId, role: 'admin' }

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000)

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Prov Owner', email: 'prov-' + ownerId + '@example.test' },
    { id: otherId, name: 'Prov Other', email: 'prov2-' + otherId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Prov team', createdById: ownerId },
    { id: otherTeamId, name: 'Import team', createdById: otherId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: otherId, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values([
    { id: benchId, teamId, createdById: ownerId, name: 'Bench', fields: [] },
    { id: otherBenchId, teamId: otherTeamId, createdById: otherId, name: 'Bench', fields: [] },
  ])
  await db.insert(candidate).values({
    id: candidateId,
    teamId,
    benchId,
    createdById: ownerId,
    fullName: 'Ada Lovelace',
    title: 'Java Developer',
    skills: ['Java'],
  })
})

afterAll(async () => {
  await db.delete(provenanceEvent).where(eq(provenanceEvent.teamId, teamId))
  await db.delete(provenanceEvent).where(eq(provenanceEvent.teamId, otherTeamId))
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, otherId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('provenance services against PostgreSQL', () => {
  it('stores a portable identity key and rejects cross-team consultants', async () => {
    const updated = await setCandidateIdentityRecord(scope, candidateId, {
      email: 'Ada@Example.com',
      phone: '+1 916 655 5661',
    })
    expect(updated.identityKey).toBe('email:ada@example.com')
    await expect(setCandidateIdentityRecord(other, candidateId, { email: 'x@y.com' })).rejects.toThrow()
  })

  it('records consent proof idempotently and enforces the 90-day hold', async () => {
    const input = {
      candidateId,
      clientName: 'Acme',
      scope: 'submission' as const,
      validFrom: daysAgo(10),
      rateUsd: 90,
      rtrNote: 'RTR saved with submission',
      sourceLabel: 'Owner bench',
    }
    const first = await createConsentProofRecord(scope, input)
    const second = await createConsentProofRecord(scope, input)
    expect(second.id).toBe(first.id)

    const held = await checkSubmissionHold(scope, { identityKey: 'email:ada@example.com', clientName: 'acme' })
    expect(held.held).toBe(true)
    expect(held.count).toBe(1)
    expect(held.until).not.toBeNull()

    const stale = await createConsentProofRecord(scope, {
      ...input,
      clientName: 'Stale Client',
      validFrom: daysAgo(100),
    })
    expect(stale.id).not.toBe(first.id)
    expect((await checkSubmissionHold(scope, { identityKey: 'email:ada@example.com', clientName: 'Stale Client' })).held).toBe(false)

    await revokeConsentProofRecord(scope, first.id)
    expect((await checkSubmissionHold(scope, { identityKey: 'email:ada@example.com', clientName: 'Acme' })).held).toBe(false)
  })

  it('exports and imports a bundle without reading the source team tables', async () => {
    await createConsentProofRecord(scope, {
      candidateId,
      clientName: 'Portable Client',
      scope: 'submission',
      validFrom: daysAgo(5),
    })
    const { bundle, checksum } = await exportProvenanceBundle(scope, { sourceLabel: 'Owner bench' })
    expect(bundle.records.some((record) => record.clientName === 'Portable Client')).toBe(true)

    const result = await importProvenanceBundle(other, { bundle, checksum })
    expect(result.checksum).toBe(checksum)
    expect(result.imported).toBeGreaterThan(0)

    const hold = await checkSubmissionHold(other, {
      identityKey: 'email:ada@example.com',
      clientName: 'Portable Client',
    })
    expect(hold.held).toBe(true)

    const before = (await listConsentProofRecords(other)).length
    await importProvenanceBundle(other, { bundle, checksum })
    expect((await listConsentProofRecords(other)).length).toBe(before)

    await expect(importProvenanceBundle(other, { bundle, checksum: 'a'.repeat(64) })).rejects.toThrow()
  })
})

describe('provenance hash chain against PostgreSQL', () => {
  const event = (suffix: string, patch: Partial<AppendEventInput> = {}): AppendEventInput => ({
    subjectType: 'consultant',
    subjectId: candidateId,
    eventType: 'test.recorded',
    payload: { field: 'rate', value: 90 },
    idempotencyKey: 'chain-test-' + suffix,
    ...patch,
  })

  it('appends genesis-linked events and stays idempotent by (teamId, idempotencyKey)', async () => {
    const first = await appendEvent(scope, event('first'))
    expect(first.prevHash).toBe(GENESIS_HASH)
    expect(first.hash).toBe(
      hashEvent(GENESIS_HASH, first.payload as Record<string, unknown>, first.occurredAt.toISOString(), first.actorId),
    )
    expect(first.actorId).toBe(scope.userId)
    expect(first.teamId).toBe(scope.teamId)

    // A retry with the same content returns the original row; a reused key with
    // different content is a caller bug, not a silent no-op.
    const duplicate = await appendEvent(scope, event('first'))
    expect(duplicate.id).toBe(first.id)
    await expect(
      appendEvent(scope, event('first', { payload: { field: 'rate', value: 999 } })),
    ).rejects.toThrow(/Idempotency key collision/)

    const second = await appendEvent(scope, event('second', { payload: { field: 'rate', value: 100 } }))
    expect(second.prevHash).toBe(first.hash)
    expect((await verifyChain(scope)).valid).toBe(true)
  })

  it('keeps team chains separate and never reads another team when replaying', async () => {
    const foreign = await appendEvent(other, event('foreign'))
    expect(foreign.prevHash).toBe(GENESIS_HASH)
    expect(foreign.teamId).toBe(otherTeamId)
    expect((await verifyChain(other)).valid).toBe(true)

    // Read before the tamper test mutates the first event's payload.
    const events = await replaySubject(scope, { subjectType: 'consultant', subjectId: candidateId })
    expect(events.length).toBeGreaterThan(0)
    expect(events.every((row) => row.teamId === teamId)).toBe(true)
    expect(latestValue(events, candidateId, 'value')).toBe(100)
  })

  it('derives the same idempotency key for a retried event', async () => {
    const input = event('derived', { idempotencyKey: undefined })
    const first = await appendEvent(scope, input)
    const retry = await appendEvent(scope, input)
    expect(retry.id).toBe(first.id)
    expect(first.idempotencyKey.startsWith('v1:consultant:')).toBe(true)
  })

  it('exports a bundle that verifies offline and rejects tampering', async () => {
    const bundle = await exportBundle(scope, { subjectType: 'consultant', subjectId: candidateId })
    expect(bundle.version).toBe(1)
    expect(bundle.events.length).toBeGreaterThan(0)
    expect(verifyBundle(bundle).valid).toBe(true)

    const tampered = structuredClone(bundle)
    tampered.events[0].payload.value = -1
    expect(verifyBundle(tampered).valid).toBe(false)
    expect(verifyBundle({ version: 1, events: [] }).valid).toBe(false)
  })

  it('writes in the caller transaction so a rollback leaves no event', async () => {
    await expect(
      db.transaction(async (tx) => {
        await appendEvent(scope, event('rollback'), tx)
        throw new Error('force rollback')
      }),
    ).rejects.toThrow('force rollback')

    const rows = await db
      .select({ id: provenanceEvent.id })
      .from(provenanceEvent)
      .where(eq(provenanceEvent.idempotencyKey, 'chain-test-rollback'))
    expect(rows).toEqual([])
  })

  // Must stay last: it mutates an earlier event's payload on purpose.
  it('fails verification after a payload is tampered directly in the table', async () => {
    await db
      .update(provenanceEvent)
      .set({ payload: { field: 'rate', value: -42 } })
      .where(eq(provenanceEvent.idempotencyKey, 'chain-test-first'))
    const verification = await verifyChain(scope)
    expect(verification.valid).toBe(false)
    expect(verification.reason).toBeTruthy()
  })
})

import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { activityEvent, bench, candidate, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { importCandidateRecords } from './import'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const benchName = 'Dup bench ' + ownerId.slice(0, 8)
const overflowBenchName = 'Overflow bench ' + ownerId.slice(0, 8)

beforeAll(async () => {
  await db.insert(user).values({ id: ownerId, name: 'Import Owner', email: 'import-owner-' + ownerId + '@example.test' })
  await db.insert(team).values({ id: teamId, name: 'Import team', createdById: ownerId })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'admin', isDefault: true })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(team).where(eq(team.id, teamId))
})

describe('importCandidateRecords against PostgreSQL', () => {
  it('skips duplicate names instead of importing them again', async () => {
    const headers = ['Full Name', 'Title']
    const rows = [
      ['Ada Lovelace', 'Java'],
      ['ada lovelace', 'Java'],
      ['Grace Hopper', 'Go'],
    ]
    const mapping = { 'Full Name': 'fullName', Title: 'title' }

    const first = await importCandidateRecords(scope, { headers, rows, mapping, newBenchName: benchName })
    expect(first).toMatchObject({ imported: 2, duplicates: 1 })

    const second = await importCandidateRecords(scope, { headers, rows, mapping, benchId: first.benchId })
    expect(second).toMatchObject({ imported: 0, duplicates: 3 })

    const stored = await db.select().from(candidate).where(eq(candidate.benchId, first.benchId))
    expect(stored).toHaveLength(2)

    // One audit event per batch, including the all-duplicate re-import.
    const batchRows = await db
      .select()
      .from(activityEvent)
      .where(
        and(eq(activityEvent.teamId, teamId), eq(activityEvent.kind, 'candidate.imported')),
      )
    type ImportMeta = { benchId: string; imported: number; duplicates: number; skipped: number }
    const metaOf = (row: (typeof batchRows)[number]): ImportMeta | null =>
      (row.metadata ?? null) as ImportMeta | null
    const batchEvents = batchRows.filter((row) => metaOf(row)?.benchId === first.benchId)
    expect(batchEvents).toHaveLength(2)

    const firstBatch = batchEvents.find((row) => metaOf(row)?.imported === 2)
    expect(metaOf(firstBatch!)).toEqual({
      benchId: first.benchId,
      imported: 2,
      duplicates: 1,
      skipped: 0,
    })
    expect(firstBatch?.summary).toContain('Imported 2 consultants')
    expect(firstBatch?.summary).toContain(benchName)
    expect(firstBatch?.summary).toContain('1 duplicates skipped')
    expect(firstBatch?.candidateId).toBeNull()

    const reimportBatch = batchEvents.find((row) => metaOf(row)?.imported === 0)
    expect(metaOf(reimportBatch!)).toEqual({
      benchId: first.benchId,
      imported: 0,
      duplicates: 3,
      skipped: 0,
    })
  })

  it('stores canonical LinkedIn and dedups it team-wide across benches', async () => {
    const headers = ['Full Name', 'Title', 'LinkedIn']
    const mapping = { 'Full Name': 'fullName', Title: 'title', LinkedIn: 'linkedinUrl' }
    const first = await importCandidateRecords(scope, {
      headers,
      rows: [['Linked Person', 'Java', 'https://m.linkedin.com/in/Linked-Person/?x=1']],
      mapping,
      newBenchName: 'Linked bench ' + ownerId.slice(0, 8),
    })
    expect(first).toMatchObject({ imported: 1, duplicates: 0 })

    const stored = await db.select().from(candidate).where(eq(candidate.benchId, first.benchId))
    expect(stored[0]?.linkedinUrl).toBe('https://www.linkedin.com/in/linked-person')
    expect(stored[0]?.identityKey).toBe('linkedin:linked-person')

    // Same LinkedIn (different name spelling, different bench) is a duplicate.
    const second = await importCandidateRecords(scope, {
      headers,
      rows: [['Different Name', 'Go', 'linkedin.com/in/linked-person']],
      mapping,
      newBenchName: 'Linked bench 2 ' + ownerId.slice(0, 8),
    })
    expect(second).toMatchObject({ imported: 0, duplicates: 1 })
  })

  it('rejects an out-of-range numeric cell before creating anything', async () => {
    const rows = Array.from({ length: 101 }, (_, i) => [
      'Overflow ' + i + ' ' + ownerId.slice(0, 6),
      'Dev',
      i === 100 ? '9999999999' : '5',
    ])
    await expect(
      importCandidateRecords(scope, {
        headers: ['Full Name', 'Title', 'Experience'],
        rows,
        mapping: { 'Full Name': 'fullName', Title: 'title', Experience: 'experienceYears' },
        newBenchName: overflowBenchName,
      }),
    ).rejects.toThrow(/out-of-range/)

    const benches = await db.select().from(bench).where(eq(bench.name, overflowBenchName))
    expect(benches).toHaveLength(0)
  })

  it('stores normalized email/phone, dedups team-wide by them, and drops invalid emails leniently', async () => {
    const headers = ['Full Name', 'Title', 'Email', 'Phone']
    const mapping = { 'Full Name': 'fullName', Title: 'title', Email: 'email', Phone: 'phone' }
    const benchA = 'Contact bench ' + ownerId.slice(0, 8)

    const first = await importCandidateRecords(scope, {
      headers,
      rows: [
        ['Contact Person', 'Java', 'Contact@Example.com', '+1 (555) 010-2030'],
        // Same email (different case) in the same sheet: duplicate, skipped.
        ['Contact Duplicate', 'Go', 'contact@example.com', ''],
        // Invalid email cell is dropped leniently; the row still imports.
        ['No Email Person', 'Rust', 'not-an-email', ''],
      ],
      mapping,
      newBenchName: benchA,
    })
    expect(first).toMatchObject({ imported: 2, duplicates: 1 })

    const stored = await db.select().from(candidate).where(eq(candidate.benchId, first.benchId))
    const contact = stored.find((row) => row.fullName === 'Contact Person')
    expect(contact?.email).toBe('contact@example.com')
    expect(contact?.phone).toBe('5550102030')
    expect(contact?.identityKey).toBe('email:contact@example.com')
    const noEmail = stored.find((row) => row.fullName === 'No Email Person')
    expect(noEmail?.email).toBeNull()
    expect(noEmail?.identityKey).toBeNull()

    // Same email on another bench (different name) is a team-wide duplicate.
    const byEmail = await importCandidateRecords(scope, {
      headers,
      rows: [['Other Name', 'Go', 'CONTACT@example.com', '']],
      mapping,
      newBenchName: 'Contact bench 2 ' + ownerId.slice(0, 8),
    })
    expect(byEmail).toMatchObject({ imported: 0, duplicates: 1 })

    // Same phone (reformatted) with a different email is also a team-wide duplicate.
    const byPhone = await importCandidateRecords(scope, {
      headers,
      rows: [['Phone Twin', 'Go', 'twin@example.com', '(555) 010-2030']],
      mapping,
      newBenchName: 'Contact bench 3 ' + ownerId.slice(0, 8),
    })
    expect(byPhone).toMatchObject({ imported: 0, duplicates: 1 })
  })
})

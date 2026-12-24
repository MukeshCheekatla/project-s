import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import {
  bench,
  candidate,
  communicationMessage,
  companyContact,
  team,
  teamMember,
  user,
} from '../../db/schema'
import type { TeamScope } from '../teams/server'
import {
  getDailyBenchBriefing,
  getHotlist,
  listVendorContactRecords,
  prepareHotlistEmail,
  upsertVendorContactRecord,
} from './service'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const candidateId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values({ id: ownerId, name: 'Bench Owner', email: `bench-${ownerId}@example.test` })
  await db.insert(team).values({ id: teamId, name: 'Bench team', createdById: ownerId })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'admin', isDefault: true })
  await db.insert(bench).values({ id: benchId, teamId, createdById: ownerId, name: 'Bench', fields: [] })
  await db.insert(candidate).values({
    id: candidateId, teamId, benchId, createdById: ownerId,
    fullName: 'Ada Lovelace', title: 'Java Developer', skills: ['Java', 'Spring'], availability: 'available', rateUsd: 90,
  })
})

afterAll(async () => {
  await db.delete(communicationMessage).where(eq(communicationMessage.teamId, teamId))
  await db.delete(companyContact).where(eq(companyContact.teamId, teamId))
  await db.delete(candidate).where(eq(candidate.id, candidateId))
  await db.delete(bench).where(eq(bench.id, benchId))
  await db.delete(teamMember).where(eq(teamMember.teamId, teamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, ownerId))
})

describe('bench sales against PostgreSQL', () => {
  it('lists an available consultant in the hotlist and produces the daily briefing', async () => {
    const hotlist = await getHotlist(scope, {})
    expect(hotlist.some((row) => row.consultantId === candidateId && row.marketableVia === 'own_bench')).toBe(true)
    const briefing = await getDailyBenchBriefing(scope, {})
    expect(briefing.availableConsultants).toBeGreaterThan(0)
    expect(briefing.vendorContacts).toBeGreaterThanOrEqual(0)
  })

  it('finds vendor contacts by search text', async () => {
    await upsertVendorContactRecord(scope, { firstName: 'Jane', email: `jane-${teamId}@example.test`, jobTitle: 'Recruiter' })
    const found = await listVendorContactRecords(scope, { q: 'Jane' })
    expect(found.some((row) => row.firstName === 'Jane')).toBe(true)
    const missing = await listVendorContactRecords(scope, { q: 'nobody-with-this-name' })
    expect(missing).toHaveLength(0)
  })

  it('prepares one hotlist email draft per vendor contact, without claiming to send', async () => {
    const prepared = await prepareHotlistEmail(scope, {})
    expect(prepared.consultants).toBeGreaterThan(0)
    expect(prepared.recipients.length).toBeGreaterThan(0)
    expect(prepared.body).toContain('Ada Lovelace')

    const drafts = await db.select().from(communicationMessage).where(eq(communicationMessage.teamId, teamId))
    expect(drafts.length).toBe(prepared.recipients.length)
    expect(drafts.every((row) => row.status === 'draft')).toBe(true)
  })
})

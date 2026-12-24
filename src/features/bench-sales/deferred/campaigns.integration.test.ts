/**
 * DEFERRED — moved here with the campaign code (2026-12-06), not deleted.
 * Kept passing to prove the deferred flow still works if it is ever revived.
 */
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../../db'
import {
  bench,
  candidate,
  client,
  communicationMessage,
  companyContact,
  marketingCampaign,
  marketingMessage,
  requirement,
  team,
  teamMember,
  user,
} from '../../../db/schema'
import type { TeamScope } from '../../teams/server'
import { upsertVendorContactRecord } from '../service'
import {
  approveCampaignRecord,
  createMarketingCampaignRecord,
  requestCampaignApprovalRecord,
  sendCampaignRecord,
} from './campaigns'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const candidateId = crypto.randomUUID()
const clientId = crypto.randomUUID()
const requirementId = crypto.randomUUID()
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
  await db.insert(client).values({ id: clientId, teamId, createdById: ownerId, name: 'Bench Client', kind: 'client' })
  await db.insert(requirement).values({
    id: requirementId, teamId, createdById: ownerId, title: 'Java Developer',
    clientId, skills: ['Java'], status: 'open', rateUsd: 100,
  })
})

afterAll(async () => {
  await db.delete(communicationMessage).where(eq(communicationMessage.teamId, teamId))
  await db.delete(marketingMessage).where(eq(marketingMessage.teamId, teamId))
  await db.delete(marketingCampaign).where(eq(marketingCampaign.teamId, teamId))
  await db.delete(companyContact).where(eq(companyContact.teamId, teamId))
  await db.delete(requirement).where(eq(requirement.id, requirementId))
  await db.delete(client).where(eq(client.id, clientId))
  await db.delete(candidate).where(eq(candidate.id, candidateId))
  await db.delete(bench).where(eq(bench.id, benchId))
  await db.delete(teamMember).where(eq(teamMember.teamId, teamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, ownerId))
})

describe('deferred marketing campaigns against PostgreSQL', () => {
  it('requires an approval bound to the exact draft before sending, and is idempotent', async () => {
    const contact = await upsertVendorContactRecord(scope, { firstName: 'Jane', email: `jane-${teamId}@example.test`, jobTitle: 'Recruiter' })
    const campaign = await createMarketingCampaignRecord(scope, {
      name: 'Java bench', consultantIds: [candidateId], contactIds: [contact.id], requirementIds: [requirementId],
    })
    await expect(sendCampaignRecord(scope, { campaignId: campaign.id })).rejects.toThrow(/approval/i)

    await requestCampaignApprovalRecord(scope, { campaignId: campaign.id })
    await approveCampaignRecord(scope, { campaignId: campaign.id })
    const first = await sendCampaignRecord(scope, { campaignId: campaign.id })
    expect(first.sent).toBe(1)
    const second = await sendCampaignRecord(scope, { campaignId: campaign.id })
    expect(second.alreadySent).toBe(true)

    const messages = await db.select().from(communicationMessage).where(and(eq(communicationMessage.teamId, teamId), eq(communicationMessage.campaignId, campaign.id)))
    expect(messages).toHaveLength(1)
    expect(messages[0]?.body).toContain('Ada Lovelace')
  })

  it('invalidates approval when a draft is changed after approval', async () => {
    const contact = await upsertVendorContactRecord(scope, { firstName: 'John', email: `john-${teamId}@example.test` })
    const campaign = await createMarketingCampaignRecord(scope, {
      name: 'Changed bench', consultantIds: [candidateId], contactIds: [contact.id],
    })
    await requestCampaignApprovalRecord(scope, { campaignId: campaign.id })
    await db.update(marketingMessage).set({ body: 'Changed after approval' }).where(eq(marketingMessage.campaignId, campaign.id))
    await expect(approveCampaignRecord(scope, { campaignId: campaign.id })).rejects.toThrow(/changed/i)
  })
})

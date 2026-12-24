import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { marketingCampaign, marketingRecipient, responseEvent, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { listResponses, logResponse } from './service'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const campaignId = crypto.randomUUID()
const recipientId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const otherScope: TeamScope = { teamId: otherTeamId, userId: ownerId, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values({ id: ownerId, name: 'Response Owner', email: `response-${ownerId}@example.test` })
  await db.insert(team).values({ id: teamId, name: 'Response team', createdById: ownerId })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'admin', isDefault: true })
  await db.insert(marketingCampaign).values({
    id: campaignId,
    teamId,
    createdById: ownerId,
    name: 'Java bench',
    campaignType: 'hotlist',
    status: 'sent',
  })
  await db.insert(marketingRecipient).values({
    id: recipientId,
    teamId,
    campaignId,
    consultantId: null,
    contactId: null,
    requirementId: null,
    status: 'sent',
  })
})

afterAll(async () => {
  await db.delete(responseEvent).where(eq(responseEvent.teamId, teamId))
  await db.delete(marketingRecipient).where(eq(marketingRecipient.teamId, teamId))
  await db.delete(marketingCampaign).where(eq(marketingCampaign.teamId, teamId))
  await db.delete(teamMember).where(eq(teamMember.teamId, teamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, ownerId))
})

describe('campaign responses against PostgreSQL', () => {
  it('logs a positive vendor reply against the exact recipient', async () => {
    const row = await logResponse(scope, {
      campaignId,
      recipientId,
      channel: 'email',
      direction: 'inbound',
      outcome: 'positive',
      rawRef: 'provider-msg-1',
      note: 'Interested, please share the profile',
    })
    expect(row.campaignId).toBe(campaignId)
    expect(row.recipientId).toBe(recipientId)
    expect(row.outcome).toBe('positive')

    const [recipient] = await db
      .select()
      .from(marketingRecipient)
      .where(eq(marketingRecipient.id, recipientId))
    expect(recipient?.status).toBe('responded_positive')
    expect(recipient?.responseAt).not.toBeNull()

    const history = await listResponses(scope, { campaignId })
    expect(history).toHaveLength(1)
  })

  it('is idempotent for the same provider reference', async () => {
    const again = await logResponse(scope, {
      campaignId,
      recipientId,
      channel: 'email',
      direction: 'inbound',
      outcome: 'negative',
      rawRef: 'provider-msg-1',
      note: 'Changed retry payload must not duplicate',
    })
    const rows = await db
      .select()
      .from(responseEvent)
      .where(and(eq(responseEvent.teamId, teamId), eq(responseEvent.campaignId, campaignId)))
    expect(rows).toHaveLength(1)
    expect(again.id).toBe(rows[0]?.id)
  })

  it('rejects another team campaign recipient', async () => {
    await expect(
      logResponse(otherScope, {
        campaignId,
        recipientId,
        channel: 'email',
        direction: 'inbound',
        outcome: 'positive',
      }),
    ).rejects.toThrow()
  })
})
/**
 * DEFERRED — moved here, not deleted (founder decision, 2026-12-06).
 * The per-recipient marketing-campaign flow (draft -> approval hash -> outbox
 * "send") was overbuilt: no mail transport existed behind it, and consultant x
 * contact cross-product campaigns match no real bench-sales product.
 * The active flow is the daily hotlist broadcast in ../service.ts
 * (prepareHotlistEmail), modelled on Ceipal/Bullhorn hotlist practice.
 * Tables (marketingCampaign/Recipient/Message, approvalRequest, outboxEvent)
 * stay in the schema untouched. Revisit only if a real mailer is wired up.
 * Known issues kept as-is for now: only requirementIds[0] is used per
 * recipient; sendCampaignRecord records rows instead of delivering mail.
 */
import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../../db'
import {
  approvalRequest,
  candidate,
  communicationMessage,
  companyContact,
  marketingCampaign,
  marketingMessage,
  marketingRecipient,
  outboxEvent,
  requirement,
  responseEvent,
} from '../../../db/schema'
import { appendActivity } from '../../activity/server'
import { appendEvent } from '../../provenance/server'
import { campaignSent } from '../../provenance'
import type { TeamScope } from '../../teams/server'

import { ownIds, requireOwn } from '../ownership'
import { buildMarketingMessage, payloadHash } from '../domain'

const text = (max: number) => z.string().trim().min(1).max(max)
const id = () => z.string().trim().min(1)

export const createCampaignSchema = z.strictObject({
  name: text(160),
  consultantIds: z.array(id()).min(1).max(100),
  contactIds: z.array(id()).min(1).max(100),
  requirementIds: z.array(id()).max(100).optional().default([]),
  campaignType: text(60).optional().default('hotlist'),
})

export const campaignIdSchema = z.strictObject({ campaignId: id() })

export const dailyBriefingSchema = z.strictObject({
  date: z.string().datetime().optional(),
})


export type CreateCampaignInput = z.input<typeof createCampaignSchema>

/** Recompute the approved shape from stored rows; a stale hash never authorizes a send. */
async function currentPayloadHash(executor: Pick<typeof db, 'select'>, campaignId: string) {
  const recipients = await executor.select().from(marketingRecipient).where(eq(marketingRecipient.campaignId, campaignId))
  const messages = await executor.select().from(marketingMessage).where(eq(marketingMessage.campaignId, campaignId))
  return payloadHash({
    campaignId,
    recipients: recipients.map((row) => ({ id: row.id, consultantId: row.consultantId, contactId: row.contactId, requirementId: row.requirementId })),
    messages: messages.map((row) => ({ recipientId: row.recipientId, subject: row.subject, body: row.body })),
  })
}

/** Draft campaign: no message is sent until an approval exists and its hash matches. */
export async function createMarketingCampaignRecord(scope: TeamScope, input: CreateCampaignInput) {
  const parsed = createCampaignSchema.parse(input)
  const [ownConsultants, ownContacts, ownRequirements] = await Promise.all([
    ownIds(scope, 'consultant', parsed.consultantIds),
    ownIds(scope, 'contact', parsed.contactIds),
    ownIds(scope, 'requirement', parsed.requirementIds),
  ])
  requireOwn(parsed.consultantIds, ownConsultants, 'consultant')
  requireOwn(parsed.contactIds, ownContacts, 'vendor contact')
  requireOwn(parsed.requirementIds, ownRequirements, 'requirement')

  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .insert(marketingCampaign)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        name: parsed.name,
        campaignType: parsed.campaignType,
        status: 'draft',
      })
      .returning()

    const drafts: Array<{ recipientId: string; consultantId: string; contactId: string; requirementId: string | null; subject: string; body: string }> = []
    for (const consultantId of parsed.consultantIds) {
      for (const contactId of parsed.contactIds) {
        const [consultant] = await tx
          .select({ fullName: candidate.fullName, title: candidate.title, skills: candidate.skills, location: candidate.location, rateUsd: candidate.rateUsd })
          .from(candidate)
          .where(eq(candidate.id, consultantId))
          .limit(1)
        const [contact] = await tx.select().from(companyContact).where(eq(companyContact.id, contactId)).limit(1)
        const [job] = parsed.requirementIds.length
          ? await tx.select().from(requirement).where(eq(requirement.id, parsed.requirementIds[0]!)).limit(1)
          : [undefined]
        if (!consultant || !contact) continue
        const message = buildMarketingMessage({
          contactFirstName: contact.firstName,
          consultantName: consultant.fullName,
          consultantTitle: consultant.title,
          skills: consultant.skills,
          location: consultant.location,
          rateUsd: consultant.rateUsd,
          requirementTitle: job?.title ?? 'open jobs',
          requirementLocation: job?.location ?? null,
        })
        const [recipient] = await tx
          .insert(marketingRecipient)
          .values({
            id: crypto.randomUUID(),
            teamId: scope.teamId,
            campaignId: campaign.id,
            consultantId,
            contactId,
            requirementId: job?.id ?? null,
          })
          .returning()
        await tx.insert(marketingMessage).values({
          id: crypto.randomUUID(),
          teamId: scope.teamId,
          campaignId: campaign.id,
          recipientId: recipient.id,
          subject: message.subject,
          body: message.body,
        })
        drafts.push({ recipientId: recipient.id, consultantId, contactId, requirementId: job?.id ?? null, ...message })
      }
    }

    const hash = payloadHash({ campaignId: campaign.id, recipients: drafts })
    await tx.update(marketingCampaign).set({ payloadHash: hash }).where(eq(marketingCampaign.id, campaign.id))
    await appendActivity(scope, {
      kind: 'campaign.created',
      summary: `Marketing campaign ${campaign.name} drafted`,
      metadata: { campaignId: campaign.id, recipients: drafts.length },
    }, tx)
    return { ...campaign, payloadHash: hash, recipients: drafts.length }
  })
}

export async function requestCampaignApprovalRecord(scope: TeamScope, input: unknown) {
  const { campaignId } = campaignIdSchema.parse(input)
  return db.transaction(async (tx) => {
    const [campaign] = await tx.select().from(marketingCampaign).where(and(eq(marketingCampaign.id, campaignId), eq(marketingCampaign.teamId, scope.teamId))).limit(1)
    if (!campaign) throw new Error('Campaign not found for this team')
    if (campaign.status !== 'draft') throw new Error('Only a draft campaign can request approval')

    const recipients = await tx.select().from(marketingRecipient).where(eq(marketingRecipient.campaignId, campaign.id))
    const messages = await tx.select().from(marketingMessage).where(eq(marketingMessage.campaignId, campaign.id))
    const actionPayload = {
      campaignId: campaign.id,
      recipients: recipients.map((row) => ({ id: row.id, consultantId: row.consultantId, contactId: row.contactId, requirementId: row.requirementId })),
      messages: messages.map((row) => ({ recipientId: row.recipientId, subject: row.subject, body: row.body })),
    }
    const hash = payloadHash(actionPayload)
    const [approval] = await tx.insert(approvalRequest).values({
      id: crypto.randomUUID(),
      teamId: scope.teamId,
      requestedById: scope.userId,
      actionType: 'campaign.send',
      entityType: 'marketingCampaign',
      entityId: campaign.id,
      actionPayload,
      payloadHash: hash,
    }).returning()
    await tx.update(marketingCampaign).set({ status: 'pending_approval', payloadHash: hash }).where(eq(marketingCampaign.id, campaign.id))
    await appendActivity(scope, {
      kind: 'campaign.approval_requested',
      summary: `Approval requested for campaign ${campaign.name}`,
      metadata: { campaignId: campaign.id, approvalId: approval.id },
    }, tx)
    return approval
  })
}

/** Approval is bound to an exact payload. Any changed recipient or draft is rejected. */
export async function approveCampaignRecord(scope: TeamScope, input: unknown) {
  const { campaignId } = campaignIdSchema.parse(input)
  return db.transaction(async (tx) => {
    const [campaign] = await tx.select().from(marketingCampaign).where(and(eq(marketingCampaign.id, campaignId), eq(marketingCampaign.teamId, scope.teamId))).limit(1)
    if (!campaign) throw new Error('Campaign not found for this team')
    const [approval] = await tx.select().from(approvalRequest).where(and(eq(approvalRequest.teamId, scope.teamId), eq(approvalRequest.entityId, campaign.id), eq(approvalRequest.actionType, 'campaign.send'))).orderBy(desc(approvalRequest.createdAt)).limit(1)
    if (!approval) throw new Error('No approval request for this campaign')
    if (approval.status !== 'pending') throw new Error('Approval is no longer pending')
    const currentHash = await currentPayloadHash(tx, campaign.id)
    if (approval.payloadHash !== currentHash) throw new Error('Campaign changed after approval; request a new approval')

    await tx.update(approvalRequest).set({ status: 'approved', approvedById: scope.userId, approvedAt: new Date(), updatedAt: new Date() }).where(eq(approvalRequest.id, approval.id))
    await tx.update(marketingCampaign).set({ status: 'approved' }).where(eq(marketingCampaign.id, campaign.id))
    await appendActivity(scope, {
      kind: 'campaign.approved',
      summary: `Campaign ${campaign.name} approved`,
      metadata: { campaignId: campaign.id, approvalId: approval.id, approvedBy: scope.userId },
    }, tx)
    return approval
  })
}

/** Outbox + idempotency key: retries never duplicate sends. No network call here. */
export async function sendCampaignRecord(scope: TeamScope, input: unknown) {
  const { campaignId } = campaignIdSchema.parse(input)
  return db.transaction(async (tx) => {
    const [campaign] = await tx.select().from(marketingCampaign).where(and(eq(marketingCampaign.id, campaignId), eq(marketingCampaign.teamId, scope.teamId))).limit(1)
    if (!campaign) throw new Error('Campaign not found for this team')
    if (campaign.status === 'sent') return { campaignId, sent: 0, alreadySent: true }

    const [approval] = await tx.select().from(approvalRequest).where(and(eq(approvalRequest.teamId, scope.teamId), eq(approvalRequest.entityId, campaign.id), eq(approvalRequest.actionType, 'campaign.send'))).orderBy(desc(approvalRequest.createdAt)).limit(1)
    if (!approval || approval.status !== 'approved') throw new Error('Campaign has no active approval')
    const currentHash = await currentPayloadHash(tx, campaign.id)
    if (approval.payloadHash !== currentHash) throw new Error('Campaign changed after approval; request a new approval')

    const recipients = await tx.select().from(marketingRecipient).where(eq(marketingRecipient.campaignId, campaign.id))
    const messages = await tx.select().from(marketingMessage).where(eq(marketingMessage.campaignId, campaign.id))
    const idempotencyKey = `campaign.send:${campaign.id}`
    const existing = await tx.select().from(outboxEvent).where(and(eq(outboxEvent.teamId, scope.teamId), eq(outboxEvent.idempotencyKey, idempotencyKey))).limit(1)
    if (!existing.length) {
      await tx.insert(outboxEvent).values({ id: crypto.randomUUID(), teamId: scope.teamId, eventType: 'campaign.send', payload: { campaignId }, idempotencyKey })
    }

    let sent = 0
    for (const message of messages) {
      const recipient = recipients.find((row) => row.id === message.recipientId)
      if (!recipient) continue
      await tx.insert(communicationMessage).values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        channel: 'email',
        direction: 'outbound',
        contactId: recipient.contactId,
        consultantId: recipient.consultantId,
        campaignId: campaign.id,
        subject: message.subject,
        body: message.body,
        externalMessageId: `campaign:${campaign.id}:${message.id}`,
        status: 'sent',
        sentAt: new Date(),
      })
      await tx.update(marketingMessage).set({ status: 'sent', externalId: `campaign:${campaign.id}:${message.id}` }).where(eq(marketingMessage.id, message.id))
      await tx.update(marketingRecipient).set({ status: 'sent', sentAt: new Date() }).where(eq(marketingRecipient.id, recipient.id))
      sent++
    }
    await tx.update(marketingCampaign).set({ status: 'sent', sentAt: new Date() }).where(eq(marketingCampaign.id, campaign.id))
    await appendActivity(scope, {
      kind: 'campaign.sent',
      summary: `Campaign ${campaign.name} sent to ${sent} recipients`,
      metadata: { campaignId: campaign.id, sent },
    }, tx)
    await appendEvent(scope, campaignSent({ campaignId: campaign.id, sent, approvalId: approval.id }), tx)
    return { campaignId, sent, alreadySent: false }
  })
}

export async function trackCampaignResponses(scope: TeamScope, input: unknown) {
  const { campaignId } = campaignIdSchema.parse(input)
  const [campaign] = await db.select().from(marketingCampaign).where(and(eq(marketingCampaign.id, campaignId), eq(marketingCampaign.teamId, scope.teamId))).limit(1)
  if (!campaign) throw new Error('Campaign not found for this team')
  const events = await db.select().from(responseEvent).where(and(eq(responseEvent.teamId, scope.teamId), eq(responseEvent.campaignId, campaignId)))
  const recipients = await db.select().from(marketingRecipient).where(eq(marketingRecipient.campaignId, campaignId))
  return {
    campaignId,
    recipients: recipients.length,
    responses: events.length,
    respondedRecipients: recipients.filter((row) => row.responseAt).length,
    recent: events.slice(0, 20).map((row) => ({ id: row.id, channel: row.channel, outcome: row.outcome, occurredAt: row.occurredAt })),
  }
}


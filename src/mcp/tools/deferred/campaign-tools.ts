/**
 * DEFERRED — moved here, not deleted (2026-12-06). Not registered in
 * src/mcp/tools/index.ts. Re-register only when a real mail transport exists
 * behind send_campaign; see @/features/bench-sales/deferred/campaigns.ts.
 */
import { z } from 'zod'

import {
  approveCampaignRecord,
  createMarketingCampaignRecord,
  requestCampaignApprovalRecord,
  sendCampaignRecord,
  trackCampaignResponses,
} from '@/features/bench-sales/deferred/campaigns'

import { defineTool, id, roleSets } from '../shared'

const name = (max: number) => z.string().trim().min(1).max(max)
const campaign = { campaignId: id() }

export const deferredCampaignTools = [
  defineTool({
    name: 'create_marketing_campaign',
    description: 'Create a draft campaign with personalized email drafts. Nothing is sent by this tool.',
    schema: z.strictObject({
      name: name(160),
      consultantIds: z.array(id()).min(1).max(100),
      contactIds: z.array(id()).min(1).max(100),
      requirementIds: z.array(id()).max(100).optional().default([]),
      campaignType: name(60).optional().default('hotlist'),
    }),
    roles: roleSets.bsr,
    run: ({ scope }, input) => createMarketingCampaignRecord(scope, input),
  }),
  defineTool({
    name: 'request_campaign_approval',
    description: 'Bind an exact campaign payload to an approval request.',
    schema: z.strictObject(campaign),
    roles: roleSets.bsr,
    run: ({ scope }, input) => requestCampaignApprovalRecord(scope, input),
  }),
  defineTool({
    name: 'approve_campaign',
    description: 'Human approval of an exact campaign payload. Changing a recipient or draft invalidates it.',
    schema: z.strictObject(campaign),
    roles: [...roleSets.bsr, ...roleSets.operator],
    run: ({ scope }, input) => approveCampaignRecord(scope, input),
  }),
  defineTool({
    name: 'send_campaign',
    description: 'Send an approved campaign through the recorded outbox. Retries never duplicate sends.',
    schema: z.strictObject(campaign),
    roles: [...roleSets.bsr, ...roleSets.operator],
    run: ({ scope }, input) => sendCampaignRecord(scope, input),
  }),
  defineTool({
    name: 'track_campaign_responses',
    description: 'Summarize recorded responses for a campaign.',
    schema: z.strictObject(campaign),
    roles: [...roleSets.bsr, ...roleSets.tr],
    run: ({ scope }, input) => trackCampaignResponses(scope, input),
  }),
]

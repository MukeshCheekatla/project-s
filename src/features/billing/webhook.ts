/**
 * Polar webhook endpoint logic (server-only). The route stays public and
 * unauthenticated: the Standard Webhooks signature over the raw body is
 * the authentication. Verification happens before any database write;
 * application of the event is idempotent on webhook-id.
 */
import { webhooks } from '@polar-sh/sdk/2026-10'

import { normalizeBillingStatus } from './index'
import { requirePolarWebhookSecret } from './polar'
import { recordPolarWebhookEvent, type NormalizedPolarSubscription } from './service'

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function strValue(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function intValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0
}

function dateValue(value: unknown): Date | null {
  if (typeof value !== 'string') return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function normalizeSubscription(data: Record<string, unknown>): NormalizedPolarSubscription | null {
  const customer = asRecord(data.customer)
  const metadata = asRecord(data.metadata)
  const teamId =
    strValue(customer.external_id) ??
    strValue(metadata.team_id) ??
    strValue(asRecord(customer.metadata).team_id)
  const subscriptionId = strValue(data.id)
  if (!teamId || !subscriptionId) return null

  return {
    teamId,
    polarCustomerId: strValue(customer.id),
    polarSubscriptionId: subscriptionId,
    polarProductId: strValue(data.product_id),
    status: normalizeBillingStatus(data.status),
    seats: intValue(data.seats),
    currentPeriodEnd: dateValue(data.current_period_end),
    cancelAtPeriodEnd: data.cancel_at_period_end === true,
    trialEndsAt: dateValue(data.trial_end) ?? dateValue(data.trial_ends_at),
  }
}

export async function handlePolarWebhook(request: Request): Promise<Response> {
  let secret: string
  try {
    secret = requirePolarWebhookSecret()
  } catch {
    return Response.json({ error: 'Billing webhook is not configured' }, { status: 500 })
  }

  const body = await request.text()
  const headers = {
    'webhook-id': request.headers.get('webhook-id') ?? '',
    'webhook-timestamp': request.headers.get('webhook-timestamp') ?? '',
    'webhook-signature': request.headers.get('webhook-signature') ?? '',
  }

  let event: webhooks.WebhookPayload
  try {
    event = await webhooks.validateEvent(body, headers, secret)
  } catch (error) {
    if (error instanceof webhooks.PolarWebhookVerificationError) {
      return Response.json({ received: false }, { status: 403 })
    }
    if (error instanceof webhooks.PolarWebhookUnknownTypeError) {
      // Signed, but unknown to this SDK version: ack so Polar stops retrying.
      return Response.json({ received: true }, { status: 202 })
    }
    if (error instanceof webhooks.PolarWebhookError) {
      return Response.json({ received: false }, { status: 400 })
    }
    throw error
  }

  const payload = event as unknown as { type: string; data: Record<string, unknown> }
  const subscription = payload.type.startsWith('subscription.')
    ? normalizeSubscription(payload.data)
    : null
  const revokedTeamId =
    payload.type === 'customer.deleted' ? strValue(payload.data.external_id) : null

  await recordPolarWebhookEvent({
    webhookId: headers['webhook-id'],
    eventType: payload.type,
    payload: asRecord(event),
    subscription,
    revokedTeamId,
  })

  return Response.json({ received: true }, { status: 202 })
}
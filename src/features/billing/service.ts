import { and, count, eq, gt, lt, lte, sql } from 'drizzle-orm'

import { db } from '../../db'
import { activityEvent, billingWebhookEvent, team, teamBilling, teamMember, user } from '../../db/schema'
import { appendActivity } from '../activity/server'
import { requireAdmin, type TeamScope } from '../teams/server'
import {
  FREE_SEAT_LIMIT,
  TRIAL_DAYS,
  normalizeBillingStatus,
  resolveEntitlement,
  trialEndsAtFor,
  type BillingInterval,
  type BillingStatus,
  type Entitlement,
} from './index'
import { appBaseUrl } from '../../lib/app-url'
import { sendEmail } from '../../lib/email'
import { createPolarClient, productIdForInterval } from './polar'

export type BillingOverview = {
  status: BillingStatus | null
  /** Includes 'free_tier': full access for teams of at most FREE_SEAT_LIMIT members per billing/index with no active subscription. */
  entitlement: Entitlement
  /** Team members = billable seats at checkout time. */
  memberCount: number
  /** Purchased seats, fixed at checkout scale; raised later only via the Polar portal. */
  seats: number
  /** True when a purchased seat count exists and members exceed it (trial teams have seats 0 and never exceed). */
  seatsExceeded: boolean
  /** Members beyond purchased seats (0 on trial/no-subscription teams). */
  extraMembers: number
  trialEndsAt: Date | null
  currentPeriodEnd: Date | null
  cancelAtPeriodEnd: boolean
  hasSubscription: boolean
}

async function countTeamMembers(teamId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(teamMember)
    .where(eq(teamMember.teamId, teamId))
  return row?.value ?? 0
}

/** Flat billing+team row for the overview; billing columns are null when the team has no billing row yet. */
type BillingOverviewQueryRow = {
  teamCreatedAt: Date
  status: BillingStatus | null
  seats: number | null
  trialEndsAt: Date | null
  currentPeriodEnd: Date | null
  cancelAtPeriodEnd: boolean | null
  polarSubscriptionId: string | null
  memberCount: number
}

function toOverview(row: BillingOverviewQueryRow, now: Date): BillingOverview {
  const status = row.status ?? null
  const seats = row.seats ?? 0
  const trialEndsAt = row.trialEndsAt ?? trialEndsAtFor(row.teamCreatedAt)
  const currentPeriodEnd = row.currentPeriodEnd ?? null
  return {
    status,
    entitlement: resolveEntitlement({
      status,
      trialEndsAt,
      currentPeriodEnd,
      memberCount: row.memberCount,
      now,
    }),
    memberCount: row.memberCount,
    seats,
    seatsExceeded: seats > 0 && row.memberCount > seats,
    extraMembers: seats > 0 ? Math.max(0, row.memberCount - seats) : 0,
    trialEndsAt,
    currentPeriodEnd,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd ?? false,
    hasSubscription: Boolean(row.polarSubscriptionId),
  }
}

/**
 * Current billing state for the session team. Before any webhook arrives
 * there is no row: the team is on the card-less trial counted from creation.
 */
export async function getBillingOverviewRecord(
  scope: TeamScope,
  now: Date = new Date(),
): Promise<BillingOverview> {
  // One round-trip: team + billing (left join) + member count subquery.
  // This runs on every gated write, so it must stay a single statement.
  const [row] = await db
    .select({
      teamCreatedAt: team.createdAt,
      status: teamBilling.status,
      seats: teamBilling.seats,
      trialEndsAt: teamBilling.trialEndsAt,
      currentPeriodEnd: teamBilling.currentPeriodEnd,
      cancelAtPeriodEnd: teamBilling.cancelAtPeriodEnd,
      polarSubscriptionId: teamBilling.polarSubscriptionId,
      memberCount: sql<number>`(select count(*)::int from ${teamMember} where ${teamMember.teamId} = ${team.id})`,
    })
    .from(team)
    .leftJoin(teamBilling, eq(teamBilling.teamId, team.id))
    .where(eq(team.id, scope.teamId))
    .limit(1)
  if (!row) throw new Error('Team not found')
  return toOverview(row, now)
}

/**
 * Gate for future write paths: throws when the team is read-only.
 * Billing owns the rule (resolveEntitlement); services call this before writes.
 */
export async function assertTeamCanWrite(scope: TeamScope, now: Date = new Date()): Promise<void> {
  const overview = await getBillingOverviewRecord(scope, now)
  if (overview.entitlement.access === 'read_only') {
    throw new Error(
      'This workspace is read-only because its trial has ended or its subscription is not active. A company admin can subscribe on the Billing page.',
    )
  }
}

const TRIAL_REMINDER_KIND = 'billing.trial_reminder_sent'
const TRIAL_EXPIRED_REMINDER_KIND = 'billing.expired_reminder_sent'
const TRIAL_REMINDER_WINDOW_DAYS = 3
const DAY_MS = 24 * 60 * 60 * 1000

const trialEndDateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

/**
 * Daily lifecycle job (Cloudflare cron via the cloudflare:scheduled hook):
 * email the owner of each team whose trial ends within 3 days. Best-effort
 * per team — a failure for one team never stops the rest. Dedupe is the
 * activity log: a 'billing.trial_reminder_sent' row whose metadata carries
 * this trial's end, so re-runs never re-email the same trial. Only a
 * successfully sent email is recorded; unsent teams retry on the next run.
 */
export async function sendTrialEndingReminders(now: Date = new Date()) {
  const windowEnd = new Date(now.getTime() + TRIAL_REMINDER_WINDOW_DAYS * DAY_MS)
  // Same trial derivation as the overview: explicit billing trial end, else
  // team creation + TRIAL_DAYS. Owner + memberCount ride along in one query.
  const trialEndsAtExpr = sql<Date>`coalesce(${teamBilling.trialEndsAt}, ${team.createdAt} + ${`${TRIAL_DAYS} days`}::interval)`
  const candidates = await db
    .select({
      teamId: team.id,
      teamCreatedAt: team.createdAt,
      ownerUserId: teamMember.userId,
      ownerEmail: user.email,
      status: teamBilling.status,
      seats: teamBilling.seats,
      trialEndsAt: teamBilling.trialEndsAt,
      currentPeriodEnd: teamBilling.currentPeriodEnd,
      cancelAtPeriodEnd: teamBilling.cancelAtPeriodEnd,
      polarSubscriptionId: teamBilling.polarSubscriptionId,
      memberCount: sql<number>`(select count(*)::int from ${teamMember} where ${teamMember.teamId} = ${team.id})`,
    })
    .from(team)
    .leftJoin(teamBilling, eq(teamBilling.teamId, team.id))
    .innerJoin(teamMember, and(eq(teamMember.teamId, team.id), eq(teamMember.role, 'owner')))
    .innerJoin(user, eq(user.id, teamMember.userId))
    .where(and(gt(trialEndsAtExpr, now), lte(trialEndsAtExpr, windowEnd)))

  let sent = 0
  let skipped = 0
  for (const row of candidates) {
    try {
      const overview = toOverview(row, now)
      // Subscribed, past-due-grace and revoked teams are not plain trials.
      if (overview.entitlement.reason !== 'trial') {
        skipped++
        continue
      }
      const trialEndsAt = overview.trialEndsAt
      if (!trialEndsAt) {
        skipped++
        continue
      }
      const trialEndsAtIso = trialEndsAt.toISOString()
      const [seen] = await db
        .select({ id: activityEvent.id })
        .from(activityEvent)
        .where(
          and(
            eq(activityEvent.teamId, row.teamId),
            eq(activityEvent.kind, TRIAL_REMINDER_KIND),
            sql`${activityEvent.metadata} ->> 'trialEndsAt' = ${trialEndsAtIso}`,
          ),
        )
        .limit(1)
      if (seen) {
        skipped++
        continue
      }
      const trialEndLabel = trialEndDateFormat.format(trialEndsAt)
      const freeNote =
        overview.memberCount <= FREE_SEAT_LIMIT
          ? `\nGood news: teams up to ${FREE_SEAT_LIMIT} members keep full access free after the trial — no card required. You have ${overview.memberCount} of ${FREE_SEAT_LIMIT} members.\n`
          : ''
      const result = await sendEmail({
        to: row.ownerEmail,
        subject: `Your Project S trial ends ${trialEndLabel}`,
        text: `Your Project S free trial ends on ${trialEndLabel}.\n${freeNote}\nSubscribe before then to keep writing without interruption: ${appBaseUrl()}/billing\n`,
      })
      if (!result.sent) {
        skipped++
        continue
      }
      await appendActivity(
        { teamId: row.teamId, userId: row.ownerUserId },
        {
          kind: TRIAL_REMINDER_KIND,
          summary: `Trial-ending reminder emailed to the owner (trial ends ${trialEndLabel})`,
          metadata: { trialEndsAt: trialEndsAtIso, memberCount: overview.memberCount },
        },
      )
      sent++
    } catch (cause) {
      skipped++
      console.warn('[billing] trial reminder failed for team', {
        teamId: row.teamId,
        error: cause instanceof Error ? cause.message : 'unknown error',
      })
    }
  }
  return { sent, skipped }
}

/**
 * Daily lifecycle job (same cron as sendTrialEndingReminders): email the
 * owner of each team whose trial has expired and is now read-only. Only
 * teams above the free-tier limit are emailed — at FREE_SEAT_LIMIT members
 * or fewer the entitlement resolves to free_tier full access, never a
 * paywall nag. Revoked subscriptions are excluded (their no_subscription
 * is a provider termination, not an expired trial); incomplete/canceled
 * rows count only on their trial basis (derived trial end in the past).
 * Best-effort per team; dedupe mirrors the trial-ending job via the
 * activity log.
 */
export async function sendTrialExpiredReminders(now: Date = new Date()) {
  // Same trial derivation as the overview: explicit billing trial end, else
  // team creation + TRIAL_DAYS. Owner + memberCount ride along in one query.
  const trialEndsAtExpr = sql<Date>`coalesce(${teamBilling.trialEndsAt}, ${team.createdAt} + ${`${TRIAL_DAYS} days`}::interval)`
  const candidates = await db
    .select({
      teamId: team.id,
      teamCreatedAt: team.createdAt,
      ownerUserId: teamMember.userId,
      ownerEmail: user.email,
      status: teamBilling.status,
      seats: teamBilling.seats,
      trialEndsAt: teamBilling.trialEndsAt,
      currentPeriodEnd: teamBilling.currentPeriodEnd,
      cancelAtPeriodEnd: teamBilling.cancelAtPeriodEnd,
      polarSubscriptionId: teamBilling.polarSubscriptionId,
      memberCount: sql<number>`(select count(*)::int from ${teamMember} where ${teamMember.teamId} = ${team.id})`,
    })
    .from(team)
    .leftJoin(teamBilling, eq(teamBilling.teamId, team.id))
    .innerJoin(teamMember, and(eq(teamMember.teamId, team.id), eq(teamMember.role, 'owner')))
    .innerJoin(user, eq(user.id, teamMember.userId))
    .where(lt(trialEndsAtExpr, now))

  let sent = 0
  let skipped = 0
  for (const row of candidates) {
    try {
      const overview = toOverview(row, now)
      const trialEndsAt = overview.trialEndsAt
      if (
        overview.entitlement.access !== 'read_only' ||
        (overview.entitlement.reason !== 'trial_expired' &&
          overview.entitlement.reason !== 'no_subscription') ||
        overview.status === 'revoked' ||
        !trialEndsAt ||
        trialEndsAt.getTime() >= now.getTime() ||
        overview.memberCount <= FREE_SEAT_LIMIT
      ) {
        skipped++
        continue
      }
      const trialEndsAtIso = trialEndsAt.toISOString()
      const [seen] = await db
        .select({ id: activityEvent.id })
        .from(activityEvent)
        .where(
          and(
            eq(activityEvent.teamId, row.teamId),
            eq(activityEvent.kind, TRIAL_EXPIRED_REMINDER_KIND),
            sql`${activityEvent.metadata} ->> 'trialEndsAt' = ${trialEndsAtIso}`,
          ),
        )
        .limit(1)
      if (seen) {
        skipped++
        continue
      }
      const trialEndLabel = trialEndDateFormat.format(trialEndsAt)
      const removeNote =
        overview.memberCount > FREE_SEAT_LIMIT
          ? `\nYou have ${overview.memberCount} members. Remove members to get to ${FREE_SEAT_LIMIT} or fewer and your team keeps full access free — no subscription needed.\n`
          : ''
      const result = await sendEmail({
        to: row.ownerEmail,
        subject: 'Your Project S workspace is read-only',
        text: `Your Project S free trial ended on ${trialEndLabel}.\n\nYour workspace is read-only now: your data is safe and stays available to read, but writing is paused until you subscribe.\n${removeNote}\nSubscribe to restore full access: ${appBaseUrl()}/billing\n`,
      })
      if (!result.sent) {
        skipped++
        continue
      }
      await appendActivity(
        { teamId: row.teamId, userId: row.ownerUserId },
        {
          kind: TRIAL_EXPIRED_REMINDER_KIND,
          summary: `Trial-expired reminder emailed to the owner (trial ended ${trialEndLabel})`,
          metadata: { trialEndsAt: trialEndsAtIso },
        },
      )
      sent++
    } catch (cause) {
      skipped++
      console.warn('[billing] trial expired reminder failed for team', {
        teamId: row.teamId,
        error: cause instanceof Error ? cause.message : 'unknown error',
      })
    }
  }
  return { sent, skipped }
}

/**
 * Hosted Polar checkout for the session team. Admin-only; the team and the
 * seat count (current member count) are resolved server-side, never taken
 * from the client. Access is granted by the verified subscription webhook,
 * not by the success redirect.
 */
export async function createBillingCheckoutRecord(scope: TeamScope, interval: BillingInterval) {
  requireAdmin(scope)
  const productId = productIdForInterval(interval)
  const seats = Math.max(1, await countTeamMembers(scope.teamId))
  const polar = createPolarClient()
  const checkout = await polar.checkouts.create({
    products: [productId],
    external_customer_id: scope.teamId,
    seats,
    metadata: { team_id: scope.teamId },
    success_url: `${appBaseUrl()}/billing?checkout_id={CHECKOUT_ID}`,
    return_url: `${appBaseUrl()}/billing`,
  })
  await appendActivity(scope, {
    kind: 'billing.checkout_created',
    summary: `Started a ${interval} subscription checkout (${seats} seat${seats === 1 ? '' : 's'})`,
    metadata: { interval, seats },
  })
  return { url: checkout.url }
}

/** Hosted Polar customer portal (plan/seat changes, cancel, invoices). Admin-only. */
export async function createBillingPortalRecord(scope: TeamScope) {
  requireAdmin(scope)
  const polar = createPolarClient()
  try {
    const session = await polar.customerSessions.create({
      external_customer_id: scope.teamId,
      return_url: `${appBaseUrl()}/billing`,
    })
    return { url: session.customer_portal_url }
  } catch (cause) {
    throw new Error(
      'No billing account exists for this team yet — subscribe first, then manage billing here.',
      { cause },
    )
  }
}

export type NormalizedPolarSubscription = {
  teamId: string
  polarCustomerId: string | null
  polarSubscriptionId: string
  polarProductId: string | null
  status: BillingStatus
  seats: number
  currentPeriodEnd: Date | null
  cancelAtPeriodEnd: boolean
  trialEndsAt: Date | null
}

export type RecordPolarWebhookInput = {
  webhookId: string
  eventType: string
  payload: Record<string, unknown>
  subscription: NormalizedPolarSubscription | null
  /** Set for customer.deleted: revoke the team's access. */
  revokedTeamId?: string | null
}

/**
 * Applies one verified Polar delivery exactly once: the event row and the
 * teamBilling upsert commit together, so a redelivery (same webhook-id) is
 * a no-op and a failed apply leaves no dedupe row behind for the retry.
 */
export async function recordPolarWebhookEvent(input: RecordPolarWebhookInput) {
  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(billingWebhookEvent)
      .values({
        id: crypto.randomUUID(),
        webhookId: input.webhookId,
        eventType: input.eventType,
        teamId: input.subscription?.teamId ?? input.revokedTeamId ?? null,
        polarSubscriptionId: input.subscription?.polarSubscriptionId ?? null,
        payload: input.payload,
      })
      .onConflictDoNothing({ target: billingWebhookEvent.webhookId })
      .returning({ id: billingWebhookEvent.id })

    if (!inserted) return { duplicate: true }

    if (input.subscription) {
      const sub = input.subscription
      const [teamRow] = await tx
        .select({ id: team.id })
        .from(team)
        .where(eq(team.id, sub.teamId))
      if (!teamRow) return { duplicate: false }

      const values = {
        polarCustomerId: sub.polarCustomerId,
        polarSubscriptionId: sub.polarSubscriptionId,
        polarProductId: sub.polarProductId,
        status: normalizeBillingStatus(sub.status),
        seats: sub.seats,
        currentPeriodEnd: sub.currentPeriodEnd,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        trialEndsAt: sub.trialEndsAt,
        updatedAt: new Date(),
      }
      await tx
        .insert(teamBilling)
        .values({ id: crypto.randomUUID(), teamId: sub.teamId, ...values })
        .onConflictDoUpdate({ target: teamBilling.teamId, set: values })
    } else if (input.revokedTeamId) {
      await tx
        .update(teamBilling)
        .set({ status: 'revoked', updatedAt: new Date() })
        .where(eq(teamBilling.teamId, input.revokedTeamId))
    }

    return { duplicate: false }
  })
}
/**
 * Billing — pure interface (client-safe): plan catalogue, statuses and the
 * entitlement rule. No env, no DB, no Polar SDK here; server config lives in
 * polar.ts. Prices below must match the products configured in Polar
 * (POLAR_PRODUCT_ID_MONTHLY / POLAR_PRODUCT_ID_ANNUAL).
 */

export type BillingInterval = 'monthly' | 'annual'

/** Mirrors the `billing_status` pgEnum values in src/db/schema.ts. */
export type BillingStatus =
  | 'incomplete'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'paused'
  | 'revoked'

export const BILLING_STATUSES: BillingStatus[] = [
  'incomplete',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'paused',
  'revoked',
]

export function normalizeBillingStatus(value: unknown): BillingStatus {
  return typeof value === 'string' && (BILLING_STATUSES as string[]).includes(value)
    ? (value as BillingStatus)
    : 'incomplete'
}

export const BILLING_STATUS_LABELS: Record<BillingStatus, string> = {
  incomplete: 'Not subscribed',
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Payment issue',
  canceled: 'Canceled',
  paused: 'Paused',
  revoked: 'Revoked',
}

/** Card-less trial length for a new team, counted from team creation. */
export const TRIAL_DAYS = 14

/** Teams with at most this many members keep full access free (see resolveEntitlement). */
export const FREE_SEAT_LIMIT = 5

export type BillingPlan = {
  interval: BillingInterval
  name: string
  /** Display price per seat, e.g. '$19' (currency shown separately). */
  pricePerSeatLabel: string
  priceSuffix: string
  note: string
}

/** Per-seat plans; one seat = one active team member. */
export const BILLING_PLANS: BillingPlan[] = [
  {
    interval: 'monthly',
    name: 'Employer',
    pricePerSeatLabel: '$19',
    priceSuffix: '/ seat / month',
    note: 'Billed monthly. Cancel anytime.',
  },
  {
    interval: 'annual',
    name: 'Employer',
    pricePerSeatLabel: '$182',
    priceSuffix: '/ seat / year',
    note: 'Billed annually — about 20% less than monthly.',
  },
]

export const BILLING_PLAN_FEATURES: string[] = [
  `Free for small teams: up to ${FREE_SEAT_LIMIT} members, full workspace, no card`,
  'One Employer account: post jobs, upload your hotlist, search talent',
  'Bench Sales and Technical Recruiting desks included — every seat gets the full platform',
  'Unlimited consultants, jobs and submissions',
  'Hosted billing portal: invoices, payment methods, seat changes',
]

export function trialEndsAtFor(teamCreatedAt: Date): Date {
  return new Date(teamCreatedAt.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000)
}

export type EntitlementInput = {
  /** Subscription status, or null when the team has never subscribed. */
  status: BillingStatus | null
  /** Trial end from the subscription or team creation; null when unknown. */
  trialEndsAt: Date | null
  /** Current paid period end; null when there is no paid period. */
  currentPeriodEnd: Date | null
  /** Team member count; when provided and <= FREE_SEAT_LIMIT, read-only outcomes become free_tier. Undefined = legacy callers keep prior behavior exactly. */
  memberCount?: number
  now?: Date
}

export type EntitlementReason =
  | 'active'
  | 'trial'
  | 'past_due_grace'
  | 'free_tier'
  | 'trial_expired'
  | 'period_ended'
  | 'no_subscription'

export type Entitlement = {
  access: 'full' | 'read_only'
  reason: EntitlementReason
}

const before = (date: Date | null, now: Date) => date !== null && now.getTime() < date.getTime()

/**
 * The one entitlement rule. Paid access wins; the card-less trial covers
 * teams that have not subscribed (or whose subscription never activated);
 * past-due keeps access until the paid period ends (Polar retries payment
 * in the background); everything else is read-only — except small teams,
 * which fall back to the free tier when the caller reports memberCount.
 */
export function resolveEntitlement({
  status,
  trialEndsAt,
  currentPeriodEnd,
  memberCount,
  now = new Date(),
}: EntitlementInput): Entitlement {
  let resolved: Entitlement
  if (status === 'revoked') resolved = { access: 'read_only', reason: 'no_subscription' }
  else if (status === 'active') resolved = { access: 'full', reason: 'active' }
  else if (status === 'trialing' && (before(trialEndsAt, now) || before(currentPeriodEnd, now))) {
    resolved = { access: 'full', reason: 'trial' }
  } else if (status === 'past_due' && before(currentPeriodEnd, now)) {
    resolved = { access: 'full', reason: 'past_due_grace' }
  } else if (before(trialEndsAt, now)) resolved = { access: 'full', reason: 'trial' }
  else if (status === null) resolved = { access: 'read_only', reason: 'trial_expired' }
  else if (status === 'trialing') resolved = { access: 'read_only', reason: 'trial_expired' }
  else if (status === 'past_due') resolved = { access: 'read_only', reason: 'period_ended' }
  else resolved = { access: 'read_only', reason: 'no_subscription' }

  // Free tier: paid/trial access above always wins, but a team of at most
  // FREE_SEAT_LIMIT members keeps full access even with no subscription.
  // Callers that do not report memberCount get the prior behavior exactly.
  // Revoked subscriptions stay locked regardless of size: revocation is a
  // provider-terminated subscription, not a mere lapse to the free tier.
  if (
    resolved.access === 'read_only' &&
    status !== 'revoked' &&
    memberCount !== undefined &&
    memberCount <= FREE_SEAT_LIMIT
  ) {
    return { access: 'full', reason: 'free_tier' }
  }
  return resolved
}
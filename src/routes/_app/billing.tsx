import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Check, Clock, CreditCard, ExternalLink, TriangleAlert } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/wrappers/button'
import {
  BILLING_PLAN_FEATURES,
  BILLING_PLANS,
  BILLING_STATUS_LABELS,
  FREE_SEAT_LIMIT,
  type BillingInterval,
} from '@/features/billing'
import {
  createBillingCheckout,
  getBillingOverview,
  openBillingPortal,
} from '@/features/billing/functions'
import { PageShell, PageSurface } from '@/features/shell'
import { getTeamContext } from '@/features/teams/functions'

export const Route = createFileRoute('/_app/billing')({
  loader: async () => {
    const [overview, context] = await Promise.all([getBillingOverview(), getTeamContext()])
    return { overview, context }
  },
  component: BillingPage,
})

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

function formatDate(value: Date | string | null): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date)
}

/** Whole days from now until a date (ceil, so "ends today" reads as 0). */
function daysUntil(value: Date | string | null): number | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return Math.ceil((date.getTime() - Date.now()) / 86_400_000)
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function BillingPage() {
  const { overview, context } = Route.useLoaderData()
  const isAdmin = context.role === 'owner' || context.role === 'admin'
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [justCheckedOut] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('checkout_id'),
  )

  const statusLabel = overview.status
    ? BILLING_STATUS_LABELS[overview.status]
    : overview.entitlement.reason === 'trial'
      ? 'Trial'
      : 'Not subscribed'
  const trialEndLabel = formatDate(overview.trialEndsAt)
  const periodEndLabel = formatDate(overview.currentPeriodEnd)
  const readOnly = overview.entitlement.access === 'read_only'
  const trialBannerDays =
    overview.entitlement.reason === 'trial' ? daysUntil(overview.trialEndsAt) : null

  async function subscribe(interval: BillingInterval) {
    setBusy(interval)
    setError(null)
    try {
      const { url } = await createBillingCheckout({ data: { interval } })
      window.location.href = url
    } catch (cause) {
      setError(errorMessage(cause, 'Could not start checkout. Please try again.'))
      setBusy(null)
    }
  }

  async function openPortal() {
    setBusy('portal')
    setError(null)
    try {
      const { url } = await openBillingPortal()
      window.location.href = url
    } catch (cause) {
      setError(errorMessage(cause, 'Could not open the billing portal. Please try again.'))
      setBusy(null)
    }
  }

  return (
    <PageShell
      title="Billing"
      description="Project S is billed per active team member. Prices are in USD; taxes are calculated at checkout."
      actions={
        isAdmin && overview.hasSubscription ? (
          <Button variant="outline" onClick={openPortal} disabled={busy !== null}>
            <ExternalLink data-icon />
            Manage billing
          </Button>
        ) : undefined
      }
    >
      {error ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Billing error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {justCheckedOut ? (
        <Alert>
          <CreditCard />
          <AlertTitle>Payment received</AlertTitle>
          <AlertDescription>
            Polar is confirming your subscription now; your plan updates here within a minute.
          </AlertDescription>
        </Alert>
      ) : null}

      {readOnly ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Your workspace is read-only</AlertTitle>
          <AlertDescription>
            <span className="block">
              Writing is paused until you subscribe. Existing data stays available to read.
            </span>
            <span className="mt-3 block">
              <Button
                type="button"
                onClick={() => subscribe('monthly')}
                disabled={!isAdmin || busy !== null}
              >
                <CreditCard data-icon="inline-start" />
                {busy === 'monthly' ? 'Opening checkout…' : 'Subscribe'}
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : overview.entitlement.reason === 'free_tier' ? (
        <Alert>
          <Check />
          <AlertTitle>Free plan</AlertTitle>
          <AlertDescription>
            <span className="block">
              Full workspace included for teams up to {FREE_SEAT_LIMIT} members — no card
              required. Adding a {FREE_SEAT_LIMIT + 1}th member pauses writing until you
              subscribe or remove a member.
            </span>
            <span className="mt-3 block">
              You have {overview.memberCount} of {FREE_SEAT_LIMIT} members
            </span>
            <span className="mt-3 block">
              <Button
                type="button"
                onClick={() => subscribe('monthly')}
                disabled={!isAdmin || busy !== null}
              >
                <CreditCard data-icon="inline-start" />
                {busy === 'monthly' ? 'Opening checkout…' : 'Subscribe'}
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : overview.entitlement.reason === 'trial' ? (
        <Alert>
          <Clock />
          <AlertTitle>
            {trialBannerDays === null
              ? 'Trial active'
              : trialBannerDays <= 0
                ? 'Trial ends today'
                : `Trial ends in ${trialBannerDays} day${trialBannerDays === 1 ? '' : 's'}`}
          </AlertTitle>
          <AlertDescription>
            You have full access{trialEndLabel ? ` until ${trialEndLabel}` : ''}. Subscribe
            before then to keep writing without interruption.
          </AlertDescription>
        </Alert>
      ) : overview.entitlement.reason === 'past_due_grace' ? (
        <Alert>
          <CreditCard />
          <AlertTitle>
            Payment issue — access continues{periodEndLabel ? ` until ${periodEndLabel}` : ''}
          </AlertTitle>
          <AlertDescription>
            Your last payment did not go through. Use Manage billing above to update your payment
            method and keep your subscription active.
          </AlertDescription>
        </Alert>
      ) : null}

      {overview.seatsExceeded ? (
        <Alert>
          <TriangleAlert />
          <AlertTitle>More members than seats</AlertTitle>
          <AlertDescription>
            You have {overview.memberCount} members but {overview.seats} seats — Polar bills per
            seat; update seats in the billing portal to avoid a mismatch at renewal.
            {isAdmin
              ? ' Use Manage billing above to update your seats.'
              : ' Ask a company admin to update the seats in the billing portal.'}
          </AlertDescription>
        </Alert>
      ) : null}

      <PageSurface label="Current plan">
        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <span className="text-sm text-muted-foreground">Status</span>
            <span className="flex items-center gap-2">
              <span className="text-sm font-medium">{statusLabel}</span>
              <Badge variant={readOnly ? 'destructive' : 'secondary'}>
                {readOnly ? 'Read-only' : 'Full access'}
              </Badge>
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 border-t px-4 py-3.5">
            <span className="text-sm text-muted-foreground">Team members (seats)</span>
            <span className="text-sm font-medium">
              {overview.memberCount} member{overview.memberCount === 1 ? '' : 's'}
              {overview.hasSubscription ? ` · ${overview.seats} billed` : ''}
            </span>
          </div>
          {trialEndLabel ? (
            <div className="flex items-center justify-between gap-4 border-t px-4 py-3.5">
              <span className="text-sm text-muted-foreground">Trial ends</span>
              <span className="text-sm font-medium">{trialEndLabel}</span>
            </div>
          ) : null}
          {periodEndLabel ? (
            <div className="flex items-center justify-between gap-4 border-t px-4 py-3.5">
              <span className="text-sm text-muted-foreground">Current period ends</span>
              <span className="text-sm font-medium">
                {periodEndLabel}
                {overview.cancelAtPeriodEnd ? ' (cancels at period end)' : ''}
              </span>
            </div>
          ) : null}
        </div>
      </PageSurface>

      <div className="grid gap-4 sm:grid-cols-2">
        {BILLING_PLANS.map((plan) => (
          <PageSurface key={plan.interval} label={plan.name}>
            <div className="flex h-full flex-col gap-4 p-6">
              <div className="flex flex-col gap-1">
                <h2 className="text-base font-semibold">{plan.name}</h2>
                <p>
                  <span className="text-3xl font-semibold tracking-tight">
                    {plan.pricePerSeatLabel}
                  </span>{' '}
                  <span className="text-sm text-muted-foreground">{plan.priceSuffix}</span>
                </p>
                <p className="text-sm text-muted-foreground">{plan.note}</p>
              </div>
              <ul className="flex flex-1 flex-col gap-2">
                {BILLING_PLAN_FEATURES.map((feature) => (
                  <li key={feature} className="flex gap-2 text-sm">
                    <Check className="mt-0.5 size-4 shrink-0" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <Button
                onClick={() => subscribe(plan.interval)}
                disabled={!isAdmin || busy !== null}
              >
                {busy === plan.interval
                  ? 'Opening checkout…'
                  : overview.hasSubscription
                    ? 'Switch plan'
                    : `Subscribe ${plan.interval === 'annual' ? 'annually' : 'monthly'}`}
              </Button>
              {plan.interval === 'annual' ? (
                <p className="-mt-2 text-center text-xs text-muted-foreground">
                  One charge per year for all seats.
                </p>
              ) : null}
            </div>
          </PageSurface>
        ))}
      </div>

      {!isAdmin ? (
        <p className="text-sm text-muted-foreground">
          Only a company admin can start or change a subscription.
        </p>
      ) : null}
    </PageShell>
  )
}
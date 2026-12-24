import { Link, createFileRoute } from '@tanstack/react-router'
import { Check } from 'lucide-react'

import { Button } from '@/components/wrappers/button'
import { BILLING_PLAN_FEATURES, BILLING_PLANS, FREE_SEAT_LIMIT } from '@/features/billing'

export const Route = createFileRoute('/_public/pricing')({
  component: PricingPage,
})

const FREE_PLAN_FEATURES = [
  `For teams up to ${FREE_SEAT_LIMIT} members`,
  'Full workspace — requirements, hotlist, talent search, pipeline',
  'Match alerts + MCP agent access',
]

function PricingPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-12 sm:px-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
One Employer plan, per seat
        </h1>
        <p className="max-w-2xl text-sm text-pretty text-muted-foreground sm:text-base">
          One account for the whole employer — job posting, hotlist upload, talent
          search and pipeline in a single subscription. No separate bench or recruiter
          product to buy. Teams up to 5 members are free forever, no card required —
          or start with a 14-day free trial.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <section
          aria-label="Free"
          className="flex flex-col gap-4 rounded-xl border bg-card p-6 shadow-sm"
        >
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">Free</h2>
            <p>
              <span className="text-3xl font-semibold tracking-tight">$0</span>{' '}
              <span className="text-sm text-muted-foreground">forever · no card required</span>
            </p>
            <p className="text-sm text-muted-foreground">For small teams getting started.</p>
          </div>
          <ul className="flex flex-1 flex-col gap-2">
            {FREE_PLAN_FEATURES.map((feature) => (
              <li key={feature} className="flex gap-2 text-sm">
                <Check className="mt-0.5 size-4 shrink-0" />
                <span>{feature}</span>
              </li>
            ))}
          </ul>
          <Button asChild>
            <Link to="/employer/signup">Start free</Link>
          </Button>
        </section>
        {BILLING_PLANS.map((plan) => (
          <section
            key={plan.interval}
            aria-label={plan.name}
            className="flex flex-col gap-4 rounded-xl border bg-card p-6 shadow-sm"
          >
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
            <Button asChild>
              <Link to="/employer/signup">Start 14-day free trial</Link>
            </Button>
          </section>
        ))}
      </div>

      <p className="text-center text-sm text-muted-foreground">
        Subscriptions are billed securely by Polar (merchant of record) and can be managed,
        upgraded or canceled anytime from the billing portal.
      </p>
    </div>
  )
}
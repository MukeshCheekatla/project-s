import { Link, createFileRoute } from "@tanstack/react-router"

import { Button } from "@/components/wrappers/button"

export const Route = createFileRoute("/_public/terms")({
  component: TermsPage,
})

const PRODUCT_LINE =
  "Project S does not control right to represent (RTR), submissions or placements. It is one shared C2C workspace: bench sales recruiters drop spreadsheets and Drive files, and technical recruiters post jobs, upload candidates, search and connect here."

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

function TermsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Terms of use
        </h1>
        <p className="text-sm text-muted-foreground">Last updated: 20 Dec 2026</p>
      </div>

      <Section title="Workspace only">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          {PRODUCT_LINE} We cannot change how firms handle right to represent
          (RTR), submissions or placements. Submissions go by email, as today
          — Project S records a workspace note about a submission; it delivers
          nothing.
        </p>
      </Section>

      <Section title="Your workspace records">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Bench records, consultant profiles, jobs and submission
          notes you add are stored as records in your company/team
          workspace. You are responsible for the accuracy of what your team
          records, and for your own right-to-represent, consent, submission
          and placement processes outside Project S.
        </p>
      </Section>

      <Section title="Acceptable use">
        <ul className="flex flex-col gap-2 text-sm text-pretty text-muted-foreground sm:text-base">
          <li className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary"
            />
            Sign up with a company email address and keep your workspace
            access limited to your team.
          </li>
          <li className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary"
            />
            Use the public pages, API and MCP within their rate limits. Do
            not abuse, overload or attempt to bypass those limits.
          </li>
          <li className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary"
            />
            Do not use another team&apos;s workspace, or records that are
            not yours, through Project S.
          </li>
        </ul>
      </Section>

      <Section title="Service provided as-is">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Project S is provided as-is, as a shared workspace for bench and
          recruiting teams to coordinate. It does not send submissions,
          grant or verify right to represent or consent, set rates, or make
          placements.
        </p>
      </Section>

      <Section title="Accounts, teams and roles">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Project S accounts are Employer accounts for a firm. Sign-up uses a
          company email address; the first verified signup for a company
          mailbox creates the firm workspace as its owner. Each workspace has
          exactly one owner, plus admins and members. A member&apos;s desk
          (Bench Sales or Technical Recruiting) labels what they work on — it
          is not a separate account, permission level or subscription tier.
          Invites are sent by workspace admins; keep sign-in credentials and
          invite links private to your team.
        </p>
      </Section>

      <Section title="Billing and subscriptions">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          New workspaces start with a 14-day free trial — no card required.
          Paid plans are billed per seat (per active team member) through
          Polar, our payment merchant of record, monthly or annually. Seat
          counts are set at checkout and changed in Polar&apos;s billing
          portal. Teams of up to 5 members keep full workspace access free
          after the trial, no card required. If a trial ends on a larger team
          or a subscription lapses or is revoked, the workspace becomes
          read-only: everything stays readable and exportable in the product,
          but writing pauses until a subscription is active again. Subscribing
          or managing payment methods happens in the billing portal; taxes
          are calculated at checkout.
        </p>
      </Section>

      <Section title="Your content and public listings">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Your firm owns the records it adds — consultant profiles, resumes,
          job descriptions, submission notes and consent notes. By marking a
          job or a consultant profile public in the product, you authorize
          Project S to display the public fields of that record on public
          pages and through the public API. You are responsible for having
          the right to publish what you publish, and for the accuracy of
          rates, visa/work-authorization details and availability shown.
        </p>
      </Section>

      <Section title="API and MCP access">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Public API and MCP access are provided for your team&apos;s own
          workflow. MCP tokens are personal, stored only as hashes, and
          expire after 90 days; treat a token like a password and revoke it
          if it leaks. An employer token can work both desks, but company
          powers still come from your membership role (owner, admin or
          member). Rate limits apply across the public pages, API and MCP —
          do not attempt to bypass them, scrape private workspaces, or use
          another team&apos;s token or records.
        </p>
      </Section>

      <Section title="Termination and changes">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          You may stop using Project S at any time; cancelling a subscription
          in the billing portal ends paid billing at the period end and the
          workspace follows the read-only or free-team rules above. We may
          suspend access that abuses the service or threatens other teams.
          We may update these terms; material changes will be posted on this
          page with a new date. The operator of Project S is
          [LEGAL COMPANY NAME, JURISDICTION — to be completed by the founder
          before launch].
        </p>
      </Section>

      <Section title="Questions">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          For account or workspace help, contact your team/workspace admin,
          or use the contact page.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to="/contact">Contact</Link>
          </Button>
        </div>
      </Section>
    </div>
  )
}

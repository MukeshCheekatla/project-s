import { Link, createFileRoute } from "@tanstack/react-router"

import { Button } from "@/components/wrappers/button"

export const Route = createFileRoute("/_public/privacy")({
  component: PrivacyPage,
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

function PrivacyPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Privacy
        </h1>
        <p className="text-sm text-muted-foreground">Last updated: 20 Dec 2026</p>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          This page is a plain-language summary of how Project S handles
          workspace data. It is not legal advice.
        </p>
      </div>

      <Section title="What Project S is">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          {PRODUCT_LINE} Firms continue to handle right to represent (RTR),
          submissions and placements by email, as today. Project S records
          workspace notes about work firms have already done; it does not
          send submissions.
        </p>
      </Section>

      <Section title="Account and workspace data">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          When you sign up, Project S stores your name, email address and
          company/team details, and your work type (bench sales recruiter or
          technical recruiter).
        </p>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Workspace records you create or upload are also stored: bench and
          consultant profiles (for example résumé details, skills, work
          authorization, rate and availability), jobs posted by
          recruiters, and submission notes recording what your team emailed
          — such as client, rate and date.
        </p>
      </Section>

      <Section title="Where data is hosted">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Project S runs on Cloudflare Workers, with workspace data stored
          in a Neon PostgreSQL database.
        </p>
      </Section>

      <Section title="Cookies">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Project S uses cookies for sign-in sessions (handled by Better
          Auth) so a signed-in member stays signed in to their workspace.
        </p>
      </Section>

      <Section title="Your workspace, your records">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Workspace records belong to your company/team workspace. Members
          of other teams cannot read your workspace records through
          Project S.
        </p>
      </Section>

      <Section title="What we collect">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Account data: your name, email address, company/team details, your
          membership role and desk, and optional LinkedIn URL. Workspace
          records: consultant profiles you add or import (including résumé
          text, skills, work authorization, rates and availability), jobs
          and job descriptions, submission and interview notes, consent/RTR
          notes your team records, alerts and notifications, and an
          activity/provenance history of who changed what and when.
        </p>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Billing data comes from Polar: subscription status, seat counts
          and billing periods. Card details are entered with Polar and never
          touch Project S. MCP access tokens are stored only as one-way
          hashes. For security we also process IP addresses (rate limiting
          and abuse prevention) and session identifiers.
        </p>
      </Section>

      <Section title="What is public by design">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Anything your team marks public is visible to anyone: published
          jobs (title, company, location, type, description and rate where
          shown) and consultant profiles an admin has published (name, title,
          skills, location, work authorization, rate and availability).
          Résumé text, private notes, LinkedIn URLs and workspace records
          are never part of the public profile. Everything else stays inside
          your team workspace.
        </p>
      </Section>

      <Section title="How we use and share data">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          We use workspace data only to run the product: matching, search,
          alerts, records and exports your team asks for. We do not sell
          personal data and we do not run advertising trackers. Service
          providers that process data for us are limited to hosting and
          infrastructure (Cloudflare), the database (Neon PostgreSQL),
          payments (Polar) and email delivery. Matching across firms uses
          only records a firm has marked public; private bench and
          requirement records are never shared with other firms.
        </p>
      </Section>

      <Section title="Retention">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Account and workspace records are kept while your workspace is
          active. Read notifications are automatically deleted after 90
          days. MCP tokens expire after 90 days and revoked tokens stop
          working immediately. When a workspace is deleted, its records are
          removed from the live database; backups roll off on the hosting
          provider&apos;s normal cycle.
        </p>
      </Section>

      <Section title="Your choices and rights">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Your workspace admin controls members, roles and exported records.
          You can ask your admin — or contact us — to access, correct or
          delete your personal data. Team exports available in the product
          (such as provenance/team bundles) can be downloaded by admins
          while the subscription is active. Because Project S is operated
          by [LEGAL COMPANY NAME — to be completed by the founder before
          launch], formal privacy requests (including DPA requests under
          GDPR/CCPA-style regimes) can be sent via the contact page while
          that information is finalized.
        </p>
      </Section>

      <Section title="Questions and data requests">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          For questions about your account or workspace data, or to make a
          data request, contact your team/workspace admin, or use the
          contact page.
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

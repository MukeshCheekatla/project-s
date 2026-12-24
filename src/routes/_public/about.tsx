import { Link, createFileRoute } from "@tanstack/react-router"

import { Button } from "@/components/wrappers/button"
import { PUBLIC_LIST_SEARCH } from "@/features/public-requirements"

export const Route = createFileRoute("/_public/about")({
  component: AboutPage,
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

const STEPS = [
  {
    title: "Post the job",
    body: "Technical recruiting posts the requirement once — structured fields, shareable public page, no re-typing from email threads.",
  },
  {
    title: "Upload the hotlist",
    body: "Bench sales imports the bench from spreadsheets, Drive, pasted resumes or a workbook migration — one record per consultant, kept current.",
  },
  {
    title: "Match, submit, track",
    body: "Both desks see scored matches with reasons, record the submission they emailed, and follow interviews to placement in one pipeline.",
  },
]

function AboutPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          About Project S
        </h1>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          {PRODUCT_LINE}
        </p>
      </div>

      <Section title="One employer account">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          There is one account type — Employer. The same firm posts jobs and
          uploads its hotlist from one workspace, under one per-seat
          subscription (free for teams up to 5 members). Inside the employer,
          people sit on desks: Bench Sales markets consultants, Technical
          Recruiting owns requirements. A desk is what a person works on —
          never a separate login, product or paywall.
        </p>
      </Section>

      <Section title="How it works">
        <div className="flex flex-col gap-4">
          {STEPS.map((step, index) => (
            <div key={step.title} className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold">
                {index + 1}. {step.title}
              </h3>
              <p className="text-sm text-pretty text-muted-foreground sm:text-base">{step.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="What Project S is not">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Project S never sends a submission, grants or verifies right to
          represent, sets rates, or makes placements. Firms keep doing RTR,
          submissions and placements by email exactly as today — Project S
          records those workspace events (client, rate, date, consent notes)
          so both desks share one true record instead of scattered sheets
          and inboxes.
        </p>
      </Section>

      <Section title="Built for bench sales and technical recruiting">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Bench sales gets a bench that stays searchable: consultant
          profiles, hotlists, availability and submission history with match
          reasons. Technical recruiting gets structured intake, scored
          shortlists across the bench, and one pipeline from review to
          interview. An MCP agent works alongside both desks in chat —
          searching, matching and recording through the same records.
        </p>
      </Section>

      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/jobs" search={PUBLIC_LIST_SEARCH}>
            Browse jobs
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/employer/signup">Create employer account</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/pricing">See pricing</Link>
        </Button>
      </div>
    </div>
  )
}

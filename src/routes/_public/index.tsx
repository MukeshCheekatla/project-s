import { Link, createFileRoute } from "@tanstack/react-router"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  PUBLIC_LIST_SEARCH,
  listPublicRequirementsFn,
} from "@/features/public-requirements"
import { metaLine } from "@/features/public-requirements"
import { formatRate } from "@/features/candidates"
import { listPublicConsultantsPageFn } from "@/features/candidates/functions"
import { PageSurface } from "@/features/shell"

export const Route = createFileRoute("/_public/")({
  loader: async () => {
    const [requirements, consultants] = await Promise.all([
      listPublicRequirementsFn({
        data: { ...PUBLIC_LIST_SEARCH, type: "c2c" },
      }),
      listPublicConsultantsPageFn({
        data: { q: "", skills: "", mode: "all", visa: "", state: "", city: "", minRate: "", page: 1, pageSize: 6 },
      }),
    ])
    return { ...requirements, consultants: consultants.items }
  },
  component: Landing,
})

const LOOP_STEPS = [
  {
    title: "Put the consultant in",
    description:
      "Resume, skills, visa, rate and availability in one bench record — no spreadsheets or Drive folders to keep in sync.",
  },
  {
    title: "Match against real jobs",
    description:
      "Jobs and bench are scored both ways, with the reasons written out.",
  },
  {
    title: "Record what you emailed",
    description:
      "Note the submission you emailed — client, rate and date — on the workspace record. Sending stays in your email, exactly as today.",
  },
]

const ROLE_CARDS = [
  {
    title: "Post jobs",
    description:
      "One employer posts its jobs here — structured, searchable, and ready for bench teams to match against.",
    points: [
      "Job intake with structured fields",
      "Shareable public job pages",
      "Responses tracked in one pipeline",
    ],
  },
  {
    title: "Upload your hotlist",
    description:
      "The same employer uploads its bench here instead of spreadsheets and Drive, searches talent, and matches both ways.",
    points: [
      "Consultant profiles and parsed resumes",
      "Hotlist and availability in one bench",
      "Matched jobs with reasons",
    ],
  },
]

const DIFFERENTIATORS = [
  {
    title: "Consent notes, workspace records",
    description:
      "Firms record their right-to-represent and consent notes on the workspace record. Project S doesn't grant or verify permission — that stays each firm's own process.",
  },
  {
    title: "Rate notes with context",
    description:
      "Rate information recorded on the record, with who noted it and when. Project S doesn't set or approve rates.",
  },
  {
    title: "Duplicates that say what they know",
    description:
      "Duplicate checks inside your workspace always run before you record a submission.",
  },
]

function SectionHeading({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <h2 className="text-2xl font-semibold tracking-tight text-balance">
        {title}
      </h2>
      {description ? (
        <p className="mt-3 text-sm text-pretty text-muted-foreground sm:text-base">
          {description}
        </p>
      ) : null}
    </div>
  )
}

function LoopSection() {
  return (
    <section className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
      <SectionHeading
        title="One employer, from job to hotlist"
        description="Post the job, upload the hotlist, search talent and connect — in one Employer account, not two products."
      />
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {LOOP_STEPS.map((step, index) => (
          <Card key={step.title}>
            <CardHeader>
              <CardTitle>
                {index + 1}. {step.title}
              </CardTitle>
              <CardDescription>{step.description}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </section>
  )
}

function RolesSection() {
  return (
    <section className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
      <SectionHeading
        title="One employer account, both jobs done here"
        description="No separate bench or recruiter accounts. One Employer subscription covers posting jobs, your hotlist, talent search and the pipeline — inside the account, your people are labelled as bench sales recruiters or technical recruiters."
      />
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {ROLE_CARDS.map((role) => (
          <Card key={role.title}>
            <CardHeader>
              <CardTitle>{role.title}</CardTitle>
              <CardDescription>{role.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-2 text-sm">
                {role.points.map((point) => (
                  <li key={point} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary"
                    />
                    {point}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  )
}

function DifferentiatorsSection() {
  return (
    <section className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
      <SectionHeading
        title="Why the record matters"
        description="Most staffing tools stop at the submission form. Project S keeps what happened after it."
      />
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {DIFFERENTIATORS.map((item) => (
          <Card key={item.title}>
            <CardHeader>
              <CardTitle>{item.title}</CardTitle>
              <CardDescription>{item.description}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </section>
  )
}

function LatestRequirements() {
  const { ok, rows } = Route.useLoaderData()

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-2 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">
          Latest C2C jobs
        </h2>
        <Button asChild variant="outline">
          <Link to="/jobs" search={PUBLIC_LIST_SEARCH}>
            See all jobs
          </Link>
        </Button>
      </div>
      <div className="mt-2">
        <PageSurface label="Latest C2C jobs">
          {!ok ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Jobs unavailable</EmptyTitle>
                <EmptyDescription>
                  The public listing could not be loaded. Try the jobs
                  page again in a moment.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : rows.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No public jobs yet</EmptyTitle>
                <EmptyDescription>
                  New C2C jobs from participating teams will appear
                  here as soon as they are published.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col divide-y">
              {rows.slice(0, 10).map((row) => (
                <li key={row.id}>
                  <Link
                    to="/jobs/$slug"
                    params={{ slug: row.slug ?? row.id }}
                    className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0 flex-1 font-medium">{row.title}</span>
                    {row.skills.length > 0 ? (
                      <span className="hidden min-w-0 flex-1 text-sm text-muted-foreground sm:block">{row.skills.slice(0, 4).join(" \u00b7 ")}</span>
                    ) : null}
                    <span className="shrink-0 text-right text-sm text-muted-foreground">
                      {metaLine(row)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PageSurface>
      </div>
    </section>
  )
}

function LatestConsultants() {
  const { consultants } = Route.useLoaderData()

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-2 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">
          Available consultants
        </h2>
        <Button asChild variant="outline">
          <Link to="/all-candidates" search={{}}>
            See all consultants
          </Link>
        </Button>
      </div>
      <div className="mt-2">
        <PageSurface label="Available consultants">
          {consultants.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No available consultants yet</EmptyTitle>
                <EmptyDescription>
                  Available bench consultants from participating teams will
                  appear here as soon as they are on the bench.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col divide-y">
              {consultants.map((row) => (
                <li key={row.id}>
                  <Link
                    to="/consultants/$id"
                    params={{ id: row.id }}
                    className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{row.fullName}</span>
                      <span className="block text-sm text-muted-foreground">{row.title}</span>
                    </span>
                    {row.skills.length > 0 ? (
                      <span className="hidden min-w-0 flex-1 text-sm text-muted-foreground sm:block">{row.skills.slice(0, 4).join(" \u00b7 ")}</span>
                    ) : null}
                    <span className="shrink-0 text-right text-sm text-muted-foreground">
                      {[row.location ?? "—", formatRate(row.rateUsd) ?? "Rate not published"].join(" \u00b7 ")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PageSurface>
      </div>
    </section>
  )
}

function Landing() {
  return (
    <div>
      <section className="mx-auto w-full max-w-7xl px-4 pt-16 pb-10 text-center sm:px-6 sm:pt-24">
        <Badge variant="secondary">One Employer account · C2C staffing</Badge>
        <h1 className="mx-auto mt-5 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          One employer account for jobs and hotlist
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-base text-pretty text-muted-foreground sm:text-lg">
          Create one Employer account, then post jobs, upload your
          hotlist, search talent and track submissions in one place. Right
          to represent (RTR), submissions and placements stay how firms
          already do them — by email. Project S changes none of that.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <Link to="/jobs" search={PUBLIC_LIST_SEARCH}>
              Browse C2C jobs
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/employer/login">Sign in</Link>
          </Button>
        </div>
      </section>

      <LoopSection />
      <RolesSection />
      <DifferentiatorsSection />
      <LatestRequirements />
      <LatestConsultants />

      <section className="mx-auto w-full max-w-7xl px-4 py-10 text-center sm:px-6">
        <h2 className="text-2xl font-semibold tracking-tight">
          Ready to work the loop?
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-sm text-pretty text-muted-foreground sm:text-base">
          Sign in to your workspace to get started.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link to="/employer/login">Sign in</Link>
          </Button>
        </div>
      </section>
    </div>
  )
}

export const head = () => [
  {
    title: "Project S — C2C Staffing Platform"
  },
  {
    name: "description",
    content: "Manage consultants, hotlists, requirements and C2C submissions in one workspace."
  },
  {
    property: "og:site_name",
    content: "Project S"
  },
  {
    property: "og:type",
    content: "website"
  },
  {
    property: "og:title",
    content: "Project S — C2C Staffing Platform"
  },
  {
    property: "og:description",
    content: "The C2C staffing workspace for bench sales and recruiting teams."
  },
  {
    property: "og:image",
    content: "https://projects.mailchecker.workers.dev/favicon.svg"
  },
  {
    name: "twitter:card",
    content: "summary_large_image"
  },
  {
    name: "twitter:title",
    content: "Project S — C2C Staffing Platform"
  },
  {
    name: "twitter:description",
    content: "The C2C staffing workspace for bench sales and recruiting teams."
  },
  {
    name: "twitter:image",
    content: "https://projects.mailchecker.workers.dev/favicon.svg"
  }
]

import { useState, type ReactNode } from "react"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import {
  Briefcase,
  Check,
  Circle,
  Clock,
  CreditCard,
  Send,
  TrendingUp,
  TriangleAlert,
  UserSearch,
  Users,
  Video,
  X,
  type LucideIcon,
} from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { SelectField } from "@/components/wrappers/select"
import {
  BarChart,
  Delta,
  Meter,
  TrendChart,
  conversionRate,
  fillTrendMonths,
  formatPercent,
  formatPeriodChange,
  interviewStatusLabel,
  monthKey,
  monthLabel,
  monthRange,
  monthShortLabel,
  orderInterviewFunnel,
  recentMonths,
  shiftMonth,
  type ChartItem,
  type ChartTone,
  type TrendBucket,
  type TrendSeries,
} from "@/features/reporting"
import {
  getDashboard,
  getInterviewFunnelReport,
  getScoreboard,
  getTrend,
  getVendorMatrix,
} from "@/features/reporting/functions"
import { FREE_SEAT_LIMIT } from "@/features/billing"
import { getBillingOverview } from "@/features/billing/functions"
import { listAlerts } from "@/features/alerts/functions"
import { listCandidatesPage } from "@/features/candidates/functions"
import { listRequirementsPage } from "@/features/requirements/functions"
import { getTeamContext } from "@/features/teams/functions"
import { Button } from "@/components/wrappers/button"
import { DEFAULT_REQUIREMENT_FILTERS } from "@/features/public-requirements/functions"
import { PageShell, PageSurface } from "@/features/shell"

type DashboardSearch = {
  month: string
  person: string
}

function validateSearch(search: Record<string, unknown>): DashboardSearch {
  const text = (value: unknown) => (typeof value === "string" ? value : "")
  const month = text(search.month)
  return {
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : monthKey(new Date()),
    person: text(search.person).slice(0, 120) || "all",
  }
}

export const Route = createFileRoute("/_app/dashboard")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const range = monthRange(deps.month) ?? monthRange(monthKey(new Date()))!
    const trendMonths = Array.from({ length: 6 }, (_, index) =>
      shiftMonth(deps.month, index - 5),
    )
    const trendFrom = monthRange(trendMonths[0]!)!.from
    const monthEnd = new Date(range.to.getTime() - 1)
    const personId = deps.person === "all" ? undefined : deps.person

    // Summary is core and still throws to RouteError; chart/report calls are
    // auxiliary and fall back to empty shapes so one failure cannot kill the page.
    const zeroTotals = { submissions: 0, interviews: 0, placements: 0 }
    const [summary, trend, funnel, scoreboard, matrix, overview, teamContext, candidatePage, requirementPage, alerts] =
      await Promise.all([
      getDashboard({ data: {} }),
      getTrend({
        data: { from: trendFrom, to: monthEnd, bucket: "month", personId },
      }).catch(() => []),
      getInterviewFunnelReport({
        data: { from: range.from, to: monthEnd, personId },
      }).catch(() => []),
      getScoreboard({ data: { month: deps.month } }).catch(() => ({
        month: deps.month,
        previousMonth: shiftMonth(deps.month, -1),
        rows: [],
        totals: zeroTotals,
        previousTotals: zeroTotals,
      })),
      getVendorMatrix({ data: { month: deps.month, personId } }).catch(() => ({
        month: deps.month,
        rows: [],
        truncated: false,
        // Mirrors the service cap; only rendered when truncated is true.
        rowLimit: 5000,
      })),
      // Entitlement banner only; auxiliary like the chart calls above.
      getBillingOverview().catch(() => null),
      // Setup checklist sources; each hides its step when it fails.
      getTeamContext().catch(() => null),
      listCandidatesPage({
        data: { q: "", availability: "all", page: 1, pageSize: 1, sort: "fullName.asc" },
      }).catch(() => null),
      listRequirementsPage({
        data: { q: "", status: "all", page: 1, pageSize: 1 },
      }).catch(() => null),
      listAlerts({ data: {} }).catch(() => null),
    ])

    return {
      summary,
      trend,
      funnel,
      scoreboard,
      matrix,
      trendMonths,
      overview,
      teamContext,
      candidatesTotal: candidatePage?.total ?? null,
      requirementsTotal: requirementPage?.total ?? null,
      alertsCount: Array.isArray(alerts) ? alerts.length : null,
    }
  },
  component: DashboardPage,
})

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
})

function toDate(value: Date | string | null): Date | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const SETUP_DISMISSED_KEY = "projects-setup-dismissed"

function storedSetupDismissed(): boolean {
  try {
    return window.localStorage.getItem(SETUP_DISMISSED_KEY) === "1"
  } catch {
    return false
  }
}

// Full validated search shapes for drill-downs: each page's validateSearch
// still owns the defaults, but Link only accepts the complete object.
const SUBMISSIONS_SEARCH = {
  q: "",
  status: "all",
  chain: "all",
  month: "all",
  recruiterId: "all",
  page: 1,
  pageSize: 20,
} as const

const INTERVIEWS_SEARCH = {
  q: "",
  status: "all",
  round: "all",
  salesPersonId: "all",
  month: "all",
  page: 1,
  pageSize: 20,
} as const

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "rejected" || status === "withdrawn") return "destructive"
  if (status === "placed" || status === "interview") return "default"
  if (status === "submitted") return "secondary"
  return "outline"
}

function interviewTone(status: string): ChartTone {
  if (status === "cleared") return "success"
  if (status === "rejected" || status === "no_show") return "destructive"
  if (status === "scheduled") return "primary"
  if (status === "pending_feedback") return "warning"
  return "muted"
}

function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string
  value: number
  hint: string
  icon: LucideIcon
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card p-4 text-card-foreground shadow-sm">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
        {label}
      </p>
      <p className="text-3xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

function ScoreDelta({ value }: { value: number }) {
  return (
    <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
      {value > 0 ? "+" : ""}
      {value} vs last month
    </span>
  )
}

function ChartPanel({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <PageSurface label={title} className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {children}
    </PageSurface>
  )
}

function DashboardPage() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const [matrixQuery, setMatrixQuery] = useState("")
  const [setupDismissed, setSetupDismissed] = useState(storedSetupDismissed)

  const go = (next: Partial<DashboardSearch>) =>
    void navigate({ to: "/dashboard", search: { ...search, ...next } })

  const monthOptions = [...new Set([search.month, ...recentMonths(new Date(), 12)])]
    .sort()
    .reverse()
    .map((month) => ({ value: month, label: monthLabel(month) }))

  const personOptions = [
    { value: "all", label: "Everyone" },
    ...data.scoreboard.rows.map((row) => ({ value: row.userId, label: row.name })),
  ]

  const scoreboardRows =
    search.person === "all"
      ? data.scoreboard.rows
      : data.scoreboard.rows.filter((row) => row.userId === search.person)
  const maxSubmissions = Math.max(1, ...data.scoreboard.rows.map((row) => row.submissions))
  const totals = data.scoreboard.totals
  const previous = data.scoreboard.previousTotals

  const filledTrend = fillTrendMonths(data.trend, data.trendMonths)
  const trendSeries: TrendSeries[] = [
    { key: "submissions", label: "Submissions", tone: "primary" },
    { key: "interviews", label: "Interview stage", tone: "warning" },
    { key: "placed", label: "Placed", tone: "success" },
  ]
  const trendBuckets: TrendBucket[] = filledTrend.map((point) => ({
    key: point.bucket,
    label: monthShortLabel(point.bucket),
    values: {
      submissions: point.count,
      interviews: point.interviews,
      placed: point.placed,
    },
    link: { to: "/submissions", search: { month: point.bucket } },
  }))

  const interviewItems: ChartItem[] = orderInterviewFunnel(data.funnel).map((row) => ({
    key: row.status,
    label: interviewStatusLabel(row.status),
    value: row.count,
    link: { to: "/interviews", search: { status: row.status, month: search.month } },
    tone: interviewTone(row.status),
  }))

  const personSearch: Record<string, string> =
    search.person === "all" ? {} : { salesPersonId: search.person }
  const conversionDetail = (current: number, before: number) =>
    "vs last month · " + formatPeriodChange(current, before)
  const conversionItems: ChartItem[] = [
    {
      key: "submissions",
      label: "Submissions",
      value: totals.submissions,
      detail: conversionDetail(totals.submissions, previous.submissions),
      tone: "primary",
      link: { to: "/submissions", search: { month: search.month } },
    },
    {
      key: "interviews",
      label: "Interviews",
      value: totals.interviews,
      detail: conversionDetail(totals.interviews, previous.interviews),
      tone: "warning",
      link: { to: "/interviews", search: { month: search.month, ...personSearch } },
    },
    {
      key: "placements",
      label: "Placements",
      value: totals.placements,
      detail: conversionDetail(totals.placements, previous.placements),
      tone: "success",
      link: {
        to: "/submissions",
        search: { month: search.month, status: "placed" },
      },
    },
  ]

  const matrixTerm = matrixQuery.trim().toLowerCase()
  const matrixRows = matrixTerm
    ? data.matrix.rows.filter(
        (row) =>
          row.consultantName.toLowerCase().includes(matrixTerm) ||
          row.vendor.toLowerCase().includes(matrixTerm),
      )
    : data.matrix.rows
  const visibleMatrixRows = matrixRows.slice(0, 100)

  const overview = data.overview
  const trialEnd = overview?.entitlement.reason === "trial" ? toDate(overview.trialEndsAt) : null
  const trialDaysLeft = trialEnd
    ? Math.ceil((trialEnd.getTime() - Date.now()) / 86_400_000)
    : null
  const trialEndLabel = trialEnd ? dateFormat.format(trialEnd) : null
  const periodEnd =
    overview?.entitlement.reason === "past_due_grace" ? toDate(overview.currentPeriodEnd) : null
  const periodEndLabel = periodEnd ? dateFormat.format(periodEnd) : null

  // Each step appears only when its data source answered; unknown hides the step.
  // No bench-creation step: listing benches auto-creates a default bench, so
  // existence carries no signal (the hotlist step below is the honest version).
  const setupSteps: Array<{ key: string; label: string; done: boolean; href: ReactNode }> = []
  if (data.teamContext) {
    setupSteps.push({
      key: "profile",
      label: "Complete company profile",
      done: data.teamContext.profileComplete,
      href: (
        <Link to="/onboarding" className="font-medium underline-offset-4 hover:underline">
          Complete company profile
        </Link>
      ),
    })
  }
  if (data.candidatesTotal !== null) {
    setupSteps.push({
      key: "hotlist",
      label: "Upload your hotlist",
      done: data.candidatesTotal > 0,
      href: (
        <Link
          to="/my-candidates"
          search={{ q: "", availability: "all", page: 1, pageSize: 20, sort: "position.asc" }}
          className="font-medium underline-offset-4 hover:underline"
        >
          Upload your hotlist
        </Link>
      ),
    })
  }
  if (data.requirementsTotal !== null) {
    setupSteps.push({
      key: "requirement",
      label: "Post your first requirement",
      done: data.requirementsTotal > 0,
      href: (
        <Link
          to="/my-jobs"
          search={{ q: "", status: "all", page: 1, pageSize: 20 }}
          className="font-medium underline-offset-4 hover:underline"
        >
          Post your first requirement
        </Link>
      ),
    })
  }
  if (overview) {
    setupSteps.push({
      key: "invite",
      label: "Invite a teammate",
      done: overview.memberCount > 1,
      href: (
        <Link to="/team" className="font-medium underline-offset-4 hover:underline">
          Invite a teammate
        </Link>
      ),
    })
  }
  if (data.alertsCount !== null) {
    setupSteps.push({
      key: "alert",
      label: "Create an alert",
      done: data.alertsCount > 0,
      href: (
        <Link to="/alerts" className="font-medium underline-offset-4 hover:underline">
          Create an alert
        </Link>
      ),
    })
  }
  const showSetupCard =
    Boolean(data.teamContext) && !setupDismissed && setupSteps.some((step) => !step.done)

  function dismissSetup() {
    setSetupDismissed(true)
    try {
      window.localStorage.setItem(SETUP_DISMISSED_KEY, "1")
    } catch {
      // Storage unavailable (private mode): hiding for this visit is enough.
    }
  }

  return (
    <PageShell
      title="Dashboard"
      description="The team sheet, live: submissions, interviews and placements by month and person, who went where, and how the pipeline is converting."
    >
      {overview?.entitlement.access === "read_only" ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Workspace is read-only</AlertTitle>
          <AlertDescription>
            <span className="block">
              Writing is paused. You can browse everything; subscribe to resume.
            </span>
            <span className="mt-3 block">
              <Button asChild>
                <Link to="/billing">
                  <CreditCard data-icon="inline-start" /> Go to billing
                </Link>
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : overview?.entitlement.reason === "trial" && trialDaysLeft !== null ? (
        <Alert>
          <Clock />
          <AlertTitle>
            {trialDaysLeft <= 0
              ? "Trial ends today"
              : `Trial ends in ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"}`}
          </AlertTitle>
          <AlertDescription>
            You have full access{trialEndLabel ? ` until ${trialEndLabel}` : ""}. Subscribe from
            Billing before then to keep writing without interruption.
          </AlertDescription>
        </Alert>
      ) : overview?.entitlement.reason === "past_due_grace" ? (
        <Alert>
          <CreditCard />
          <AlertTitle>
            Payment issue — access continues{periodEndLabel ? ` until ${periodEndLabel}` : ""}
          </AlertTitle>
          <AlertDescription>
            <span className="block">
              Your last payment did not go through. Update billing to avoid interruption.
            </span>
            <span className="mt-3 block">
              <Button asChild variant="outline">
                <Link to="/billing">
                  <CreditCard data-icon="inline-start" /> Go to billing
                </Link>
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : overview?.entitlement.reason === "free_tier" ? (
        <Alert>
          <Check />
          <AlertTitle>Free plan</AlertTitle>
          <AlertDescription>
            <span className="block">
              Full workspace included for teams up to {FREE_SEAT_LIMIT} members — no card
              required. You have {overview.memberCount} of {FREE_SEAT_LIMIT} members. Adding
              a {FREE_SEAT_LIMIT + 1}th member pauses writing until you subscribe or remove
              a member.
            </span>
            <span className="mt-3 block">
              <Button asChild variant="outline">
                <Link to="/billing">
                  <CreditCard data-icon="inline-start" /> Go to billing
                </Link>
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : null}

      {showSetupCard ? (
        <PageSurface label="Get started">
          <div className="flex flex-col gap-3 px-4 py-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <p className="font-medium">Get started</p>
                <p className="text-sm text-muted-foreground">Finish setting up your workspace.</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Dismiss setup checklist"
                onClick={dismissSetup}
              >
                <X />
              </Button>
            </div>
            <ul className="flex flex-col gap-2">
              {setupSteps.map((step) => (
                <li key={step.key} className="flex items-center gap-2 text-sm">
                  {step.done ? (
                    <Check className="size-4 shrink-0 text-primary" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  {step.done ? <span className="text-muted-foreground">{step.label}</span> : step.href}
                </li>
              ))}
            </ul>
          </div>
        </PageSurface>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link
            to="/jobs/manage"
            search={{ ...DEFAULT_REQUIREMENT_FILTERS, page: 1, pageSize: 20, sort: "publishedAt.desc" }}
          >
            <Briefcase data-icon="inline-start" />
            Post a job
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link
            to="/my-candidates"
            search={{ q: "", availability: "all", page: 1, pageSize: 20, sort: "position.asc" }}
          >
            <UserSearch data-icon="inline-start" />
            Upload hotlist
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link
            to="/candidates"
            search={{ q: "", posted: "any", state: "", city: "", mode: "any", visa: "", availability: "all", page: 1, pageSize: 20, sort: "updatedAt.desc", scope: "team" }}
          >
            <Users data-icon="inline-start" />
            Search talent
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4 shadow-sm">
        <SelectField
          label="Month"
          name="month"
          className="w-44"
          value={search.month}
          options={monthOptions}
          onValueChange={(value) => go({ month: value ?? search.month })}
        />
        <SelectField
          label="Person"
          name="person"
          className="w-56"
          value={search.person}
          options={personOptions}
          onValueChange={(value) => go({ person: value ?? "all" })}
        />
        <p className="ml-auto text-sm text-muted-foreground">
          {monthLabel(search.month)}
          {search.person === "all"
            ? " · everyone"
            : " · " + (personOptions.find((option) => option.value === search.person)?.label ?? "one person")}
        </p>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Right now</h2>
        <span className="text-xs text-muted-foreground">
          Live counts, independent of the month picker
        </span>
      </div>

      <section aria-label="Live numbers" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Submissions this month"
          value={data.summary.submissions.thisMonth}
          hint={data.summary.submissions.today + " today · " + data.summary.submissions.thisWeek + " this week"}
          icon={Send}
        />
        <KpiCard
          label="Interviews next 14 days"
          value={data.summary.interviews.upcoming}
          hint={data.summary.interviews.today + " today · " + data.summary.interviews.thisWeek + " this week"}
          icon={Video}
        />
        <KpiCard
          label="Placements this month"
          value={data.summary.placementsThisMonth}
          hint="Submissions that reached placed"
          icon={TrendingUp}
        />
        <KpiCard
          label="Open pipeline"
          value={data.summary.submissions.open}
          hint="Submitted, reviewing or in interview"
          icon={Users}
        />
      </section>

      <ChartPanel
        title="Six-month trend"
        description="Submissions, interview-stage rows and placements per month. Click a month to open its submission rows."
      >
        <TrendChart
          label="Submissions, interview stage and placements over the last six months"
          series={trendSeries}
          buckets={trendBuckets}
        />
      </ChartPanel>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartPanel
          title="Interview outcomes"
          description={"Every interview round in " + monthLabel(search.month) + " by status."}
        >
          <BarChart
            label={"Interview rounds by status in " + monthLabel(search.month)}
            items={interviewItems}
            valueLabel="rounds"
            emptyLabel="No interviews recorded in this month."
          />
        </ChartPanel>
        <ChartPanel
          title="Pipeline conversion"
          description="Submissions to interviews to placements for the selected month, each against last month."
        >
          <BarChart
            label={"Submissions, interviews and placements in " + monthLabel(search.month)}
            items={conversionItems}
            emptyLabel="No pipeline data for this month."
          />
        </ChartPanel>
      </div>

      <PageSurface label="Per-recruiter scoreboard">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-sm font-semibold">Recruiter scoreboard</h2>
            <p className="text-xs text-muted-foreground">
              {monthLabel(search.month)} against {monthLabel(data.scoreboard.previousMonth)}. Everyone in the company is listed, including zero activity.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {[
              { key: "submissions", label: "Submissions", value: totals.submissions, delta: totals.submissions - previous.submissions },
              { key: "interviews", label: "Interviews", value: totals.interviews, delta: totals.interviews - previous.interviews },
              { key: "placements", label: "Placements", value: totals.placements, delta: totals.placements - previous.placements },
            ].map((item) => (
              <span key={item.key} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1">
                <span className="text-muted-foreground">{item.label}</span>
                <span className="font-medium tabular-nums">{item.value}</span>
                <Delta value={item.delta} />
              </span>
            ))}
          </div>
        </div>

        {scoreboardRows.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No team members to score</EmptyTitle>
              <EmptyDescription>Invite the team from the Team page, then come back.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Submissions</TableHead>
                <TableHead className="text-right">Interviews</TableHead>
                <TableHead className="text-right">Placements</TableHead>
                <TableHead className="text-right">Sub → interview</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scoreboardRows.map((row) => (
                <TableRow key={row.userId}>
                  <TableCell>
                    <span className="font-medium">{row.name}</span>
                    <span className="block text-xs text-muted-foreground">{row.role}</span>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      to="/submissions"
                      search={{ ...SUBMISSIONS_SEARCH, month: search.month, recruiterId: row.userId }}
                      className="tabular-nums underline-offset-4 hover:underline"
                    >
                      {row.submissions}
                    </Link>
                    <ScoreDelta value={row.delta.submissions} />
                    <Meter value={row.submissions} max={maxSubmissions} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      to="/interviews"
                      search={{ ...INTERVIEWS_SEARCH, month: search.month, salesPersonId: row.userId }}
                      className="tabular-nums underline-offset-4 hover:underline"
                    >
                      {row.interviews}
                    </Link>
                    <ScoreDelta value={row.delta.interviews} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      to="/submissions"
                      search={{ ...SUBMISSIONS_SEARCH, month: search.month, recruiterId: row.userId, status: "placed" }}
                      className="tabular-nums underline-offset-4 hover:underline"
                    >
                      {row.placements}
                    </Link>
                    <ScoreDelta value={row.delta.placements} />
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="tabular-nums text-muted-foreground">
                      {formatPercent(conversionRate(row.interviews, row.submissions))}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PageSurface>

      <PageSurface label="Consultant by vendor matrix">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b p-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-sm font-semibold">Consultant × vendor</h2>
            <p className="text-xs text-muted-foreground">
              Every submitted pair in {monthLabel(search.month)} with its count and latest outcome.
              {data.matrix.truncated
                ? " This month is large: the matrix is cut at " + data.matrix.rowLimit.toLocaleString() + " rows."
                : ""}
            </p>
          </div>
          <div className="flex w-full max-w-64 flex-col gap-1">
            <Label htmlFor="matrix-filter" className="sr-only">
              Filter consultant or vendor
            </Label>
            <Input
              id="matrix-filter"
              value={matrixQuery}
              onChange={(event) => setMatrixQuery(event.target.value)}
              placeholder="Filter consultant or vendor"
            />
          </div>
        </div>

        {visibleMatrixRows.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No submissions for this filter</EmptyTitle>
              <EmptyDescription>
                Clear the person filter, pick another month, or import a submission sheet.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Consultant</TableHead>
                  <TableHead>Vendor / client</TableHead>
                  <TableHead className="text-right">Submissions</TableHead>
                  <TableHead>Latest status</TableHead>
                  <TableHead>Last submitted</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleMatrixRows.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell>
                      <Link
                        to="/submissions"
                        search={{ ...SUBMISSIONS_SEARCH, month: search.month, q: row.consultantName }}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {row.consultantName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Link
                        to="/submissions"
                        search={{ ...SUBMISSIONS_SEARCH, month: search.month, q: row.vendor }}
                        className="underline-offset-4 hover:underline"
                      >
                        {row.vendor}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        to="/submissions"
                        search={{ ...SUBMISSIONS_SEARCH, month: search.month, q: row.vendor }}
                        className="tabular-nums underline-offset-4 hover:underline"
                      >
                        {row.submissions}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(row.latestStatus)}>
                        {row.latestStatus.replaceAll("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <span className="text-muted-foreground">{dateFormat.format(row.latestAt)}</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {matrixRows.length > visibleMatrixRows.length ? (
              <p className="border-t px-4 py-3 text-xs text-muted-foreground">
                Showing the {visibleMatrixRows.length} busiest of {matrixRows.length} pairs. Narrow with the filter.
              </p>
            ) : null}
          </>
        )}
      </PageSurface>
    </PageShell>
  )
}

import { useMemo } from "react"
import { Link, createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  DEFAULT_JOB_SEARCH,
  JobFilters,
  employmentLabel,
  formatDate,
  formatExperience,
  formatRate,
  hasActiveJobFilters,
  jobSearchParams,
  jobSearchUrlNeedsCleanup,
  listPublicCompaniesFn,
  listPublicLocationsFn,
  listPublicRequirementsPageFn,
  modeLabel,
  resolveJobSearch,
  validateJobSearch,
  type JobListSearch,
} from "@/features/public-requirements"
import { getSession } from "@/lib/auth.functions"
import { PageSurface, TablePagination } from "@/features/shell"

function isNewJob(publishedAt: string | null): boolean {
  return publishedAt != null && Date.now() - new Date(publishedAt).getTime() < 86_400_000
}

export const Route = createFileRoute("/_public/jobs/")({
  validateSearch: validateJobSearch,
  beforeLoad: ({ location }) => {
    if (jobSearchUrlNeedsCleanup(location.searchStr)) {
      const raw: Record<string, string> = {}
      for (const [key, value] of new URLSearchParams(location.searchStr)) raw[key] = value
      throw redirect({
        to: "/jobs",
        search: jobSearchParams(resolveJobSearch(validateJobSearch(raw))),
        replace: true,
      })
    }
  },
  loaderDeps: ({ search }) => resolveJobSearch(search),
  loader: async ({ deps }) => {
    const session = await getSession().catch(() => null)
    const [result, cities, companies] = await Promise.all([
      listPublicRequirementsPageFn({ data: deps }),
      listPublicLocationsFn({ data: {} }),
      listPublicCompaniesFn({ data: {} }),
    ])
    return { ...result, cities, companies, isAuthed: !!session?.user }
  },
  head: () => ({
    meta: [
      { title: "Jobs | Project S" },
      {
        name: "description",
        content:
          "Browse open jobs on Project S — C2C, W2, C2H and full-time roles from participating teams. Sign in to submit a consultant.",
      },
    ],
  }),
  component: AllJobsPage,
})

function AllJobsPage() {
  const data = Route.useLoaderData()
  const rawSearch = Route.useSearch()
  const search = useMemo(() => resolveJobSearch(rawSearch), [rawSearch])
  const navigate = useNavigate()
  const router = useRouter()
  const rows = data.ok ? data.items : []
  const hasFilters = hasActiveJobFilters(search)

  function go(next: JobListSearch) {
    void navigate({ to: "/jobs", search: jobSearchParams({ ...next, page: 1 }) })
  }

  function reset() {
    go(DEFAULT_JOB_SEARCH)
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Open jobs</h1>
        <p className="text-sm text-muted-foreground">
          Published jobs from participating teams. Sign in to submit a candidate.
        </p>
      </div>

      {!data.ok ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load jobs</AlertTitle>
          <AlertDescription>
            <span className="block">{data.message}</span>
            <Button type="button" variant="outline" className="mt-3" onClick={() => void router.invalidate()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <PageSurface label="All jobs">
        <JobFilters
          idPrefix="all-jobs"
          search={search}
          locations={data.cities}
          companies={data.companies}
          onChange={go}
          onReset={reset}
          showReset={hasFilters}
        />

        {!data.ok ? null : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
            <p className="text-sm font-medium">No jobs match</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Try a broader search or clear the filters to see the full public listing.
            </p>
            <Button type="button" variant="outline" className="mt-2" onClick={reset}>
              Clear filters
            </Button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Contract</TableHead>
                    <TableHead>Work mode</TableHead>
                    <TableHead>Visa</TableHead>
                    <TableHead>Rate</TableHead>
                    <TableHead>Experience</TableHead>
                    <TableHead>Published</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <Link
                          to="/jobs/$slug"
                          params={{ slug: row.slug ?? row.id }}
                          className="font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {row.title}
                        </Link>
                        {isNewJob(row.publishedAt) ? (
                          <Badge variant="secondary" className="ml-2">New</Badge>
                        ) : null}
                        {row.postedByCompany?.name || row.skills.length > 0 ? (
                          <span className="block text-sm text-muted-foreground">
                            {[row.postedByCompany?.name, row.skills.slice(0, 3).join(", ")].filter(Boolean).join(" \u00b7 ")}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>{row.location ?? "\u2014"}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{employmentLabel(row.employmentType)}</Badge>
                      </TableCell>
                      <TableCell>{modeLabel(row.workMode) ?? "\u2014"}</TableCell>
                      <TableCell>{row.workAuthorization ?? "\u2014"}</TableCell>
                      <TableCell>{formatRate(row) ?? "\u2014"}</TableCell>
                      <TableCell>{formatExperience(row) ?? "\u2014"}</TableCell>
                      <TableCell>{formatDate(row.publishedAt) ?? "\u2014"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="border-t px-4 py-3">
              <TablePagination
                page={search.page}
                total={data.total}
                pageSize={search.pageSize}
                onPageChange={(nextPage) =>
                  void navigate({ to: "/jobs", search: jobSearchParams({ ...search, page: nextPage }) })
                }
                onPageSizeChange={(pageSize) =>
                  void navigate({ to: "/jobs", search: jobSearchParams({ ...search, pageSize, page: 1 }) })
                }
              />
            </div>
          </>
        )}
      </PageSurface>
    </div>
  )
}

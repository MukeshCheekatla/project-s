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
  DEFAULT_CONSULTANT_SEARCH,
  PublicCandidateFilters,
  consultantSearchParams,
  consultantSearchUrlNeedsCleanup,
  formatExperience,
  formatRate,
  hasActiveConsultantFilters,
  resolveConsultantSearch,
  validateConsultantSearch,
  type ConsultantListSearch,
  type PublicConsultantFilters,
} from "@/features/candidates"
import { listPublicConsultantsPageFn } from "@/features/candidates/functions"
import { PageSurface, TablePagination } from "@/features/shell"

export const ALL_CANDIDATES_SEARCH: PublicConsultantFilters = {
  q: "",
  skills: "",
  mode: "all",
  visa: "",
  state: "",
  city: "",
  minRate: "",
}

export const Route = createFileRoute("/_public/all-candidates")({
  validateSearch: validateConsultantSearch,
  beforeLoad: ({ location }) => {
    if (consultantSearchUrlNeedsCleanup(location.searchStr)) {
      const raw: Record<string, string> = {}
      for (const [key, value] of new URLSearchParams(location.searchStr)) raw[key] = value
      throw redirect({
        to: "/all-candidates",
        search: consultantSearchParams(resolveConsultantSearch(validateConsultantSearch(raw))),
        replace: true,
      })
    }
  },
  loaderDeps: ({ search }) => resolveConsultantSearch(search),
  loader: async ({ deps }) => listPublicConsultantsPageFn({ data: deps }),
  component: AllCandidatesPage,
})

function AllCandidatesPage() {
  const data = Route.useLoaderData()
  const rawSearch = Route.useSearch()
  const search = useMemo(() => resolveConsultantSearch(rawSearch), [rawSearch])
  const navigate = useNavigate()
  const router = useRouter()
  const hasFilters = hasActiveConsultantFilters(search)

  function go(next: ConsultantListSearch) {
    void navigate({ to: "/all-candidates", search: consultantSearchParams({ ...next, page: 1 }) })
  }

  function reset() {
    go(DEFAULT_CONSULTANT_SEARCH)
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Consultants</h1>
        <p className="text-sm text-muted-foreground">
          Available bench consultants from participating teams. Open a profile to see skills, rate and location.
        </p>
      </div>

      <PageSurface label="All consultants">
        <PublicCandidateFilters
          idPrefix="all-candidates"
          search={search}
          onChange={go}
          onReset={reset}
          showReset={hasFilters}
        />

        {!data.ok ? (
          <Alert variant="destructive" className="m-4">
            <AlertTitle>Could not load consultants</AlertTitle>
            <AlertDescription>
              <span className="block">{data.message}</span>
              <Button type="button" variant="outline" className="mt-3" onClick={() => void router.invalidate()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        ) : data.items.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
            <p className="text-sm font-medium">No consultants match</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Try a broader search or clear the filters to see all available consultants.
            </p>
            {hasFilters ? (
              <Button type="button" variant="outline" className="mt-2" onClick={reset}>
                Clear filters
              </Button>
            ) : null}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Consultant</TableHead>
                <TableHead>Skills</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Authorization</TableHead>
                <TableHead>Exp</TableHead>
                <TableHead>Rate</TableHead>
                <TableHead>Availability</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="flex flex-col">
                      <Link
                        to="/consultants/$id"
                        params={{ id: item.id }}
                        className="font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {item.fullName}
                      </Link>
                      <span className="text-sm text-muted-foreground">{item.title}</span>
                    </div>
                  </TableCell>
                  <TableCell>{item.skills.join(", ") || "—"}</TableCell>
                  <TableCell>{item.location ?? "—"}</TableCell>
                  <TableCell>{item.workAuthorization ?? "—"}</TableCell>
                  <TableCell>{formatExperience(item.experienceYears) ?? "—"}</TableCell>
                  <TableCell>{formatRate(item.rateUsd) ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">Available</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <div className="border-t px-4 py-3">
          <TablePagination
            page={search.page}
            total={data.total}
            pageSize={search.pageSize}
            onPageChange={(nextPage) =>
              void navigate({ to: "/all-candidates", search: consultantSearchParams({ ...search, page: nextPage }) })
            }
            onPageSizeChange={(pageSize) =>
              void navigate({ to: "/all-candidates", search: consultantSearchParams({ ...search, pageSize, page: 1 }) })
            }
          />
        </div>
      </PageSurface>
    </div>
  )
}

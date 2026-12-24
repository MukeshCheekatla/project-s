import {
  useMemo, useState, type ChangeEvent, type FormEvent, useEffect } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type PaginationState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  FileSearch,
  TriangleAlert,
} from "lucide-react"
import { Button } from "@/components/wrappers/button"

import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/wrappers/dropdown-menu"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { Textarea } from "@/components/wrappers/textarea"
import { SelectField } from "@/components/wrappers/select"
import { ComboboxField } from "@/components/wrappers/combobox"
import {
  DEFAULT_CANDIDATE_SEARCH,
  candidateSearchSchema,
  type CandidateSearch,
} from "@/features/candidate-search"
import { listCities, searchConsultantsPage, searchRequirementsByResume } from "@/features/discovery/functions"
import { listPublicConsultantsPageFn } from "@/features/candidates/functions"
import {
  parseTalentScope,
  publicFiltersFromSearch,
  publicSortFromSearch,
  type TalentScope,
} from "./-candidates-scope-helpers"
import { employmentLabel, modeLabel } from "@/features/public-requirements"
import { PageShell, PageSurface,
  TablePagination,
  FilterBar,
  FilterKeyword,
  FilterResetButton,
} from "@/features/shell"

function str(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 ? n : fallback
}

/**
 * Page URL state: the shared candidate search plus the talent scope toggle.
 * scope is optional in the type so existing /candidates links that omit it
 * keep type-checking; validateSearch always fills it (default "team").
 */
type TalentSearch = CandidateSearch & { scope?: TalentScope }

/** One table row in either scope; public rows are PII-safe projections, team rows expose the bench shape. */
type TalentRow = {
  id: string
  fullName: string
  title: string
  skills: string[]
  location: string | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: string
  source: "team" | "public"
}

function validateSearch(search: Record<string, unknown>): TalentSearch {
  const scope = parseTalentScope(search.scope)
  const parsed = candidateSearchSchema.safeParse({
    q: str(search.q),
    posted: str(search.posted) || "any",
    state: str(search.state),
    city: str(search.city),
    mode: str(search.mode) || "any",
    visa: str(search.visa),
    availability: str(search.availability) || "all",
    page: num(search.page, 1),
    pageSize: Math.min(100, num(search.pageSize, 20)),
    sort: str(search.sort) || "updatedAt.desc",
  })
  return parsed.success ? { ...parsed.data, scope } : { ...DEFAULT_CANDIDATE_SEARCH, scope }
}

type ResumeMatchItem = {
  id: string
  title: string
  clientName: string | null
  location: string | null
  workMode: string | null
  employmentType: string
  rateUsd: number | null
  experienceYears: number | null
  slug: string | null
  isPublic: boolean
  source: "own" | "public"
  score: number
  reasons: string[]
  gaps: string[]
}

type ResumeSearchResult = {
  profile: {
    title: string
    skills: string[]
    location: string | null
    workAuthorization: string | null
    experienceYears: number | null
    rateUsd: number | null
  }
  items: ResumeMatchItem[]
}

export const Route = createFileRoute("/_app/_bench/candidates")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const citiesPromise = listCities({ data: {} }).catch(() => [])
    const scope = parseTalentScope(deps.scope)
    if (scope === "public") {
      // Cross-employer public talent: the existing public listing fn (same
      // one behind /all-candidates). No team scope is applied — only
      // published, available profiles are ever returned.
      const [page, cities] = await Promise.all([
        listPublicConsultantsPageFn({ data: publicFiltersFromSearch(deps) }),
        citiesPromise,
      ])
      const items: TalentRow[] = page.items.map((item) => ({
        id: item.id,
        fullName: item.fullName,
        title: item.title,
        skills: item.skills,
        location: item.location,
        workAuthorization: item.workAuthorization,
        experienceYears: item.experienceYears,
        rateUsd: item.rateUsd,
        availability: item.availability,
        source: "public" as const,
      }))
      return { items, total: page.total, page: page.page, pageSize: page.pageSize, pageCount: page.pageCount, cities, scope }
    }
    const [page, cities] = await Promise.all([
      searchConsultantsPage({
        data: {
          q: deps.q,
          posted: deps.posted,
          state: deps.state,
          city: deps.city,
          workMode: deps.mode,
          visa: deps.visa,
          availability: deps.availability,
          status: "all" as const,
          page: deps.page,
          pageSize: deps.pageSize,
          sort: deps.sort,
        },
      }),
      citiesPromise,
    ])
    const items: TalentRow[] = page.items.map((item) => ({
      id: item.id,
      fullName: item.fullName,
      title: item.title,
      skills: item.skills,
      location: item.location,
      workAuthorization: item.workAuthorization,
      experienceYears: item.experienceYears,
      rateUsd: item.rateUsd,
      availability: item.availability,
      source: "team" as const,
    }))
    return { items, total: page.total, page: page.page, pageSize: page.pageSize, pageCount: page.pageCount, cities, scope }
  },
  component: CandidatesPage,
})

function availabilityLabel(value: string | null): string {
  switch (value) {
    case "available":
      return "Available"
    case "on_project":
      return "On project"
    case "on_hold":
      return "On hold"
    case "unavailable":
      return "Unavailable"
    default:
      return "—"
  }
}

const COLUMN_LABELS: Record<string, string> = {
  fullName: "Candidate",
  skills: "Skills",
  location: "Location",
  workAuthorization: "Authorization",
  experienceYears: "Exp",
  rateUsd: "Rate",
  availability: "Availability",
}

function CandidatesPage() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  type Row = (typeof data.items)[number]

  const [q, setQ] = useState(search.q)
  const [visibility, setVisibility] = useState<VisibilityState>({})

  const [resumeOpen, setResumeOpen] = useState(false)
  const [resumeText, setResumeText] = useState("")
  const [resumeFileName, setResumeFileName] = useState("")
  const [resumeBusy, setResumeBusy] = useState(false)
  const [resumeError, setResumeError] = useState<string | null>(null)
  const [resumeResult, setResumeResult] = useState<ResumeSearchResult | null>(null)

  function go(next: TalentSearch) {
    void navigate({ to: "/candidates", search: next })
  }

  function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    go({ ...search, q, page: 1 })
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== search.q) go({ ...search, q, page: 1 })
    }, 500)
    return () => clearTimeout(t)
  }, [q, search])

  const isFiltered =
    q !== "" || search.visa !== "" || search.state !== "" || search.city !== "" ||
    search.posted !== "any" || search.mode !== "any" || search.availability !== "all"

  function resetFilters() {
    setQ("")
    go({ ...DEFAULT_CANDIDATE_SEARCH, scope: search.scope })
  }

  async function handleResumeFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    if (file.size > 200_000) {
      setResumeError("That file is larger than 200k characters. Paste a smaller excerpt instead.")
      return
    }
    try {
      setResumeText((await file.text()).slice(0, 200_000))
      setResumeFileName(file.name)
      setResumeError(null)
    } catch {
      setResumeError("Could not read that file. Paste the resume text instead.")
    }
  }

  async function handleResumeSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (resumeBusy || !resumeText.trim()) return
    setResumeBusy(true)
    setResumeError(null)
    try {
      const result = await searchRequirementsByResume({
        data: { resumeText: resumeText.trim(), limit: 20 },
      })
      setResumeResult(result)
    } catch {
      setResumeError("Could not search by resume right now. Try again.")
    } finally {
      setResumeBusy(false)
    }
  }

  const sorting: SortingState = useMemo(() => {
    if (search.scope === "public") return []
    if (search.sort.startsWith("updatedAt.")) return []
    const [field, dir] = search.sort.split(".")
    return [{ id: field, desc: dir !== "asc" }]
  }, [search.sort])

  const pagination: PaginationState = {
    pageIndex: search.page - 1,
    pageSize: search.pageSize,
  }

  function handlePaginationChange(
    updater: PaginationState | ((old: PaginationState) => PaginationState),
  ) {
    const next = typeof updater === "function" ? updater(pagination) : updater
    go({ ...search, page: next.pageIndex + 1, pageSize: next.pageSize })
  }

  function handleSortingChange(
    updater: SortingState | ((old: SortingState) => SortingState),
  ) {
    const next = typeof updater === "function" ? updater(sorting) : updater
    const first = next[0]
    const sort = first
      ? (first.id + "." + (first.desc ? "desc" : "asc")) as CandidateSearch["sort"]
      : "updatedAt.desc"
    go({ ...search, sort, page: 1 })
  }

  function sortHeader(label: string) {
    // Public ordering is chosen with the Sort select, so headers are not sortable there.
    if (search.scope === "public") return () => <span>{label}</span>
    return ({ column }: { column: Column<Row> }) => (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-ml-3 h-8"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        <span className="flex items-center gap-1">
          {label}
          {column.getIsSorted() === "asc" ? (
            <ArrowUp />
          ) : column.getIsSorted() === "desc" ? (
            <ArrowDown />
          ) : (
            <ArrowUpDown />
          )}
        </span>
      </Button>
    )
  }

  const columns = useMemo<Array<ColumnDef<Row>>>(
    () => [
      {
        accessorKey: "fullName",
        header: sortHeader("Candidate"),
        cell: ({ row }) => {
          const item = row.original
          return (
            <div className="flex flex-col gap-1">
              {item.source === "public" ? (
                <Link
                  to="/consultants/$id"
                  params={{ id: item.id }}
                  className="font-medium hover:underline"
                >
                  {item.fullName ?? item.title ?? "—"}
                </Link>
              ) : (
                <Link
                  to="/candidates/$id"
                  params={{ id: item.id }}
                  className="font-medium hover:underline"
                >
                  {item.fullName ?? item.title ?? "—"}
                </Link>
              )}
              {item.title && item.title !== item.fullName ? (
                <span className="text-sm text-muted-foreground">{item.title}</span>
              ) : null}
              {item.source === "public" ? (
                <span>
                  <Badge variant="secondary">Public</Badge>
                </span>
              ) : null}
            </div>
          )
        },
      },
      {
        accessorKey: "skills",
        header: "Skills",
        enableSorting: false,
        cell: ({ row }) => row.original.skills.join(", ") || "—",
      },
      {
        accessorKey: "location",
        header: "Location",
        enableSorting: false,
        cell: ({ row }) => row.original.location ?? "—",
      },
      {
        accessorKey: "workAuthorization",
        header: "Authorization",
        enableSorting: false,
        cell: ({ row }) => row.original.workAuthorization ?? "—",
      },
      {
        accessorKey: "experienceYears",
        header: sortHeader("Exp"),
        cell: ({ row }) => {
          const value = row.original.experienceYears
          return value == null ? "—" : value + " yrs"
        },
      },
      {
        accessorKey: "rateUsd",
        header: sortHeader("Rate"),
        cell: ({ row }) => {
          const value = row.original.rateUsd
          return value == null ? "—" : "$" + value + "/hr"
        },
      },
      {
        accessorKey: "availability",
        header: "Availability",
        enableSorting: false,
        cell: ({ row }) => (
          <Badge variant="secondary">{availabilityLabel(row.original.availability)}</Badge>
        ),
      },
    ],
    [search.scope],
  )

  const table = useReactTable({
    data: data.items,
    columns,
    state: { pagination, sorting, columnVisibility: visibility },
    onPaginationChange: handlePaginationChange,
    onSortingChange: handleSortingChange,
    onColumnVisibilityChange: setVisibility,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    pageCount: data.pageCount,
  })

  return (
    <PageShell
      title="Candidates"
      description={search.scope === "public" ? "Published consultants from all teams on the public marketplace." : "Search consultants on your team bench with boolean keywords and filters."}
      actions={
        <Button type="button" onClick={() => setResumeOpen(true)}>
          <FileSearch data-icon="inline-start" />
          Search by resume
        </Button>
      }
    >
      <PageSurface label="Candidate results">
        <FilterBar onSubmit={handleApply}>
            <SelectField
              label="Scope" labelClassName="sr-only"
              name="scope"
              className="w-full sm:w-44"
              value={parseTalentScope(search.scope)}
              options={[
                { value: "team", label: "My team" },
                { value: "public", label: "All public talent" },
              ]}
              onValueChange={(v) => go({ ...search, scope: parseTalentScope(v), posted: "any", availability: "all", sort: "updatedAt.desc", page: 1 })}
            />
            {search.scope === "public" ? (
              <SelectField
                label="Sort" labelClassName="sr-only"
                name="public-sort"
                className="w-full sm:w-48"
                value={publicSortFromSearch(search.sort)}
                options={[
                  { value: "updatedAt.desc", label: "Newest" },
                  { value: "rateUsd.asc", label: "Rate: low to high" },
                  { value: "rateUsd.desc", label: "Rate: high to low" },
                  { value: "experienceYears.desc", label: "Most experienced" },
                ]}
                onValueChange={(v) => go({ ...search, sort: publicSortFromSearch(v ?? ""), page: 1 })}
              />
            ) : null}
            <FilterKeyword id="cand-q" label={search.scope === "public" ? "Keyword search" : "Keyword search (boolean)"} value={q} onChange={setQ} placeholder="Search consultants…" />
            <SelectField
              label="Posted" labelClassName="sr-only"
              name="posted"
              disabled={search.scope === "public"}
              className="w-full sm:w-36"
              value={search.posted}
              options={[
                { value: "any", label: "Any time" },
                { value: "24h", label: "Last 24 hours" },
                { value: "7d", label: "Last 7 days" },
                { value: "30d", label: "Last 30 days" },
              ]}
              onValueChange={(v) => go({ ...search, posted: (v as CandidateSearch["posted"]) ?? "any", page: 1 })}
            />
            <SelectField
              label="Work mode" labelClassName="sr-only"
              name="mode"
              className="w-full sm:w-36"
              value={search.mode}
              options={[
                { value: "any", label: "Any mode" },
                { value: "remote", label: "Remote" },
                { value: "hybrid", label: "Hybrid" },
                { value: "onsite", label: "Onsite" },
              ]}
              onValueChange={(v) => go({ ...search, mode: (v as CandidateSearch["mode"]) ?? "any", page: 1 })}
            />
            <SelectField
              label="Availability" labelClassName="sr-only"
              name="availability"
              disabled={search.scope === "public"}
              className="w-full sm:w-36"
              value={search.availability}
              options={[
                { value: "all", label: "All" },
                { value: "available", label: "Available" },
                { value: "on_project", label: "On project" },
                { value: "on_hold", label: "On hold" },
                { value: "unavailable", label: "Unavailable" },
              ]}
              onValueChange={(v) => go({ ...search, availability: (v as CandidateSearch["availability"]) ?? "all", page: 1 })}
            />
            <SelectField
              label="Visa"
              labelClassName="sr-only"
              name="visa"
              className="w-full sm:w-32"
              value={search.visa || "any"}
              options={[
                { value: "any", label: "Any visa" },
                { value: "H1B", label: "H1B" },
                { value: "GC", label: "Green Card" },
                { value: "USC", label: "US Citizen" },
                { value: "GC-EAD", label: "GC-EAD" },
                { value: "H4 EAD", label: "H4 EAD" },
                { value: "OPT-EAD", label: "OPT-EAD" },
                { value: "TN", label: "TN" },
              ]}
              onValueChange={(v) => go({ ...search, visa: v === "any" ? "" : (v ?? ""), page: 1 })}
            />
            <ComboboxField
              label="State"
              labelClassName="sr-only"
              name="state"
              className="w-full sm:w-28"
              value={search.state || null}
              placeholder="Any state"
              options={[...new Set(data.cities.map((c) => c.state).filter(Boolean))].sort().map((s) => ({ value: s, label: s }))}
              onValueChange={(v) => go({ ...search, state: v ?? "", city: "", page: 1 })}
            />
            <ComboboxField
              label="City"
              labelClassName="sr-only"
              name="city"
              className="w-full sm:w-40"
              value={search.state ? search.city || null : null}
              placeholder="Any city"
              disabled={!search.state}
              options={data.cities.filter((c) => !search.state || c.state === search.state).map((c) => ({ value: c.city, label: c.label }))}
              onValueChange={(v) => go({ ...search, city: v ?? "", page: 1 })}
            />
          
          
          {isFiltered ? (
            <FilterResetButton onClick={resetFilters} />
          ) : null}
        </FilterBar>

        {data.total === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
            <p className="text-sm font-medium">No candidates match</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Try a broader query or clear the filters.
            </p>
            <Button type="button" variant="outline" className="mt-2" onClick={() => { setQ(""); go({ ...DEFAULT_CANDIDATE_SEARCH, scope: search.scope }) }}>
              Clear filters
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <p className="text-sm text-muted-foreground">
                {data.total} {data.total === 1 ? "candidate" : "candidates"}
              </p>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline">
                    Columns
                    <ChevronDown data-icon="inline-end" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {table
                    .getAllLeafColumns()
                    .filter((column) => column.getCanHide())
                    .map((column) => (
                      <DropdownMenuCheckboxItem
                        key={column.id}
                        checked={column.getIsVisible()}
                        onCheckedChange={(value) => column.toggleVisibility(!!value)}
                      >
                        {COLUMN_LABELS[column.id] ?? column.id}
                      </DropdownMenuCheckboxItem>
                    ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="flex flex-col gap-3 p-4 sm:hidden">
              {data.items.map((item) => (
                <div key={item.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-sm">
                  <div className="flex flex-col gap-1">
                    {item.source === "public" ? (
                      <Link to="/consultants/$id" params={{ id: item.id }} className="font-medium hover:underline">
                        {item.fullName ?? item.title ?? "—"}
                      </Link>
                    ) : (
                      <Link to="/candidates/$id" params={{ id: item.id }} className="font-medium hover:underline">
                        {item.fullName ?? item.title ?? "—"}
                      </Link>
                    )}
                    {item.title && item.title !== item.fullName ? (
                      <span className="text-sm text-muted-foreground">{item.title}</span>
                    ) : null}
                  </div>
                  {item.skills.length > 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {item.skills.slice(0, 3).join(", ")}{item.skills.length > 3 ? " +" + (item.skills.length - 3) + " more" : ""}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm text-muted-foreground">
                      {[
                        item.location,
                        item.workAuthorization,
                        item.experienceYears != null ? item.experienceYears + " yrs" : null,
                        item.rateUsd != null ? "$" + item.rateUsd + "/hr" : null,
                      ].filter(Boolean).join(" · ")}
                    </span>
                    <Badge variant="secondary">{availabilityLabel(item.availability)}</Badge>
                    {item.source === "public" ? <Badge variant="secondary">Public</Badge> : null}
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto sm:block">
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <TableHead key={header.id}>
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.header, header.getContext())}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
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
                onPageChange={(nextPage) => table.setPageIndex(nextPage - 1)}
                onPageSizeChange={(nextPageSize) => go({ ...search, pageSize: nextPageSize, page: 1 })}
              />
            </div>
          </>
        )}
      </PageSurface>

      <Dialog
        open={resumeOpen}
        onOpenChange={(open) => setResumeOpen(open)}
        title="Search by resume"
        description="Paste a resume and see the open requirements it fits, scored with reasons. Nothing is saved."
        contentClassName="max-w-2xl"
      >
        <form onSubmit={handleResumeSearch} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="resume-search-text">Resume text</Label>
            <Textarea
              id="resume-search-text"
              rows={8}
              value={resumeText}
              onChange={(event) => setResumeText(event.target.value)}
              placeholder="Paste resume or CV text here…"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="resume-search-file">Or read a .txt or .md file</Label>
            <Input
              id="resume-search-file"
              type="file"
              accept=".txt,.md,text/plain,text/markdown"
              onChange={(event) => void handleResumeFile(event)}
            />
            {resumeFileName ? (
              <p className="text-xs text-muted-foreground">{resumeFileName}</p>
            ) : null}
          </div>
          {resumeError ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not search by resume</AlertTitle>
              <AlertDescription>{resumeError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={resumeBusy || !resumeText.trim()}>
              {resumeBusy ? <Spinner data-icon="inline-start" /> : null}
              {resumeBusy ? "Searching…" : "Find matching requirements"}
            </Button>
          </div>
          {resumeBusy ? (
            <div className="flex flex-col gap-2">
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} className="h-10 w-full" />
              ))}
            </div>
          ) : resumeResult && resumeResult.items.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia><FileSearch /></EmptyMedia>
                <EmptyTitle>No matching open requirements</EmptyTitle>
                <EmptyDescription>
                  No open requirement scored for this resume yet. Try a resume with more
                  skills listed, or check back when more teams publish.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : resumeResult ? (
            <div className="flex flex-col gap-1">
              <p className="text-xs text-muted-foreground">
                Read from the resume:{" "}
                {resumeResult.profile.skills.length
                  ? resumeResult.profile.skills.join(", ")
                  : "no skills recognised"}
                {resumeResult.profile.experienceYears != null
                  ? " · " + resumeResult.profile.experienceYears + " yrs"
                  : ""}
                {resumeResult.profile.workAuthorization
                  ? " · " + resumeResult.profile.workAuthorization
                  : ""}
                {resumeResult.profile.location ? " · " + resumeResult.profile.location : ""}
              </p>
              <ul className="flex flex-col">
                {resumeResult.items.map((item) => (
                  <li key={item.id} className="flex flex-col gap-1 border-b py-3 last:border-b-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-col gap-1">
                        {item.isPublic && item.slug ? (
                          <Link
                            to="/jobs/$slug"
                            params={{ slug: item.slug }}
                            className="font-medium hover:underline"
                          >
                            {item.title}
                          </Link>
                        ) : item.isPublic ? (
                          <Link
                            to="/matches"
                            search={{ candidateId: "", requirementId: item.id, q: "" }}
                            className="font-medium hover:underline"
                          >
                            {item.title}
                          </Link>
                        ) : (
                          <span className="font-medium">{item.title}</span>
                        )}
                        <p className="text-sm text-muted-foreground">
                          {[
                            item.clientName ?? (item.source === "own" ? "Your team" : "Public requirement"),
                            item.location,
                            employmentLabel(item.employmentType),
                            modeLabel(item.workMode),
                            item.rateUsd ? "$" + item.rateUsd + "/hr" : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {item.reasons.length ? (
                          <p className="text-xs text-muted-foreground">
                            {item.reasons.slice(0, 3).join(" · ")}
                          </p>
                        ) : null}
                        {item.gaps.length ? (
                          <p className="text-xs text-muted-foreground">
                            Gap: {item.gaps[0]}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant="secondary">
                          {item.source === "own" ? "Your team" : "Public"}
                        </Badge>
                        <Badge variant="secondary">{Math.round(item.score)}</Badge>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </form>
      </Dialog>
    </PageShell>
  )
}
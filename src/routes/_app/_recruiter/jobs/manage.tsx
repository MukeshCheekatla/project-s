import { useMemo, useState } from "react"
import { Link, createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router"
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
  type PaginationState,
} from "@tanstack/react-table"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Copy, Download, Eye, TriangleAlert } from "lucide-react"
import { toast } from "@/components/wrappers/toast"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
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
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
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
  metaLine,
  modeLabel,
  resolveJobSearch,
  validateJobSearch,
  type JobListSearch,
  type RequirementRow,
} from "@/features/public-requirements"
import { PageShell, PageSurface, TablePagination } from "@/features/shell"
import {
  getRequirementContact,
  RequirementContactBlock,
} from "@/routes/_app/-requirement-contact"

export const Route = createFileRoute("/_app/_recruiter/jobs/manage")({
  validateSearch: validateJobSearch,
  beforeLoad: ({ location }) => {
    if (jobSearchUrlNeedsCleanup(location.searchStr)) {
      const raw: Record<string, string> = {}
      for (const [key, value] of new URLSearchParams(location.searchStr)) raw[key] = value
      throw redirect({
        to: "/jobs/manage",
        search: jobSearchParams(resolveJobSearch(validateJobSearch(raw))),
        replace: true,
      })
    }
  },
  loaderDeps: ({ search }) => resolveJobSearch(search),
  loader: async ({ deps }) => {
    const [result, cities, companies] = await Promise.all([
      listPublicRequirementsPageFn({ data: deps }),
      listPublicLocationsFn({ data: {} }),
      listPublicCompaniesFn({ data: {} }),
    ])
    return { ...result, cities, companies }
  },
  component: RequirementsPage,
})

function RequirementsPage() {
  const data = Route.useLoaderData()
  const rawSearch = Route.useSearch()
  const search = useMemo(() => resolveJobSearch(rawSearch), [rawSearch])
  const navigate = useNavigate()
  const router = useRouter()
  const rows = data.ok ? data.items : []
  const hasFilters = hasActiveJobFilters(search)

  const sorting: SortingState = useMemo(() => {
    if (search.sort === "publishedAt.desc") return []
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
    void navigate({
      to: "/jobs/manage",
      search: jobSearchParams({ ...search, page: next.pageIndex + 1, pageSize: next.pageSize }),
    })
  }

  function handleSortingChange(
    updater: SortingState | ((old: SortingState) => SortingState),
  ) {
    const next = typeof updater === "function" ? updater(sorting) : updater
    const first = next[0]
    const sort = first ? first.id + "." + (first.desc ? "desc" : "asc") : "publishedAt.desc"
    void navigate({ to: "/jobs/manage", search: jobSearchParams({ ...search, sort, page: 1 }) })
  }

  function sortHeader(label: string) {
    return ({ column }: { column: Column<RequirementRow> }) => (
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
  const [visibility, setVisibility] = useState<VisibilityState>({})
  const [selected, setSelected] = useState<RequirementRow | null>(null)

  const columns = useMemo<Array<ColumnDef<RequirementRow>>>(
    () => [
      {
        accessorKey: "title",
        header: sortHeader("Title"),
        cell: ({ row }) => (
          <span className="flex flex-col">
            <span className="font-medium">{row.original.title}</span>
            {row.original.postedByCompany?.name || row.original.skills.length > 0 ? (
              <span className="text-sm text-muted-foreground">
                {[row.original.postedByCompany?.name, row.original.skills.slice(0, 3).join(", ")].filter(Boolean).join(" \u00b7 ")}
              </span>
            ) : null}
          </span>
        ),
      },
      {
        accessorKey: "location",
        header: "Location",
        cell: ({ row }) => row.original.location ?? <span className="text-muted-foreground">—</span>,
      },
      {
        accessorKey: "employmentType",
        header: "Contract",
        cell: ({ row }) => (
          <Badge variant="secondary">{employmentLabel(row.original.employmentType)}</Badge>
        ),
      },
      {
        accessorKey: "workMode",
        header: "Work mode",
        cell: ({ row }) => modeLabel(row.original.workMode) ?? <span className="text-muted-foreground">—</span>,
      },
      {
        accessorKey: "workAuthorization",
        header: "Visa",
        cell: ({ row }) => row.original.workAuthorization ?? "\u2014",
      },
      {
        accessorKey: "rateUsd",
        header: sortHeader("Rate"),
        cell: ({ row }) => formatRate(row.original) ?? <span className="text-muted-foreground">—</span>,
      },
      {
        accessorKey: "experienceMin",
        header: "Experience",
        cell: ({ row }) => formatExperience(row.original) ?? <span className="text-muted-foreground">—</span>,
      },
      {
        accessorKey: "publishedAt",
        header: sortHeader("Published"),
        cell: ({ row }) => formatDate(row.original.publishedAt) ?? <span className="text-muted-foreground">—</span>,
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(row.original)}>
            <Eye data-icon="inline-start" />
            View
          </Button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, pagination, columnVisibility: visibility },
    onSortingChange: handleSortingChange,
    onPaginationChange: handlePaginationChange,
    onColumnVisibilityChange: setVisibility,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    pageCount: data.pageCount,
  })

  function go(next: JobListSearch) {
    void navigate({ to: "/jobs/manage", search: jobSearchParams({ ...next, page: 1 }) })
  }

  function reset() {
    go(DEFAULT_JOB_SEARCH)
  }

  function exportCsv() {
    const header = ["Title", "Location", "Contract", "Work mode", "Visa", "Rate", "Experience", "Published"]
    const esc = (v: string) => `"${v.replaceAll('"', '""')}"`
    const lines = [
      header.join(","),
      ...rows.map((r) =>
        [
          r.title,
          r.location ?? "",
          employmentLabel(r.employmentType),
          modeLabel(r.workMode) ?? "",
          r.workAuthorization ?? "",
          formatRate(r) ?? "",
          formatExperience(r) ?? "",
          formatDate(r.publishedAt) ?? "",
        ]
          .map(esc)
          .join(","),
      ),
    ]
    const blob = new Blob([lines.join("\n")], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "jobs.csv"
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    toast.success(`Exported ${rows.length} jobs`)
  }

  return (
    <PageShell
      title="Jobs"
      description="Open jobs from the public listing. Filter by search, job type, work type and location. Open a row for details."
      actions={
        <Button type="button" onClick={exportCsv} disabled={!data.ok || rows.length === 0}>
          <Download data-icon="inline-start" />
          Export CSV
        </Button>
      }
    >
      {!data.ok ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Could not load jobs</AlertTitle>
          <AlertDescription>
            <span className="block">{data.message}</span>
            <Button type="button" variant="outline" className="mt-3" onClick={() => void router.invalidate()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <PageSurface label="Jobs table">
        <JobFilters
          idPrefix="req"
          search={search}
          locations={data.cities}
          companies={data.companies}
          onChange={go}
          onReset={reset}
          showReset={hasFilters}
        />

        <div className="flex items-center justify-end gap-3 border-b px-4 py-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline">
                Columns
                <ChevronDown data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Toggle columns</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {table.getAllColumns().filter((c) => c.getCanHide()).map((column) => (
                <DropdownMenuCheckboxItem key={column.id} checked={column.getIsVisible()} onCheckedChange={(v) => column.toggleVisibility(!!v)}>
                  {column.id === "employmentType" ? "Contract" : column.id === "workMode" ? "Work mode" : column.id === "rateUsd" ? "Rate" : column.id === "experienceMin" ? "Experience" : column.id === "publishedAt" ? "Published" : column.id === "workAuthorization" ? "Visa" : column.id}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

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
                  {table.getHeaderGroups().map((hg) => (
                    <TableRow key={hg.id}>
                      {hg.headers.map((h) => (
                        <TableHead key={h.id}>{h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}</TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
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
                onPageChange={(nextPage) =>
                  void navigate({ to: "/jobs/manage", search: jobSearchParams({ ...search, page: nextPage }) })
                }
                onPageSizeChange={(pageSize) =>
                  void navigate({ to: "/jobs/manage", search: jobSearchParams({ ...search, pageSize, page: 1 }) })
                }
              />
            </div>
          </>
        )}
      </PageSurface>

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => { if (!open) setSelected(null) }}
        title={selected?.title ?? "Job"}
        description={selected ? metaLine(selected) : undefined}
        footer={
          <>
            {selected ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const slug = selected.slug ?? selected.id
                  void navigator.clipboard.writeText(window.location.origin + "/jobs/" + slug)
                    .then(() => toast.success("Job link copied"))
                    .catch(() => toast.error("Could not copy the link"))
                }}
              >
                <Copy data-icon="inline-start" />
                Copy link
              </Button>
            ) : null}
            {selected ? (
              <Button asChild variant="outline">
                <Link to="/jobs/$slug" params={{ slug: selected.slug ?? selected.id }}>Open full details</Link>
              </Button>
            ) : null}
            <DialogCloseButton>Close</DialogCloseButton>
          </>
        }
      >
        {selected ? (
          <div className="flex flex-col gap-4">
            {selected.skills.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {selected.skills.map((skill) => (
                  <Badge key={skill} variant="secondary">{skill}</Badge>
                ))}
              </div>
            ) : null}
            {selected.description ? (
              <p className="text-sm text-pretty whitespace-pre-line">{selected.description}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No description was published for this requirement.</p>
            )}
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {[
                ["Location", selected.location ?? "—"],
                ["Contract", employmentLabel(selected.employmentType)],
                ["Work mode", modeLabel(selected.workMode) ?? "—"],
                ["Rate", formatRate(selected) ?? "Not published"],
                ["Experience", formatExperience(selected) ?? "Not specified"],
                ["Visa / work authorization", selected.workAuthorization ?? "Not specified"],
                ["Published", formatDate(selected.publishedAt) ?? "—"],
                ["Expires", formatDate(selected.expiresAt) ?? "—"],
              ].map(([dt, dd]) => (
                <div key={dt} className="flex flex-col gap-1">
                  <dt className="text-muted-foreground">{dt}</dt>
                  <dd className="font-medium">{dd}</dd>
                </div>
              ))}
            </dl>
            <RequirementContactBlock
              contact={getRequirementContact(selected.postedBy, selected.postedByCompany)}
            />
          </div>
        ) : null}
      </Dialog>
    </PageShell>
  )
}

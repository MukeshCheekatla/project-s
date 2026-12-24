import { useEffect, useMemo, useState, type FormEvent } from "react"
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type PaginationState, type RowSelectionState } from "@tanstack/react-table"
import { ExternalLink, Plus, Trash2, TriangleAlert, Upload } from "lucide-react"
import { toast } from "@/components/wrappers/toast"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { EditableCell } from "@/components/ui/editable-cell"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Spinner } from "@/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Checkbox } from "@/components/wrappers/checkbox"
import { ConfirmAlertDialog } from "@/components/wrappers/alert-dialog"
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { SelectField } from "@/components/wrappers/select"
import { Textarea } from "@/components/wrappers/textarea"
import { PageShell,
  TablePagination,
  FilterBar,
  FilterKeyword,
  FilterResetButton,
} from "@/features/shell"
import {
  createSubmission,
  deleteSubmissions,
  listDuplicateWarnings,
  listSubmissionMonths,
  listSubmissionsPage,
  updateSubmissionStatus,
} from "@/features/submissions/functions"
import { todayInputDate } from "@/features/submissions"
import { listCandidates } from "@/features/candidates/functions"
import { joinName, splitFullName } from "@/features/candidates"
import { listTeamMembers } from "@/features/teams/functions"
import type { SubmissionStatus } from "@/features/submissions"

import {
  SUBMISSION_CHAINS,
  SUBMISSION_STATUSES,
  buildSubmissionInput,
  monthOptionLabel,
  partialCandidateMatches,
  resolveSubmissionMonth,
  type NewSubmissionValues,
} from "./-submissions-helpers"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/wrappers/tooltip"
const STATUSES = ["all", "submitted", "reviewing", "interview", "placed", "rejected", "withdrawn"] as const
const CHAINS = ["all", "direct_client", "client_imp_v", "client_pv_v", "other"] as const

const STATUS_LABELS: Record<string, string> = {
  submitted: "Submitted",
  reviewing: "Reviewing",
  interview: "Interview",
  placed: "Placed",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
}

const CHAIN_LABELS: Record<string, string> = {
  direct_client: "Direct client",
  client_imp_v: "Client → IMP → Vendor",
  client_pv_v: "Client → Prime → Vendor",
  other: "Other chain",
}

type SubmissionsSearch = {
  q: string
  status: (typeof STATUSES)[number]
  chain: (typeof CHAINS)[number]
  month: string
  /** Set by dashboard drill-downs; 'all' when unset. No visible control yet. */
  recruiterId: string
  /** Set by a consultant drill-down; preselects the new-submission form. */
  candidateId?: string
  page: number
  pageSize: number
}

function validateSearch(search: Record<string, unknown>): SubmissionsSearch {
  const text = (value: unknown) => (typeof value === "string" ? value : "")
  const status = text(search.status)
  const chain = text(search.chain)
  const month = text(search.month)
  const candidateId = text(search.candidateId).slice(0, 120)
  const rawPage = typeof search.page === "number" ? search.page : Number(search.page)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1
  const rawPageSize = typeof search.pageSize === "number" ? search.pageSize : Number(search.pageSize)
  const pageSize =
    rawPageSize === 10 || rawPageSize === 20 || rawPageSize === 50 || rawPageSize === 100 ? rawPageSize : 20
  return {
    q: text(search.q).slice(0, 120),
    status: (STATUSES as readonly string[]).includes(status)
      ? (status as SubmissionsSearch["status"])
      : "all",
    chain: (CHAINS as readonly string[]).includes(chain)
      ? (chain as SubmissionsSearch["chain"])
      : "all",
    // Default to all months: imported sheets span months, and defaulting to
    // the current month makes that history look empty. An explicit month
    // (e.g. a dashboard drill-down) is preserved by resolveSubmissionMonth.
    month: resolveSubmissionMonth(month),
    recruiterId: text(search.recruiterId).slice(0, 120) || "all",
    candidateId: candidateId || undefined,
    page,
    pageSize,
  }
}

export const Route = createFileRoute("/_app/submissions")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    // Page rows are core and still throw to RouteError; months, warnings and
    // the dropdown lists are auxiliary and fall back to [].
    const [pageResult, months, warnings, candidates, teamMembers] = await Promise.all([
      listSubmissionsPage({ data: deps }),
      listSubmissionMonths({ data: {} }).catch(() => []),
      listDuplicateWarnings({ data: {} }).catch(() => []),
      listCandidates({ data: { q: "", availability: "all" } }).catch(() => []),
      listTeamMembers({ data: {} }).catch(() => []),
    ])
    return {
      rows: pageResult.items,
      total: pageResult.total,
      openTotal: pageResult.openTotal,
      placedTotal: pageResult.placedTotal,
      page: pageResult.page,
      pageSize: pageResult.pageSize,
      pageCount: pageResult.pageCount,
      months,
      warnings,
      candidates,
      teamMembers,
    }
  },
  component: SubmissionsPage,
})

function formatDate(value: Date | string | null): string {
  if (!value) return "—"
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date)
}

function formatRate(value: number | null): string {
  return value == null ? "—" : "$" + value + "/hr"
}

function statusVariant(status: string): "default" | "secondary" | "outline" | "destructive" {
  if (status === "rejected") return "destructive"
  if (status === "placed" || status === "reviewing" || status === "interview") return "default"
  if (status === "submitted") return "secondary"
  return "outline"
}

function emptySubmissionForm(candidateId = ""): NewSubmissionValues {
  return {
    candidateId,
    outsideName: "",
    recipient: "",
    submittedAt: todayInputDate(),
    rateUsd: "",
    chain: "",
    technology: "",
    vendorCompany: "",
    implementationPartner: "",
    clientName: "",
    location: "",
    feedback: "",
    recruiterId: "",
    status: "",
  }
}

function SubmissionsPage() {
  const { rows, months, warnings, total, openTotal, placedTotal, pageCount, candidates, teamMembers } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const router = useRouter()

  const [q, setQ] = useState(search.q)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [removeOpen, setRemoveOpen] = useState(false)
  const [removing, setRemoving] = useState(false)

  const [newOpen, setNewOpen] = useState(false)
  const [form, setForm] = useState<NewSubmissionValues>(() => emptySubmissionForm())
  const [newError, setNewError] = useState<string | null>(null)
  const [newBusy, setNewBusy] = useState(false)

  const candidateOptions = candidates.map((candidate) => ({ value: candidate.id, label: candidate.fullName }))
  const recruiterOptions = teamMembers.map((member) => ({ value: member.userId, label: member.name }))
  const outsideMatches = partialCandidateMatches(form.outsideName, candidates)

  function setField<K extends keyof NewSubmissionValues>(key: K, value: NewSubmissionValues[K]) {
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  function openNew() {
    const preselected = search.candidateId && candidates.some((candidate) => candidate.id === search.candidateId)
      ? search.candidateId
      : ""
    setForm(emptySubmissionForm(preselected))
    setNewError(null)
    setNewOpen(true)
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNewError(null)
    const built = buildSubmissionInput(form)
    if (!built.ok) {
      setNewError(built.error)
      return
    }
    setNewBusy(true)
    try {
      await createSubmission({ data: built.data })
      toast.success("Submission recorded")
      setNewOpen(false)
      await router.invalidate()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not record the submission"
      setNewError(message)
      toast.error(message)
    } finally {
      setNewBusy(false)
    }
  }

  function goMonth(month: string) {
    go({ ...search, month })
  }

  const kpis = {
    total,
    open: openTotal,
    placed: placedTotal,
    warnings: warnings.length,
  }

  function go(next: SubmissionsSearch) {
    // Clear selection only when the visible rows actually change (filter or
    // month change), never from the keyword debounce re-applying the same q.
    if (
      next.q !== search.q ||
      next.status !== search.status ||
      next.chain !== search.chain ||
      next.month !== search.month ||
      next.recruiterId !== search.recruiterId
    ) {
      setRowSelection({})
    }
    void navigate({ to: "/submissions", search: { ...next, page: 1 } })
  }

  function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    go({ ...search, q })
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== search.q) go({ ...search, q })
    }, 500)
    return () => clearTimeout(t)
  }, [q, search])

  async function setStatus(id: string, to: SubmissionStatus) {
    setBusyId(id)
    try {
      await updateSubmissionStatus({ data: { id, to } })
      toast.success("Submission marked " + STATUS_LABELS[to].toLowerCase())
      await router.invalidate()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the submission")
    } finally {
      setBusyId(null)
    }
  }

  const columns = useMemo<Array<ColumnDef<(typeof rows)[number]>>>(
    () => [
      {
        id: "select",
        header: ({ table }) => {
          const pageIds = table.getRowModel().rows.map((r) => r.original.id)
          const allChecked = pageIds.length > 0 && pageIds.every((id) => rowSelection[id])
          return (
            <Checkbox
              label="Select all submissions on this page"
              checked={allChecked}
              onCheckedChange={(value) =>
                setRowSelection((prev) => {
                  const next = { ...prev }
                  for (const id of pageIds) {
                    if (value) next[id] = true
                    else delete next[id]
                  }
                  return next
                })
              }
            />
          )
        },
        cell: ({ row }) => {
          const id = row.original.id
          return (
            <Checkbox
              label={"Select submission for " + row.original.candidateName}
              checked={Boolean(rowSelection[id])}
              onCheckedChange={(value) =>
                setRowSelection((prev) => {
                  const next = { ...prev }
                  if (value) next[id] = true
                  else delete next[id]
                  return next
                })
              }
            />
          )
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "consultant",
        header: "Consultant",
        cell: ({ row }) => (
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{row.original.candidateName}</span>
            <span className="truncate text-xs text-muted-foreground">
              {row.original.technology ?? row.original.location ?? "Outside bench"}
            </span>
          </div>
        ),
      },
      {
        id: "target",
        header: "Target",
        cell: ({ row }) => (
          <div className="flex min-w-0 flex-col">
            <span className="max-w-44 truncate">{row.original.requirementTitle ?? "Free submission"}</span>
            <span className="max-w-44 truncate text-xs text-muted-foreground">{row.original.recipient}</span>
          </div>
        ),
      },
      {
        accessorKey: "rateUsd",
        header: "Rate",
        cell: ({ row }) => formatRate(row.original.rateUsd),
      },
      {
        accessorKey: "chain",
        header: "Chain",
        cell: ({ row }) => (
          <Badge variant="secondary">
            {CHAIN_LABELS[row.original.chain] ?? row.original.chain}
          </Badge>
        ),
      },
      {
        id: "recruiter",
        header: "Recruiter",
        cell: ({ row }) => row.original.recruiterUserName ?? row.original.recruiterName ?? "—",
      },
      {
        accessorKey: "submittedAt",
        header: "Submitted",
        cell: ({ row }) => formatDate(row.original.submittedAt),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <EditableCell
            label={"Status for " + row.original.candidateName}
            value={row.original.status}
            options={(Object.keys(STATUS_LABELS) as SubmissionStatus[]).map(
              (status) => ({ value: status, label: STATUS_LABELS[status] }),
            )}
            renderDisplay={(value) => (
              <Badge variant={statusVariant(value)}>
                {STATUS_LABELS[value] ?? value}
              </Badge>
            )}
            onSave={(next) => void setStatus(row.original.id, next as SubmissionStatus)}
          />
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={"Open " + row.original.candidateName + " in My Candidates"}
                disabled={busyId === row.original.id}
                onClick={() =>
                  void navigate({
                    to: "/my-candidates",
                    search: { q: row.original.candidateName, availability: "all", page: 1, pageSize: 20, sort: "position.asc" },
                  })
                }
              >
                {busyId === row.original.id ? <Spinner /> : <ExternalLink />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Open in My Candidates</TooltipContent>
          </Tooltip>
        ),
      },
    ],
    [busyId, navigate, rowSelection],
  )

  const pagination: PaginationState = {
    pageIndex: search.page - 1,
    pageSize: search.pageSize,
  }

  function handlePaginationChange(
    updater: PaginationState | ((old: PaginationState) => PaginationState),
  ) {
    const next = typeof updater === "function" ? updater(pagination) : updater
    setRowSelection({})
    void navigate({ to: "/submissions", search: { ...search, page: next.pageIndex + 1, pageSize: next.pageSize } })
  }

  const table = useReactTable({
    data: rows,
    columns,
    state: { pagination },
    onPaginationChange: handlePaginationChange,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
    manualPagination: true,
    pageCount,
  })

  const selectedIds = Object.keys(rowSelection).filter((id) => rowSelection[id])

  async function handleRemoveSelected() {
    if (selectedIds.length === 0) return
    setRemoving(true)
    try {
      const res = await deleteSubmissions({ data: { ids: selectedIds } })
      toast.success(`Removed ${res.deleted} submission${res.deleted === 1 ? "" : "s"}`)
      setRowSelection({})
      setRemoveOpen(false)
      await router.invalidate()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the selected submissions")
    } finally {
      setRemoving(false)
    }
  }

  const isFiltered =
    q !== "" ||
    search.status !== "all" ||
    search.chain !== "all" ||
    search.month !== "all" ||
    search.recruiterId !== "all"

  return (
    <PageShell
      title="Submissions"
      description="Every consultant submission your team sent, with the vendor chain, rate, recruiter and live status."
      actions={<Button type="button" onClick={openNew}><Plus data-icon="inline-start" /> New submission</Button>}
    >
      <p className="text-sm text-muted-foreground">
        {kpis.total} showing · {kpis.open} open · {kpis.placed} placed · {kpis.warnings} duplicate warnings
      </p>

      {warnings.length > 0 ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>{warnings.length} duplicate warning{warnings.length === 1 ? "" : "s"}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {warnings.slice(0, 3).map((warning) => (
                <li key={warning.submissionIds.join("-")}>
                  {warning.candidateName} · {warning.recipient} · {warning.reason}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <FilterBar onSubmit={handleApply}>
        
          <FilterKeyword id="sub-q" label="Keyword" value={q} onChange={setQ} placeholder="consultant, client, recruiter, vendor" />
          <SelectField
            label="Status" labelClassName="sr-only"
            name="status"
            className="w-40"
            value={search.status}
            options={STATUSES.map((status) => ({
              value: status,
              label: status === "all" ? "All statuses" : STATUS_LABELS[status],
            }))}
            onValueChange={(value) => go({ ...search, status: value as SubmissionsSearch["status"] })}
          />
          <SelectField
            label="Chain" labelClassName="sr-only"
            name="chain"
            className="w-48"
            value={search.chain}
            options={CHAINS.map((chain) => ({
              value: chain,
              label: chain === "all" ? "All chains" : CHAIN_LABELS[chain],
            }))}
            onValueChange={(value) => go({ ...search, chain: value as SubmissionsSearch["chain"] })}
          />
          <SelectField
            label="Month" labelClassName="sr-only"
            name="month"
            className="w-48"
            value={search.month}
            options={[
              { value: "all", label: monthOptionLabel("all") },
              ...months.map((month) => ({ value: month.month, label: monthOptionLabel(month.month, month.count) })),
            ]}
            onValueChange={(value) => goMonth(value ?? "all")}
          />
          {isFiltered ? (
            <FilterResetButton onClick={() => { setQ(""); go({ ...search, q: "", status: "all", chain: "all", month: "all", recruiterId: "all" }) }} />
          ) : null}
      </FilterBar>

      {selectedIds.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
          <p className="text-sm font-medium">{selectedIds.length} selected</p>
          <Button type="button" variant="destructive" size="sm" disabled={removing} onClick={() => setRemoveOpen(true)}>
            <Trash2 data-icon="inline-start" /> {removing ? "Removing…" : "Remove selected"}
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={removing} onClick={() => setRowSelection({})}>Clear selection</Button>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{isFiltered ? "No submissions match these filters" : "No submissions yet"}</EmptyTitle>
            <EmptyDescription>
              {isFiltered
                ? "Clear the filters to see every submission."
                : "Record a submission, or import a workbook in My Candidates — submission tabs are classified for you to check before anything imports."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {isFiltered ? (
              <Button type="button" variant="outline" onClick={() => { setQ(""); go({ ...search, q: "", status: "all", chain: "all", month: "all", recruiterId: "all" }) }}>
                Clear filters
              </Button>
            ) : (
              <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" onClick={openNew}>
                  <Plus data-icon="inline-start" /> New submission
                </Button>
                <Button asChild variant="outline">
                  <Link to="/my-candidates" search={{ q: "", availability: "all", page: 1, pageSize: 20, sort: "position.asc" }}>
                    <Upload data-icon="inline-start" /> Import from sheet
                  </Link>
                </Button>
              </div>
            )}
          </EmptyContent>
        </Empty>
      ) : (
        <div>
          <div className="flex flex-col gap-3 p-4 sm:hidden">
            {rows.map((row) => (
              <div
                key={row.id}
                data-state={rowSelection[row.id] ? "selected" : undefined}
                className={
                  "flex flex-col gap-2 rounded-lg border p-3 shadow-sm " +
                  (rowSelection[row.id] ? "bg-muted" : "bg-card")
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <Checkbox
                      label={"Select submission for " + row.candidateName}
                      checked={Boolean(rowSelection[row.id])}
                      onCheckedChange={(value) =>
                        setRowSelection((prev) => {
                          const next = { ...prev }
                          if (value) next[row.id] = true
                          else delete next[row.id]
                          return next
                        })
                      }
                    />
                    <div className="flex min-w-0 flex-col">
                      <span className="font-medium">{row.candidateName}</span>
                      <span className="text-sm text-muted-foreground">
                        {row.requirementTitle ?? "Free submission"} · {row.recipient}
                      </span>
                    </div>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={"Open " + row.candidateName + " in My Candidates"}
                        disabled={busyId === row.id}
                        onClick={() =>
                          void navigate({
                            to: "/my-candidates",
                            search: { q: row.candidateName, availability: "all", page: 1, pageSize: 20, sort: "position.asc" },
                          })
                        }
                      >
                        {busyId === row.id ? <Spinner /> : <ExternalLink />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Open in My Candidates</TooltipContent>
                  </Tooltip>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  <span>{formatRate(row.rateUsd)}</span>
                  <span>{formatDate(row.submittedAt)}</span>
                </div>
                <EditableCell
                  label={"Status for " + row.candidateName}
                  value={row.status}
                  options={(Object.keys(STATUS_LABELS) as SubmissionStatus[]).map(
                    (status) => ({ value: status, label: STATUS_LABELS[status] }),
                  )}
                  renderDisplay={(value) => (
                    <Badge variant={statusVariant(value)}>
                      {STATUS_LABELS[value] ?? value}
                    </Badge>
                  )}
                  onSave={(next) => void setStatus(row.id, next as SubmissionStatus)}
                />
              </div>
            ))}
          </div>
          <div className="hidden sm:block">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead key={header.id}>
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} data-state={rowSelection[row.original.id] ? "selected" : undefined}>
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
              total={total}
              pageSize={search.pageSize}
              onPageChange={(nextPage) => void navigate({ to: "/submissions", search: { ...search, page: nextPage } })}
              onPageSizeChange={(pageSize) => void navigate({ to: "/submissions", search: { ...search, pageSize, page: 1 } })}
            />
          </div>
        </div>
      )}
      </div>
      <ConfirmAlertDialog
        open={removeOpen}
        onOpenChange={(open) => { if (!open) setRemoveOpen(false) }}
        title={`Remove ${selectedIds.length} submission${selectedIds.length === 1 ? "" : "s"}?`}
        description="These records will be removed from your team's Submissions sheet. This cannot be undone from the page."
        confirmLabel="Remove"
        confirmVariant="destructive"
        onConfirm={() => void handleRemoveSelected()}
      />

      <Dialog
        open={newOpen}
        onOpenChange={setNewOpen}
        title="New submission"
        description="Record a submission for your team. Outside consultants are valid too."
      >
        <form onSubmit={handleCreate} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Consultant</p>
            <p className="text-xs text-muted-foreground">
              Pick someone from your bench, or type an outside consultant name. Choose one, not both.
            </p>
            <SelectField
              label="Bench consultant"
              labelClassName="sr-only"
              name="new-candidate"
              placeholder="Select a bench consultant"
              value={form.candidateId || null}
              options={candidateOptions}
              onValueChange={(value) =>
                setForm((previous) => ({ ...previous, candidateId: value ?? "", outsideName: "" }))
              }
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="new-outside-first">Outside consultant first name</Label>
                <Input
                  id="new-outside-first"
                  value={splitFullName(form.outsideName).firstName}
                  placeholder="First name"
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      outsideName: joinName({ firstName: event.target.value, lastName: splitFullName(previous.outsideName).lastName }),
                      candidateId: "",
                    }))
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="new-outside-last">Outside consultant last name</Label>
                <Input
                  id="new-outside-last"
                  value={splitFullName(form.outsideName).lastName}
                  placeholder="Last name"
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      outsideName: joinName({ firstName: splitFullName(previous.outsideName).firstName, lastName: event.target.value }),
                      candidateId: "",
                    }))
                  }
                />
              </div>
            </div>
            {outsideMatches.length > 0 ? (
              <Alert>
                <TriangleAlert />
                <AlertTitle>Possible bench match</AlertTitle>
                <AlertDescription>
                  <span className="block">
                    {"This looks similar to " + outsideMatches.join(", ") + ". You can still save it as an outside submission."}
                  </span>
                  <Link
                    to="/my-candidates"
                    search={{ q: form.outsideName, availability: "all", page: 1, pageSize: 20, sort: "position.asc" }}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    Check My Candidates
                  </Link>
                </AlertDescription>
              </Alert>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="new-recipient">Recipient (client or vendor)</Label>
            <Input
              id="new-recipient"
              value={form.recipient}
              required
              placeholder="Who this was submitted to"
              onChange={(event) => setField("recipient", event.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-submitted">Submitted on</Label>
              <Input
                id="new-submitted"
                type="date"
                value={form.submittedAt}
                onChange={(event) => setField("submittedAt", event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-rate">Rate ($/hr)</Label>
              <Input
                id="new-rate"
                type="number"
                min="0"
                step="1"
                value={form.rateUsd}
                placeholder="Optional"
                onChange={(event) => setField("rateUsd", event.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="Chain"
              name="new-chain"
              value={form.chain || null}
              placeholder="No chain"
              options={[
                { value: "", label: "No chain" },
                ...SUBMISSION_CHAINS.map((chain) => ({ value: chain, label: CHAIN_LABELS[chain] })),
              ]}
              onValueChange={(value) => setField("chain", value ?? "")}
            />
            <SelectField
              label="Status"
              name="new-status"
              value={form.status || null}
              placeholder="Default (submitted)"
              options={[
                { value: "", label: "Default (submitted)" },
                ...SUBMISSION_STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] })),
              ]}
              onValueChange={(value) => setField("status", value ?? "")}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-technology">Technology</Label>
              <Input id="new-technology" value={form.technology} onChange={(event) => setField("technology", event.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-client">Client name</Label>
              <Input id="new-client" value={form.clientName} onChange={(event) => setField("clientName", event.target.value)} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-vendor">Vendor company</Label>
              <Input id="new-vendor" value={form.vendorCompany} onChange={(event) => setField("vendorCompany", event.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-imp">Implementation partner</Label>
              <Input id="new-imp" value={form.implementationPartner} onChange={(event) => setField("implementationPartner", event.target.value)} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-location">Location</Label>
              <Input id="new-location" value={form.location} onChange={(event) => setField("location", event.target.value)} />
            </div>
            <SelectField
              label="Recruiter"
              name="new-recruiter"
              value={form.recruiterId || null}
              placeholder="No recruiter"
              options={recruiterOptions}
              onValueChange={(value) => setField("recruiterId", value ?? "")}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="new-feedback">Feedback</Label>
            <Textarea
              id="new-feedback"
              rows={3}
              value={form.feedback}
              placeholder="Optional notes about this submission"
              onChange={(event) => setField("feedback", event.target.value)}
            />
          </div>

          {newError ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not record this submission</AlertTitle>
              <AlertDescription>{newError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={newBusy}>{newBusy ? "Saving…" : "Save submission"}</Button>
          </div>
        </form>
      </Dialog>
    </PageShell>
  )
}

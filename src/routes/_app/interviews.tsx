import {
  useEffect, useState, type FormEvent } from "react"
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router"
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type PaginationState,
} from "@tanstack/react-table"
import { Upload } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
import { Textarea } from "@/components/wrappers/textarea"
import { toast } from "@/components/wrappers/toast"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { SelectField } from "@/components/wrappers/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { createInterview, listInterviewsPage } from "@/features/interviews/functions"
import { listCandidates } from "@/features/candidates/functions"
import { listSubmissions } from "@/features/submissions/functions"
import { inclusiveMonthEnd, monthRange } from "@/features/reporting"
import { buildInterviewMonthOptions } from "./-interviews-helpers"
import { PageShell, PageSurface, TablePagination,
  FilterBar,
  FilterKeyword,
  FilterResetButton,
} from "@/features/shell"

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  scheduled: "default",
  completed: "secondary",
  cleared: "secondary",
  rejected: "destructive",
  cancelled: "outline",
  no_show: "destructive",
  pending_feedback: "outline",
}

// URL carries only non-default values; defaults resolve in withDefaults.
type InterviewsSearch = {
  q?: string
  status?: string
  round?: string
  salesPersonId?: string
  month?: string
  page?: number
  pageSize?: number
}

type ResolvedInterviewsSearch = Required<InterviewsSearch>

function withDefaults(search: InterviewsSearch): ResolvedInterviewsSearch {
  return {
    q: search.q ?? "",
    status: search.status ?? "all",
    round: search.round ?? "all",
    salesPersonId: search.salesPersonId ?? "all",
    month: search.month ?? "all",
    page: search.page ?? 1,
    pageSize: search.pageSize ?? 20,
  }
}

function validateSearch(search: Record<string, unknown>): InterviewsSearch {
  const text = (value: unknown) => (typeof value === "string" ? value : "")
  const status = text(search.status)
  const rawPage = typeof search.page === "number" ? search.page : Number(search.page)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1
  const rawPageSize = typeof search.pageSize === "number" ? search.pageSize : Number(search.pageSize)
  const pageSize =
    rawPageSize === 10 || rawPageSize === 20 || rawPageSize === 50 || rawPageSize === 100 ? rawPageSize : 20
  const resolved: ResolvedInterviewsSearch = {
    q: text(search.q).slice(0, 200),
    status: status === "all" || status in STATUS_VARIANT ? status : "all",
    round: text(search.round).slice(0, 120) || "all",
    salesPersonId: text(search.salesPersonId).slice(0, 120) || "all",
    month: /^\d{4}-\d{2}$/.test(text(search.month)) ? text(search.month) : "all",
    page,
    pageSize,
  }
  const sparse: InterviewsSearch = {}
  if (resolved.q) sparse.q = resolved.q
  if (resolved.status !== "all") sparse.status = resolved.status
  if (resolved.round !== "all") sparse.round = resolved.round
  if (resolved.salesPersonId !== "all") sparse.salesPersonId = resolved.salesPersonId
  if (resolved.month !== "all") sparse.month = resolved.month
  if (resolved.page !== 1) sparse.page = resolved.page
  if (resolved.pageSize !== 20) sparse.pageSize = resolved.pageSize
  return sparse
}

export const Route = createFileRoute("/_app/interviews")({
  validateSearch,
  loaderDeps: ({ search }) => withDefaults(search),
  loader: async ({ deps }) => {
    const range = deps.month === "all" ? null : monthRange(deps.month)
    // Page rows are core and still throw to RouteError; the add-dialog lists
    // are auxiliary and fall back to [].
    const [page, candidates, submissions] = await Promise.all([
      listInterviewsPage({
        data: {
          ...deps,
          from: range?.from,
          to: range ? inclusiveMonthEnd(range) : undefined,
        },
      }),
      listCandidates({ data: { q: "", availability: "all" } }).catch(() => []),
      listSubmissions({ data: { status: "all", chain: "all", month: "all" } }).catch(() => []),
    ])
    return { ...page, candidates, submissions }
  },
  component: InterviewsPage,
})

function InterviewsPage() {
  const data = Route.useLoaderData()
  const routeSearch = Route.useSearch()
  const search = withDefaults(routeSearch)
  const router = useRouter()
  const navigate = useNavigate()
  const [q, setQ] = useState(search.q)

  function go(next: InterviewsSearch) {
    void navigate({ to: "/interviews", search: { ...next, page: 1 } })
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
    // go changes identity every render; the timeout only reacts to q/search changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, search, navigate])

  const isFiltered =
    q !== "" ||
    search.status !== "all" ||
    search.round !== "all" ||
    search.salesPersonId !== "all" ||
    search.month !== "all" ||
    search.page > 1

  const pagination: PaginationState = {
    pageIndex: search.page - 1,
    pageSize: search.pageSize,
  }

  function handlePaginationChange(
    updater: PaginationState | ((old: PaginationState) => PaginationState),
  ) {
    const next = typeof updater === "function" ? updater(pagination) : updater
    void navigate({ to: "/interviews", search: { ...search, page: next.pageIndex + 1, pageSize: next.pageSize } })
  }

  const columns: Array<ColumnDef<(typeof data.items)[number]>> = [
    {
      accessorKey: "scheduledAt",
      header: "Scheduled",
      cell: ({ row }) => dateTime.format(new Date(row.original.scheduledAt)),
    },
    {
      accessorKey: "consultantName",
      header: "Consultant",
      cell: ({ row }) => (
        <>
          {row.original.consultantName || row.original.candidateName}
          {row.original.consultantTitle ? (
            <span className="block text-xs font-normal text-muted-foreground">
              {row.original.consultantTitle}
            </span>
          ) : null}
        </>
      ),
    },
    {
      accessorKey: "clientName",
      header: "Client",
      cell: ({ row }) => row.original.clientName || row.original.companyName || "—",
    },
    {
      accessorKey: "round",
      header: "Round",
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={STATUS_VARIANT[row.original.status] ?? "outline"}>
          {row.original.status.replaceAll("_", " ")}
        </Badge>
      ),
    },
    {
      accessorKey: "rateUsd",
      header: () => <span className="block text-right">Rate</span>,
      cell: ({ row }) =>
        row.original.rateUsd != null ? (
          <span className="block text-right">{"$" + row.original.rateUsd + "/hr"}</span>
        ) : (
          <span className="block text-right">—</span>
        ),
    },
  ]

  const table = useReactTable({
    data: data.items,
    columns,
    state: { pagination },
    onPaginationChange: handlePaginationChange,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: data.pageCount,
  })

  const [addOpen, setAddOpen] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [candidateId, setCandidateId] = useState("")
  const [candidateName, setCandidateName] = useState("")
  const [scheduledAt, setScheduledAt] = useState("")
  const [round, setRound] = useState("l1")
  const [status, setStatus] = useState("scheduled")
  const [clientName, setClientName] = useState("")
  const [rate, setRate] = useState("")
  const [feedback, setFeedback] = useState("")
  const [submissionId, setSubmissionId] = useState("")
  const candidateSubmissions = candidateId ? data.submissions.filter((s) => s.candidateId === candidateId) : []

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAddError(null)
    if (!scheduledAt) { setAddError("Pick a date and time."); return }
    setAdding(true)
    try {
      await createInterview({
        data: {
          candidateId: candidateId || null,
          candidateName: candidateName || undefined,
          submissionId: submissionId || null,
          scheduledAt: new Date(scheduledAt),
          round: round as "screening" | "l1" | "l2" | "l3" | "f2f" | "hr" | "other",
          status: status as "scheduled" | "completed" | "cleared" | "rejected" | "cancelled" | "no_show" | "pending_feedback",
          clientName: clientName || undefined,
          rateUsd: rate ? Math.round(Number(rate)) : null,
          feedback: feedback || undefined,
        },
      })
      toast.success("Interview scheduled")
      setAddOpen(false)
      setCandidateId(""); setCandidateName(""); setScheduledAt(""); setClientName(""); setRate(""); setFeedback(""); setSubmissionId("")
      await router.invalidate()
    } catch (error) {
      setAddError(error instanceof Error ? error.message : "Could not schedule this interview")
    } finally {
      setAdding(false)
    }
  }

  return (
    <PageShell
      title="Interviews"
      description="Every interview round recorded for this team, newest first."
      actions={<Button type="button" onClick={() => setAddOpen(true)}>Schedule interview</Button>}
    >
      <PageSurface label="Interviews">
        <FilterBar onSubmit={handleApply}>
          
            <FilterKeyword id="int-q" label="Keyword" value={q} onChange={setQ} placeholder="consultant, client, vendor" />
            <SelectField
              label="Status" labelClassName="sr-only"
              name="status"
              className="w-44"
              value={search.status}
              options={["all", ...Object.keys(STATUS_VARIANT)].map((status) => ({
                value: status,
                label: status === "all" ? "All statuses" : status.replaceAll("_", " "),
              }))}
              onValueChange={(value) => go({ ...search, status: value ?? "all" })}
            />
            <SelectField
              label="Round" labelClassName="sr-only"
              name="round"
              className="w-44"
              value={search.round}
              options={["all", ...data.rounds].map((round) => ({
                value: round,
                label: round === "all" ? "All rounds" : round,
              }))}
              onValueChange={(value) => go({ ...search, round: value ?? "all" })}
            />
            <SelectField
              label="Month" labelClassName="sr-only"
              name="month"
              className="w-40"
              value={search.month}
              options={buildInterviewMonthOptions(new Date(), search.month)}
              onValueChange={(value) => go({ ...search, month: value ?? "all" })}
            />
          
          
          {isFiltered ? (
            <FilterResetButton onClick={() => { setQ(""); go({ ...search, q: "", status: "all", round: "all", salesPersonId: "all", month: "all" }) }} />
          ) : null}
        </FilterBar>
        {data.total === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{isFiltered ? "No interviews match these filters" : "No interviews yet"}</EmptyTitle>
              <EmptyDescription>
                {isFiltered
                  ? "Clear the filters to see every interview."
                  : "Schedule an interview, or import a workbook in My Candidates — interview tabs are classified for you to check before anything imports."}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              {isFiltered ? (
                <Button type="button" variant="outline" onClick={() => { setQ(""); go({ ...search, q: "", status: "all", round: "all", salesPersonId: "all", month: "all" }) }}>
                  Clear filters
                </Button>
              ) : (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button type="button" onClick={() => setAddOpen(true)}>Schedule interview</Button>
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
          <>
            <p className="border-b px-4 py-3 text-sm text-muted-foreground">{data.total} {data.total === 1 ? "interview" : "interviews"}</p>
            <div className="flex flex-col gap-3 p-4 sm:hidden">
              {data.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col">
                      <span className="font-medium">
                        {item.consultantName || item.candidateName}
                      </span>
                      {item.consultantTitle ? (
                        <span className="text-sm text-muted-foreground">
                          {item.consultantTitle}
                        </span>
                      ) : null}
                    </div>
                    <Badge variant={STATUS_VARIANT[item.status] ?? "outline"}>
                      {item.status.replaceAll("_", " ")}
                    </Badge>
                  </div>
                  <span className="text-sm text-muted-foreground">
                    {item.clientName || item.companyName || "—"}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                    <span>{dateTime.format(new Date(item.scheduledAt))}</span>
                    <span>{item.round}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden sm:block">
            <div className="overflow-x-auto">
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
                    <TableRow key={row.id}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            </div>
            <div className="border-t px-4 py-3">
              <TablePagination
                page={search.page}
                total={data.total}
                pageSize={search.pageSize}
                onPageChange={(nextPage) => void navigate({ to: "/interviews", search: { ...search, page: nextPage } })}
                onPageSizeChange={(pageSize) => void navigate({ to: "/interviews", search: { ...search, pageSize, page: 1 } })}
              />
            </div>
          </>
        )}
      </PageSurface>

      <Dialog open={addOpen} onOpenChange={setAddOpen} title="Schedule interview" description="Record an interview round for a consultant on your bench.">
        <form onSubmit={handleAdd} className="flex flex-col gap-4">
          <SelectField label="Consultant" name="candidate" value={candidateId || null} placeholder="Select a consultant" options={data.candidates.map((c) => ({ value: c.id, label: c.fullName + (c.title ? " — " + c.title : "") }))} onValueChange={(v) => { setCandidateId(v ?? ""); setSubmissionId("") }} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="int-name">Candidate name (if not on bench)</Label>
            <Input id="int-name" value={candidateName} onChange={(e) => setCandidateName(e.target.value)} placeholder="Outside consultant name" />
          </div>
          {candidateId && candidateSubmissions.length > 0 ? (
            <SelectField label="Link submission (optional)" name="submission" value={submissionId || null} placeholder="No linked submission" options={candidateSubmissions.map((s) => ({ value: s.id, label: (s.recipient ?? "Submission") + " · " + s.status }))} onValueChange={(v) => setSubmissionId(v ?? "")} />
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="int-when">Date and time</Label>
              <Input id="int-when" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="int-rate">Rate ($/hr, optional)</Label>
              <Input id="int-rate" type="number" min="0" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Round" name="round" value={round} options={["screening","l1","l2","l3","f2f","hr","other"].map((r) => ({ value: r, label: r }))} onValueChange={(v) => setRound(v ?? "l1")} />
            <SelectField label="Status" name="status" value={status} options={Object.keys(STATUS_VARIANT).map((s) => ({ value: s, label: s.replaceAll("_", " ") }))} onValueChange={(v) => setStatus(v ?? "scheduled")} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="int-client">Client</Label>
            <Input id="int-client" value={clientName} onChange={(e) => setClientName(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="int-feedback">Feedback</Label>
            <Textarea id="int-feedback" rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          </div>
          {addError ? <p role="alert" className="text-sm text-destructive">{addError}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={adding}>{adding ? "Scheduling…" : "Schedule interview"}</Button>
          </div>
        </form>
      </Dialog>
    </PageShell>
  )
}

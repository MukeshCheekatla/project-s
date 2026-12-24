import {
  useEffect, useMemo, useState, type FormEvent } from "react"
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type PaginationState,
} from "@tanstack/react-table"
import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router"
import { ClipboardList, Copy, Hash, Power, RefreshCw, Sparkles, TriangleAlert } from "lucide-react"
import { toast } from "@/components/wrappers/toast"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/wrappers/sheet"
import { Spinner } from "@/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/wrappers/textarea"
import { ConfirmAlertDialog } from "@/components/wrappers/alert-dialog"
import { Checkbox } from "@/components/wrappers/checkbox"
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
import { SelectField } from "@/components/wrappers/select"
import {
  closeRequirementFn,
  createClientFn,
  createRequirementFn,
  findDuplicatesFn,
  getMyJobsFn,
  parseRequirementJdFn,
  recommendCandidatesFn,
  renewRequirementFn,
  updateRequirementFn,
  type DuplicateGroupRow,
  type MyRequirementRow,
  type RecommendedRow,
} from "@/features/my-jobs/functions"
import { employmentLabel, modeLabel } from "@/features/public-requirements"
import { PageShell, PageSurface, TablePagination,
  FilterBar,
  FilterKeyword,
  FilterResetButton,
} from "@/features/shell"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/wrappers/tooltip"
type MyJobsSearch = {
  q: string
  status: "open" | "closed" | "expired" | "all"
  page: number
  pageSize: number
}

function validateSearch(search: Record<string, unknown>): MyJobsSearch {
  const status = search.status
  const rawPage = typeof search.page === "number" ? search.page : Number(search.page)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1
  const rawPageSize = typeof search.pageSize === "number" ? search.pageSize : Number(search.pageSize)
  const pageSize =
    rawPageSize === 10 || rawPageSize === 20 || rawPageSize === 50 || rawPageSize === 100 ? rawPageSize : 20
  return {
    q: typeof search.q === "string" ? search.q.slice(0, 120) : "",
    status:
      status === "open" || status === "closed" || status === "expired" ? status : "all",
    page,
    pageSize,
  }
}

export const Route = createFileRoute("/_app/_recruiter/my-jobs")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => getMyJobsFn({ data: deps }),
  component: MyJobsPage,
})

function booleanQueryFor(row: MyRequirementRow): string {
  if (row.skills.length > 0) {
    return row.skills.map((s) => `"${s}"`).join(" AND ")
  }
  const words = row.title.split(/[^a-zA-Z0-9+#.]+/).filter((w) => w.length > 2)
  return words.length > 0 ? words.map((w) => `"${w}"`).join(" AND ") : `"${row.title}"`
}

function statusBadge(status: string) {
  if (status === "open") return <Badge>Open</Badge>
  if (status === "closed") return <Badge variant="outline">Closed</Badge>
  return <Badge variant="secondary">Expired</Badge>
}

function MyJobsPage() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const router = useRouter()
  const needsSignIn = data.status === "needs-sign-in"
  const rows = data.requirements
  const clients = data.clients

  const [q, setQ] = useState(search.q)
  const [postOpen, setPostOpen] = useState(false)
  const [postError, setPostError] = useState<string | null>(null)
  const [posting, setPosting] = useState(false)
  const [title, setTitle] = useState("")
  const [clientId, setClientId] = useState("")
  const [source, setSource] = useState("")
  const [location, setLocation] = useState("")
  const [workMode, setWorkMode] = useState("onsite")
  const [employmentType, setEmploymentType] = useState("c2c")
  const [rate, setRate] = useState("")
  const [skillsCsv, setSkillsCsv] = useState("")
  const [description, setDescription] = useState("")
  const [isPublic, setIsPublic] = useState(true)
  const [newClientName, setNewClientName] = useState("")
  const [newClientKind, setNewClientKind] = useState("client")

  // Paste-JD intake: paste -> parse -> review -> publish through the same
  // versioned create path as the manual form.
  type JdFields = {
    title: string
    skillsCsv: string
    location: string
    workAuthorization: string
    rate: string
    experienceMin: string
    experienceMax: string
    workMode: string
    employmentType: string
    keyRequirements: string[]
    description: string
    expiresAt: string
    isPublic: boolean
  }
  const EMPTY_JD_FIELDS: JdFields = {
    title: "", skillsCsv: "", location: "", workAuthorization: "", rate: "",
    experienceMin: "", experienceMax: "", workMode: "onsite", employmentType: "c2c",
    keyRequirements: [], description: "", expiresAt: "", isPublic: true,
  }
  const [jdOpen, setJdOpen] = useState(false)
  const [jdStep, setJdStep] = useState<"paste" | "review">("paste")
  const [jdRaw, setJdRaw] = useState("")
  const [jdTitleOverride, setJdTitleOverride] = useState("")
  const [jdFields, setJdFields] = useState<JdFields>(EMPTY_JD_FIELDS)
  const [jdClientId, setJdClientId] = useState("")
  const [jdNewClientName, setJdNewClientName] = useState("")
  const [jdNewClientKind, setJdNewClientKind] = useState("client")
  const [jdError, setJdError] = useState<string | null>(null)
  const [jdParsing, setJdParsing] = useState(false)
  const [jdPublishing, setJdPublishing] = useState(false)

  function patchJd(partial: Partial<JdFields>) {
    setJdFields((prev) => ({ ...prev, ...partial }))
  }

  function openJdPaste() {
    setJdOpen(true)
    setJdStep("paste")
    setJdRaw("")
    setJdTitleOverride("")
    setJdFields(EMPTY_JD_FIELDS)
    setJdClientId("")
    setJdNewClientName("")
    setJdError(null)
  }

  useEffect(() => {
    if (jdOpen && jdStep === "review" && !jdClientId && clients[0]) {
      setJdClientId(clients[0].id)
    }
  }, [jdOpen, jdStep, jdClientId, clients])

  async function handleParseJd() {
    setJdError(null)
    setJdParsing(true)
    try {
      const parsed = await parseRequirementJdFn({
        data: { rawText: jdRaw, title: jdTitleOverride.trim() || undefined },
      })
      setJdFields({
        title: parsed.title,
        skillsCsv: parsed.skills.join(", "),
        location: parsed.location ?? "",
        workAuthorization: parsed.workAuthorization ?? "",
        rate: parsed.rateUsd != null ? String(parsed.rateUsd) : "",
        experienceMin: parsed.experienceMin != null ? String(parsed.experienceMin) : "",
        experienceMax: parsed.experienceMax != null ? String(parsed.experienceMax) : "",
        workMode: parsed.workMode ?? "onsite",
        employmentType: parsed.employmentType ?? "c2c",
        keyRequirements: parsed.keyRequirements,
        description: parsed.description,
        expiresAt: "",
        isPublic: true,
      })
      setJdStep("review")
    } catch (error) {
      setJdError(error instanceof Error ? error.message : "Could not parse that JD")
    } finally {
      setJdParsing(false)
    }
  }

  async function handleCreateJdClient() {
    setJdError(null)
    try {
      const res = await createClientFn({
        data: { name: jdNewClientName, kind: jdNewClientKind as "client" | "vendor" | "both" },
      })
      if (!res.ok) {
        setJdError(res.message)
        return
      }
      toast.success("Client created")
      setJdNewClientName("")
      setJdClientId("")
      await refresh()
    } catch (error) {
      setJdError(error instanceof Error ? error.message : "Could not create the client")
    }
  }

  async function handlePublishJd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setJdError(null)
    if (!jdClientId) {
      setJdError("Choose or create a client first.")
      return
    }
    setJdPublishing(true)
    try {
      const res = await createRequirementFn({
        data: {
          title: jdFields.title,
          clientId: jdClientId,
          source: "web:jd-paste",
          location: jdFields.location || undefined,
          employmentType: jdFields.employmentType as "c2c" | "w2" | "c2h" | "fulltime",
          workMode: jdFields.workMode as "onsite" | "remote" | "hybrid",
          rateUsd: jdFields.rate ? Math.round(Number(jdFields.rate)) : undefined,
          skillsCsv: jdFields.skillsCsv,
          description: jdFields.description || undefined,
          workAuthorization: jdFields.workAuthorization || undefined,
          experienceMin: jdFields.experienceMin ? Number(jdFields.experienceMin) : undefined,
          experienceMax: jdFields.experienceMax ? Number(jdFields.experienceMax) : undefined,
          expiresAt: jdFields.expiresAt || undefined,
          keyRequirements: jdFields.keyRequirements,
          isPublic: jdFields.isPublic,
        },
      })
      if (res.ok) {
        toast.success("Job published")
        setJdOpen(false)
        await refresh()
      } else {
        setJdError(res.message)
      }
    } catch (error) {
      setJdError(error instanceof Error ? error.message : "Could not publish this job")
    } finally {
      setJdPublishing(false)
    }
  }

  useEffect(() => {
    if (!clientId && clients[0]) setClientId(clients[0].id)
  }, [clients, clientId])

  const [recFor, setRecFor] = useState<MyRequirementRow | null>(null)
  const [recItems, setRecItems] = useState<RecommendedRow[]>([])
  const [recLoading, setRecLoading] = useState(false)
  useEffect(() => {
    if (!recFor) return
    let cancelled = false
    setRecLoading(true)
    setRecItems([])
    void recommendCandidatesFn({ data: { id: recFor.id } }).then((res) => {
      if (cancelled) return
      setRecItems(res.items)
      setRecLoading(false)
    })
    return () => { cancelled = true }
  }, [recFor])

  const [dupOpen, setDupOpen] = useState(false)
  const [dupGroups, setDupGroups] = useState<DuplicateGroupRow[]>([])
  const [dupLoading, setDupLoading] = useState(false)
  async function openDuplicates() {
    setDupOpen(true)
    setDupLoading(true)
    const res = await findDuplicatesFn({ data: {} })
    setDupGroups(res.groups)
    setDupLoading(false)
  }

  const [queryFor, setQueryFor] = useState<MyRequirementRow | null>(null)
  const [closeFor, setCloseFor] = useState<MyRequirementRow | null>(null)

  const [editFor, setEditFor] = useState<MyRequirementRow | null>(null)
  const [editTitle, setEditTitle] = useState("")
  const [editLocation, setEditLocation] = useState("")
  const [editRate, setEditRate] = useState("")
  const [editExpires, setEditExpires] = useState("")
  const [editStatus, setEditStatus] = useState("open")
  const [editMode, setEditMode] = useState("onsite")
  const [editType, setEditType] = useState("c2c")
  const [editPublic, setEditPublic] = useState(true)
  const [editError, setEditError] = useState<string | null>(null)

  function openEdit(row: MyRequirementRow) {
    setEditFor(row)
    setEditTitle(row.title)
    setEditLocation(row.location ?? "")
    setEditRate(row.rateUsd ? String(row.rateUsd) : "")
    setEditExpires(row.expiresAt ?? "")
    setEditStatus(row.status)
    setEditMode(row.workMode ?? "onsite")
    setEditType(row.employmentType)
    setEditPublic(row.isPublic)
    setEditError(null)
  }

  async function refresh() {
    await router.invalidate()
  }

  async function handleCreateClient() {
    try {
      const res = await createClientFn({ data: { name: newClientName, kind: newClientKind as "client" | "vendor" | "both" } })
      if (res.ok) {
        toast.success("Client created")
        setNewClientName("")
        await refresh()
      } else {
        setPostError(res.message)
        toast.error(res.message ?? "Could not create the client")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not create the client"
      setPostError(message)
      toast.error(message)
    }
  }

  async function handlePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPostError(null)
    if (!clientId) { setPostError("Choose or create a client first."); return }
    setPosting(true)
    try {
      const res = await createRequirementFn({
        data: {
          title,
          clientId,
          source,
          location: location || undefined,
          employmentType: employmentType as "c2c" | "w2" | "c2h" | "fulltime",
          workMode: workMode as "onsite" | "remote" | "hybrid",
          rateUsd: rate ? Math.round(Number(rate)) : undefined,
          skillsCsv,
          description: description || undefined,
          isPublic,
        },
      })
      if (res.ok) {
        toast.success("Job posted")
        setPostOpen(false)
        setTitle(""); setSource(""); setLocation(""); setRate(""); setSkillsCsv(""); setDescription("")
        await refresh()
      } else {
        setPostError(res.message)
        toast.error(res.message ?? "Could not post the job")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not post the job"
      setPostError(message)
      toast.error(message)
    } finally {
      setPosting(false)
    }
  }

  async function handleRenew(row: MyRequirementRow) {
    try {
      const res = await renewRequirementFn({ data: { id: row.id } })
      if (res.ok) { toast.success("Job renewed for 30 more days"); await refresh() }
      else toast.error(res.message ?? "Could not renew this job")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not renew this job")
    }
  }

  async function handleClose() {
    if (!closeFor) return
    try {
      const res = await closeRequirementFn({ data: { id: closeFor.id, status: "closed" } })
      if (res.ok) { toast.success("Job deactivated"); await refresh() }
      else toast.error(res.message ?? "Could not deactivate this job")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not deactivate this job")
    }
  }

  async function handleEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editFor) return
    setEditError(null)
    try {
      const res = await updateRequirementFn({
        data: {
          id: editFor.id,
          patch: {
            title: editTitle,
            location: editLocation || undefined,
            rateUsd: editRate ? Math.round(Number(editRate)) : undefined,
            expiresAt: editExpires || undefined,
            status: editStatus as "open" | "closed" | "expired",
            workMode: editMode as "onsite" | "remote" | "hybrid",
            employmentType: editType as "c2c" | "w2" | "c2h" | "fulltime",
            isPublic: editPublic,
          },
        },
      })
      if (res.ok) {
        toast.success("Job updated")
        setEditFor(null)
        await refresh()
      } else {
        setEditError(res.message)
        toast.error(res.message ?? "Could not update the job")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not update the job"
      setEditError(message)
      toast.error(message)
    }
  }

  function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void navigate({ to: "/my-jobs", search: { ...search, q, page: 1 } })
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== search.q) {
        void navigate({ to: "/my-jobs", search: { ...search, q, page: 1 } })
      }
    }, 500)
    return () => clearTimeout(t)
  }, [q, search, navigate])

  const kpis = {
    open: data.openTotal,
    closed: data.closedTotal,
    expired: data.expiredTotal,
    pub: data.publicTotal,
  }

const pagination: PaginationState = {
    pageIndex: search.page - 1,
    pageSize: search.pageSize,
  }

  function handlePaginationChange(
    updater: PaginationState | ((old: PaginationState) => PaginationState),
  ) {
    const next = typeof updater === "function" ? updater(pagination) : updater
    void navigate({ to: "/my-jobs", search: { ...search, page: next.pageIndex + 1, pageSize: next.pageSize } })
  }

  const columns = useMemo<Array<ColumnDef<MyRequirementRow>>>(
    () => [
      {
        accessorKey: "title",
        header: "Job",
        cell: ({ row }) => (
          <>
            <Button
              type="button"
              variant="link"
              className="h-auto justify-start p-0 text-left font-medium text-foreground"
              onClick={() => openEdit(row.original)}
            >
              {row.original.title}
            </Button>
            <span className="block text-sm text-muted-foreground">{row.original.location ?? "—"}{row.original.skills.length ? ` · ${row.original.skills.slice(0, 3).join(", ")}` : ""}</span>
          </>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => statusBadge(row.original.status),
      },
      {
        accessorKey: "employmentType",
        header: "Contract",
        cell: ({ row }) => employmentLabel(row.original.employmentType),
      },
      {
        accessorKey: "workMode",
        header: "Work mode",
        cell: ({ row }) => modeLabel(row.original.workMode) ?? "—",
      },
      {
        accessorKey: "rateUsd",
        header: "Rate",
        cell: ({ row }) => (row.original.rateUsd ? `${row.original.rateUsd}/hr` : "—"),
      },
      {
        accessorKey: "expiresAt",
        header: "Expires",
        cell: ({ row }) => row.original.expiresAt ?? "—",
      },
      {
        accessorKey: "isPublic",
        header: "Listing",
        cell: ({ row }) =>
          row.original.isPublic ? (
            <Badge variant="secondary">Public</Badge>
          ) : (
            <span className="text-muted-foreground">Team only</span>
          ),
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original
          return (
            <span className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label={"Recommended candidates for " + item.title} onClick={() => setRecFor(item)}>
                    <Sparkles />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Recommended candidates</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label={"Generate boolean query for " + item.title} onClick={() => setQueryFor(item)}>
                    <Hash />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Generate boolean query</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label={"Renew " + item.title + " for 30 more days"} onClick={() => void handleRenew(item)}>
                    <RefreshCw />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Renew date (+30 days)</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label={"Deactivate " + item.title} disabled={item.status !== "open"} onClick={() => setCloseFor(item)}>
                    <Power />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Deactivate</TooltipContent>
              </Tooltip>
            </span>
          )
        },
      },
    ],
    [],
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { pagination },
    onPaginationChange: handlePaginationChange,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: data.pageCount,
  })

  const isFiltered = q !== "" || search.status !== "all" || search.page > 1

  return (
    <PageShell
      title="My Jobs"
      description="Jobs posted by your team. Post a job, review recommended candidates, and keep listings current."
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => void openDuplicates()} disabled={needsSignIn}>Find duplicate listings</Button>
          <Button type="button" variant="outline" onClick={openJdPaste} disabled={needsSignIn}>Paste JD</Button>
          <Button type="button" onClick={() => setPostOpen(true)} disabled={needsSignIn}>Post a Job</Button>
        </>
      }
    >
      {needsSignIn ? (
        <Alert>
          <TriangleAlert />
          <AlertTitle>Sign in to manage your jobs</AlertTitle>
          <AlertDescription>
            <span className="block">Your posted jobs are scoped to your team and require a session.</span>
            <span className="mt-3 block">
              <Button asChild><Link to="/employer/login">Go to sign in</Link></Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : null}

      <p className="text-sm text-muted-foreground">
        {kpis.open} open · {kpis.closed} closed · {kpis.expired} expired · {kpis.pub} public
      </p>

      

      <PageSurface label="My jobs table">
        <FilterBar onSubmit={handleApply}>
        
          <FilterKeyword id="mj-q" label="Keyword" value={q} onChange={setQ} placeholder="Search your jobs" />
          <SelectField
            label="Status" labelClassName="sr-only"
            name="status"
            className="w-44"
            value={search.status}
            options={[
              { value: "all", label: "All statuses" },
              { value: "open", label: "Open" },
              { value: "closed", label: "Closed" },
              { value: "expired", label: "Expired" },
            ]}
            onValueChange={(v) => void navigate({ to: "/my-jobs", search: { ...search, status: (v as MyJobsSearch["status"]) ?? "all", page: 1 } })}
          />
        
        
          {isFiltered ? (
          <FilterResetButton onClick={() => { setQ(""); void navigate({ to: "/my-jobs", search: { q: "", status: "all", page: 1, pageSize: 20 } }) }} />
        ) : null}
      </FilterBar>
        {needsSignIn || data.total === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia><ClipboardList /></EmptyMedia>
              <EmptyTitle>{needsSignIn ? "Sign in required" : "No jobs yet"}</EmptyTitle>
              <EmptyDescription>
                {needsSignIn ? "Sign in to see jobs posted by your team." : "Post your first job to start matching candidates."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <p className="border-b px-4 py-3 text-sm text-muted-foreground">{data.total} {data.total === 1 ? "job" : "jobs"}</p>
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
            <div className="border-t px-4 py-3">
              <TablePagination
                page={search.page}
                total={data.total}
                pageSize={search.pageSize}
                onPageChange={(nextPage) => void navigate({ to: "/my-jobs", search: { ...search, page: nextPage } })}
                onPageSizeChange={(pageSize) => void navigate({ to: "/my-jobs", search: { ...search, pageSize, page: 1 } })}
              />
            </div>
          </>
        )}
      </PageSurface>

      <Sheet open={recFor !== null} onOpenChange={(open) => { if (!open) setRecFor(null) }}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Recommended candidates</SheetTitle>
            <SheetDescription>{recFor ? recFor.title : ""}</SheetDescription>
          </SheetHeader>
          {recLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Scoring your bench…</p>
          ) : recItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No candidates scored above the threshold for this job yet.</p>
          ) : (
            <div className="flex flex-col gap-4 overflow-y-auto">
              {recItems.map((item) => (
                <div key={item.id} className="flex flex-col gap-1 rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{item.fullName}</p>
                    {item.score != null ? <Badge variant="secondary">Score {Math.round(item.score)}</Badge> : null}
                  </div>
                  <p className="text-sm text-muted-foreground">{[item.title, item.location, item.rateUsd ? `$${item.rateUsd}/hr` : null].filter(Boolean).join(" · ") || "—"}</p>
                  {item.skills.length ? <p className="text-sm">{item.skills.join(", ")}</p> : null}
                  {item.reasons.length ? (
                    <ul className="list-disc pl-5 text-xs text-muted-foreground">
                      {item.reasons.map((r) => <li key={r}>{r}</li>)}
                    </ul>
                  ) : null}
                  {item.gaps.length ? <p className="text-xs text-muted-foreground">Gaps: {item.gaps.join(", ")}</p> : null}
                </div>
              ))}
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={dupOpen} onOpenChange={setDupOpen} title="Duplicate listings" description="Groups of similar jobs already posted by your team." footer={<DialogCloseButton>Close</DialogCloseButton>}>
        {dupLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Checking…</p>
        ) : dupGroups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No duplicate groups found.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {dupGroups.map((g, i) => (
              <div key={i} className="flex flex-col gap-1">
                <p className="font-medium">{g.representativeTitle}{g.score != null ? ` · similarity ${Math.round(g.score)}` : ""}</p>
                <ul className="list-disc pl-5 text-sm text-muted-foreground">
                  {g.matches.map((m) => <li key={m}>{m}</li>)}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      <Dialog open={queryFor !== null} onOpenChange={(open) => { if (!open) setQueryFor(null) }} title="Boolean search query" description={queryFor ? queryFor.title : undefined} footer={<DialogCloseButton>Close</DialogCloseButton>}>
        <div className="flex flex-col gap-3">
          <Textarea readOnly rows={3} value={queryFor ? booleanQueryFor(queryFor) : ""} aria-label="Generated boolean query" />
          <div>
            <Button type="button" variant="outline" onClick={() => { if (!queryFor) return; void navigator.clipboard.writeText(booleanQueryFor(queryFor)).then(() => toast.success("Boolean query copied")).catch(() => toast.error("Could not copy the query")) }}>
              <Copy data-icon="inline-start" />Copy query
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={postOpen} onOpenChange={setPostOpen} title="Post a job" description="Creates a job in your team workspace.">
        <form onSubmit={handlePost} className="flex flex-col gap-4">
          {clients.length === 0 ? (
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <p className="text-sm font-medium">Create a client first</p>
              <div className="flex flex-col gap-1">
                <Label htmlFor="mj-client-name">Client name</Label>
                <Input id="mj-client-name" value={newClientName} onChange={(e) => setNewClientName(e.target.value)} />
              </div>
              <SelectField label="Client type" name="client-kind" value={newClientKind} options={[{ value: "client", label: "Client" }, { value: "vendor", label: "Vendor" }, { value: "both", label: "Both" }]} onValueChange={(v) => setNewClientKind(v ?? "client")} />
              <div><Button type="button" variant="outline" disabled={newClientName.trim().length < 2} onClick={() => void handleCreateClient()}>Create client</Button></div>
            </div>
          ) : (
            <SelectField label="Client" name="client" value={clientId || null} placeholder="Select a client" options={clients.map((c) => ({ value: c.id, label: c.name }))} onValueChange={(v) => setClientId(v ?? "")} />
          )}
          <div className="flex flex-col gap-1">
            <Label htmlFor="mj-title">Job title</Label>
            <Input id="mj-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="mj-source">Source</Label>
            <Input id="mj-source" value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. vendor email" required />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-location">Location</Label>
              <Input id="mj-location" value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-rate">Rate ($/hr)</Label>
              <Input id="mj-rate" type="number" min="0" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Contract" name="post-type" value={employmentType} options={[{ value: "c2c", label: "C2C" }, { value: "w2", label: "W2" }, { value: "c2h", label: "C2H" }, { value: "fulltime", label: "Full-time" }]} onValueChange={(v) => setEmploymentType(v ?? "c2c")} />
            <SelectField label="Work mode" name="post-mode" value={workMode} options={[{ value: "onsite", label: "Onsite" }, { value: "remote", label: "Remote" }, { value: "hybrid", label: "Hybrid" }]} onValueChange={(v) => setWorkMode(v ?? "onsite")} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="mj-skills">Skills (comma separated)</Label>
            <Input id="mj-skills" value={skillsCsv} onChange={(e) => setSkillsCsv(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="mj-desc">Description</Label>
            <Textarea id="mj-desc" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox label="Publish to public listing" checked={isPublic} onCheckedChange={setIsPublic} />
            <span className="text-sm">Publish to public listing</span>
          </div>
          {postError ? (
            <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not post this job</AlertTitle><AlertDescription>{postError}</AlertDescription></Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={posting || clients.length === 0}>{posting ? "Posting…" : "Post job"}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={jdOpen}
        onOpenChange={(open) => { if (!open) setJdOpen(false) }}
        title={jdStep === "paste" ? "Paste a JD" : "Review the parsed JD"}
        description={
          jdStep === "paste"
            ? "Paste the raw job description. The parser fills a draft you can edit before publishing."
            : "Check the parsed fields, then publish. Publishing creates version 1 of the job posting."
        }
        contentClassName="max-w-2xl"
      >
        {jdStep === "paste" ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-jd-raw">Job description</Label>
              <Textarea
                id="mj-jd-raw"
                rows={10}
                value={jdRaw}
                onChange={(e) => setJdRaw(e.target.value)}
                placeholder="Paste the full JD here (at least 20 characters)."
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-jd-title">Title override (optional)</Label>
              <Input id="mj-jd-title" value={jdTitleOverride} onChange={(e) => setJdTitleOverride(e.target.value)} />
            </div>
            {jdError ? (
              <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not parse this JD</AlertTitle><AlertDescription>{jdError}</AlertDescription></Alert>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <DialogCloseButton>Cancel</DialogCloseButton>
              <Button type="button" onClick={() => void handleParseJd()} disabled={jdParsing || jdRaw.trim().length < 20}>
                {jdParsing ? <Spinner data-icon="inline-start" /> : null}
                {jdParsing ? "Parsing…" : "Parse JD"}
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(event) => void handlePublishJd(event)} className="flex flex-col gap-4">
            {clients.length === 0 ? (
              <div className="flex flex-col gap-3 rounded-lg border p-3">
                <p className="text-sm font-medium">Create a client first</p>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="mj-jd-client-name">Client name</Label>
                  <Input id="mj-jd-client-name" value={jdNewClientName} onChange={(e) => setJdNewClientName(e.target.value)} />
                </div>
                <SelectField label="Client type" name="jd-client-kind" value={jdNewClientKind} options={[{ value: "client", label: "Client" }, { value: "vendor", label: "Vendor" }, { value: "both", label: "Both" }]} onValueChange={(v) => setJdNewClientKind(v ?? "client")} />
                <div><Button type="button" variant="outline" disabled={jdNewClientName.trim().length < 2} onClick={() => void handleCreateJdClient()}>Create client</Button></div>
              </div>
            ) : (
              <SelectField label="Client" name="jd-client" value={jdClientId || null} placeholder="Select a client" options={clients.map((c) => ({ value: c.id, label: c.name }))} onValueChange={(v) => setJdClientId(v ?? "")} />
            )}
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-jd-draft-title">Job title</Label>
              <Input id="mj-jd-draft-title" value={jdFields.title} onChange={(e) => patchJd({ title: e.target.value })} required />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-jd-skills">Skills (comma separated)</Label>
              <Input id="mj-jd-skills" value={jdFields.skillsCsv} onChange={(e) => patchJd({ skillsCsv: e.target.value })} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="mj-jd-location">Location</Label>
                <Input id="mj-jd-location" value={jdFields.location} onChange={(e) => patchJd({ location: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="mj-jd-auth">Work authorization</Label>
                <Input id="mj-jd-auth" value={jdFields.workAuthorization} onChange={(e) => patchJd({ workAuthorization: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="mj-jd-rate">Rate ($/hr)</Label>
                <Input id="mj-jd-rate" type="number" min="0" value={jdFields.rate} onChange={(e) => patchJd({ rate: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="mj-jd-expires">Expires on</Label>
                <Input id="mj-jd-expires" type="date" value={jdFields.expiresAt} onChange={(e) => patchJd({ expiresAt: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="mj-jd-exp-min">Experience min</Label>
                <Input id="mj-jd-exp-min" type="number" min="0" value={jdFields.experienceMin} onChange={(e) => patchJd({ experienceMin: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="mj-jd-exp-max">Experience max</Label>
                <Input id="mj-jd-exp-max" type="number" min="0" value={jdFields.experienceMax} onChange={(e) => patchJd({ experienceMax: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="Contract" name="jd-type" value={jdFields.employmentType} options={[{ value: "c2c", label: "C2C" }, { value: "w2", label: "W2" }, { value: "c2h", label: "C2H" }, { value: "fulltime", label: "Full-time" }]} onValueChange={(v) => patchJd({ employmentType: v ?? "c2c" })} />
              <SelectField label="Work mode" name="jd-mode" value={jdFields.workMode} options={[{ value: "onsite", label: "Onsite" }, { value: "remote", label: "Remote" }, { value: "hybrid", label: "Hybrid" }]} onValueChange={(v) => patchJd({ workMode: v ?? "onsite" })} />
            </div>
            {jdFields.keyRequirements.length > 0 ? (
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium">Key requirements</p>
                <div className="flex flex-wrap gap-2">
                  {jdFields.keyRequirements.map((item) => (
                    <Badge key={item} variant="secondary">{item}</Badge>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-jd-desc">Description</Label>
              <Textarea id="mj-jd-desc" rows={5} value={jdFields.description} onChange={(e) => patchJd({ description: e.target.value })} />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox label="Publish to public listing" checked={jdFields.isPublic} onCheckedChange={(checked) => patchJd({ isPublic: checked })} />
              <span className="text-sm">Publish to public listing</span>
            </div>
            {jdError ? (
              <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not publish this job</AlertTitle><AlertDescription>{jdError}</AlertDescription></Alert>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setJdStep("paste")}>Back</Button>
              <DialogCloseButton>Cancel</DialogCloseButton>
              <Button type="submit" disabled={jdPublishing}>
                {jdPublishing ? <Spinner data-icon="inline-start" /> : null}
                {jdPublishing ? "Publishing…" : "Publish"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={editFor !== null} onOpenChange={(open) => { if (!open) setEditFor(null) }} title="Update job" description={editFor?.title}>
        <form onSubmit={handleEdit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="mj-edit-title">Job title</Label>
            <Input id="mj-edit-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-edit-location">Location</Label>
              <Input id="mj-edit-location" value={editLocation} onChange={(e) => setEditLocation(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-edit-rate">Rate ($/hr)</Label>
              <Input id="mj-edit-rate" type="number" min="0" value={editRate} onChange={(e) => setEditRate(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mj-edit-expires">Expires on</Label>
              <Input id="mj-edit-expires" type="date" value={editExpires} onChange={(e) => setEditExpires(e.target.value)} />
            </div>
            <SelectField label="Status" labelClassName="sr-only" name="edit-status" value={editStatus} options={[{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }, { value: "expired", label: "Expired" }]} onValueChange={(v) => setEditStatus(v ?? "open")} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Contract" name="edit-type" value={editType} options={[{ value: "c2c", label: "C2C" }, { value: "w2", label: "W2" }, { value: "c2h", label: "C2H" }, { value: "fulltime", label: "Full-time" }]} onValueChange={(v) => setEditType(v ?? "c2c")} />
            <SelectField label="Work mode" name="edit-mode" value={editMode} options={[{ value: "onsite", label: "Onsite" }, { value: "remote", label: "Remote" }, { value: "hybrid", label: "Hybrid" }]} onValueChange={(v) => setEditMode(v ?? "onsite")} />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox label="Publish to public listing" checked={editPublic} onCheckedChange={setEditPublic} />
            <span className="text-sm">Publish to public listing</span>
          </div>
          {editError ? (
            <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not update this job</AlertTitle><AlertDescription>{editError}</AlertDescription></Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit">Save changes</Button>
          </div>
        </form>
      </Dialog>

      <ConfirmAlertDialog
        open={closeFor !== null}
        onOpenChange={(open) => { if (!open) setCloseFor(null) }}
        title="Deactivate this job?"
        description={closeFor ? `"${closeFor.title}" will be closed and stop accepting submissions.` : undefined}
        confirmLabel="Deactivate"
        confirmVariant="destructive"
        onConfirm={() => void handleClose()}
      />
    </PageShell>
  )
}

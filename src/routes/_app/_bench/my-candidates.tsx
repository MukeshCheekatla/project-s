import { useEffect, useMemo, useState, type FormEvent } from "react"
import { flexRender, getCoreRowModel, useReactTable, type Column, type ColumnDef, type PaginationState, type SortingState } from "@tanstack/react-table"
import { ArrowDown, ArrowUp, ArrowUpDown, ClipboardList, Pencil, Trash2, TriangleAlert, UserSearch } from "lucide-react"
import { toast } from "@/components/wrappers/toast"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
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
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
import { FilePicker } from "@/components/wrappers/file-picker"
import { SelectField } from "@/components/wrappers/select"
import {
  createBenchFn,
  createCandidateFn,
  deleteCandidateFn,
  getMyCandidatesFn,
  importMigrationPlanFn,
  importPastedHotlistFn,
  listSubmissionsFn,
  parsePastedResumeFn,
  previewMigrationPlanFn,
  renameBenchFn,
  saveBenchFieldsFn,
  type PlannedTab,
  updateCandidateFn,
  type MyCandidateRow,
  type SubmissionRow,
} from "@/features/my-candidates/functions"
import { joinName, splitFullName } from "@/features/candidates"
import { formFieldsFromParsedResume } from "./-add-candidate-helpers"
import {
  summarizeMigrationReport,
  summarizePastedImport,
  type ImportResultSummary,
} from "./-import-result-helpers"
import { Checkbox } from "@/components/wrappers/checkbox"
import {
  benchFieldRowsFromFields,
  benchFieldsPayloadFromRows,
  blankBenchFieldRow,
  type BenchFieldRow,
} from "./-bench-fields-helpers"
import { PageShell, PageSurface, TablePagination,
  FilterBar,
  FilterKeyword,
  FilterResetButton,
} from "@/features/shell"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/wrappers/tooltip"
// URL carries only non-default values (defaults live in withDefaults below),
// so a clean visit stays /my-candidates instead of /my-candidates?q=&...
type MyCandidatesSearch = {
  q?: string
  availability?: "all" | "available" | "on_project" | "on_hold" | "unavailable"
  bench?: string
  page?: number
  pageSize?: number
  sort?: string
}

type ResolvedMyCandidatesSearch = Required<Omit<MyCandidatesSearch, "bench">> & Pick<MyCandidatesSearch, "bench">

function withDefaults(search: MyCandidatesSearch): ResolvedMyCandidatesSearch {
  return {
    q: search.q ?? "",
    availability: search.availability ?? "all",
    bench: search.bench,
    page: search.page ?? 1,
    pageSize: search.pageSize ?? 20,
    sort: search.sort ?? "position.asc",
  }
}

function validateSearch(search: Record<string, unknown>): MyCandidatesSearch {
  const availability = search.availability
  const rawPage = typeof search.page === "number" ? search.page : Number(search.page)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1
  const rawPageSize = typeof search.pageSize === "number" ? search.pageSize : Number(search.pageSize)
  const pageSize =
    rawPageSize === 10 || rawPageSize === 20 || rawPageSize === 50 || rawPageSize === 100 ? rawPageSize : 20
  const rawSort = typeof search.sort === "string" ? search.sort : ""
  const sort =
    rawSort === "position.asc" ||
    rawSort === "fullName.asc" ||
    rawSort === "fullName.desc" ||
    rawSort === "experienceYears.asc" ||
    rawSort === "experienceYears.desc" ||
    rawSort === "rateUsd.asc" ||
    rawSort === "rateUsd.desc" ||
    rawSort === "updatedAt.asc" ||
    rawSort === "updatedAt.desc"
      ? rawSort
      : "position.asc"
  const resolved: ResolvedMyCandidatesSearch = {
    q: typeof search.q === "string" ? search.q.slice(0, 200) : "",
    availability:
      availability === "available" ||
      availability === "on_project" ||
      availability === "on_hold" ||
      availability === "unavailable"
        ? availability
        : "all",
    bench: typeof search.bench === "string" && search.bench ? search.bench.slice(0, 120) : undefined,
    page,
    pageSize,
    sort,
  }
  const sparse: MyCandidatesSearch = {}
  if (resolved.q) sparse.q = resolved.q
  if (resolved.availability !== "all") sparse.availability = resolved.availability
  if (resolved.bench) sparse.bench = resolved.bench
  if (resolved.page !== 1) sparse.page = resolved.page
  if (resolved.pageSize !== 20) sparse.pageSize = resolved.pageSize
  if (resolved.sort !== "position.asc") sparse.sort = resolved.sort
  return sparse
}

export const Route = createFileRoute("/_app/_bench/my-candidates")({
  validateSearch,
  loaderDeps: ({ search }) => withDefaults(search),
  loader: async ({ deps }) =>
    getMyCandidatesFn({
      data: { q: deps.q, availability: deps.availability, benchId: deps.bench, page: deps.page, pageSize: deps.pageSize, sort: deps.sort },
    }),
  component: MyCandidatesPage,
})

function availabilityLabel(value: string | null): string {
  switch (value) {
    case "available": return "Available"
    case "on_project": return "On project"
    case "on_hold": return "On hold"
    case "unavailable": return "Unavailable"
    default: return "—"
  }
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function MyCandidatesPage() {
  const data = Route.useLoaderData()
  const routeSearch = Route.useSearch()
  const search = withDefaults(routeSearch)
  const navigate = useNavigate()
  const router = useRouter()
  const needsSignIn = data.status === "needs-sign-in"
  const candidates = data.candidates
  const benches = data.benches
  const openJobs = data.openJobs

  const [q, setQ] = useState(search.q)

  async function refresh() { await router.invalidate() }

  // Add candidate
  const [addOpen, setAddOpen] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [benchId, setBenchId] = useState("")
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [title, setTitle] = useState("")
  const [skillsCsv, setSkillsCsv] = useState("")
  const [location, setLocation] = useState("")
  const [authorization, setAuthorization] = useState("")
  const [rate, setRate] = useState("")
  const [experience, setExperience] = useState("")
  const [availability, setAvailability] = useState("available")
  const [workMode, setWorkMode] = useState("remote")
  const [companyName, setCompanyName] = useState("")
  const [linkedinUrl, setLinkedinUrl] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [pasteText, setPasteText] = useState("")
  const [pasteBusy, setPasteBusy] = useState(false)
  const [pasteError, setPasteError] = useState<string | null>(null)
  async function handlePasteResume() {
    setPasteError(null)
    setPasteBusy(true)
    try {
      const res = await parsePastedResumeFn({ data: { text: pasteText, fullName: joinName({ firstName, lastName }) || undefined, title: title || undefined } })
      if (res.ok && res.draft) {
        const next = formFieldsFromParsedResume(res.draft, {
          firstName,
          lastName,
          title,
          skillsCsv,
          location,
          workAuthorization: authorization,
          rateUsd: rate,
          experienceYears: experience,
          availability,
          linkedinUrl,
        })
        setFirstName(next.firstName)
        setLastName(next.lastName)
        setTitle(next.title)
        setSkillsCsv(next.skillsCsv)
        setLocation(next.location)
        setAuthorization(next.workAuthorization)
        setRate(next.rateUsd)
        setExperience(next.experienceYears)
        setAvailability(next.availability)
        setLinkedinUrl(next.linkedinUrl)
        // The shared form-fields helper does not map email/phone; apply the
        // same found-wins merge here so a pasted resume fills them too.
        if (res.draft.email) setEmail(res.draft.email)
        if (res.draft.phone) setPhone(res.draft.phone)
        toast.success("Resume parsed — review the fields, then save")
      } else {
        setPasteError(res.message ?? "Could not read that resume text")
      }
    } catch (error) {
      setPasteError(error instanceof Error ? error.message : "Could not read that resume text")
    } finally {
      setPasteBusy(false)
    }
  }
  useEffect(() => {
    if (!benchId && benches[0]) setBenchId(benches[0].id)
  }, [benches, benchId])

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAddError(null)
    if (!benchId) { setAddError("No bench table is available yet."); return }
    if (!firstName.trim() || !lastName.trim()) { setAddError("First name and last name are both required."); return }
    setAdding(true)
    try {
      const res = await createCandidateFn({
        data: {
          benchId,
          fullName: joinName({ firstName, lastName }),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          title,
          skillsCsv,
          location: location || undefined,
          workAuthorization: authorization || undefined,
          rateUsd: rate || undefined,
          experienceYears: experience || undefined,
          availability: availability as "available" | "on_project" | "on_hold" | "unavailable",
          workMode: workMode as "onsite" | "remote" | "hybrid",
          companyName: companyName || undefined,
          linkedinUrl: linkedinUrl.trim() || undefined,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
        },
      })
      if (res.ok) {
        toast.success("Candidate added")
        setAddOpen(false)
        setFirstName(""); setLastName(""); setTitle(""); setSkillsCsv(""); setLocation(""); setAuthorization(""); setRate(""); setExperience(""); setCompanyName(""); setLinkedinUrl(""); setEmail(""); setPhone("")
        await refresh()
      } else {
        setAddError(res.message)
        toast.error(res.message ?? "Could not add the candidate")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not add the candidate"
      setAddError(message)
      toast.error(message)
    } finally {
      setAdding(false)
    }
  }

  // Update candidate
  const [editFor, setEditFor] = useState<MyCandidateRow | null>(null)
  const [editFirstName, setEditFirstName] = useState("")
  const [editLastName, setEditLastName] = useState("")
  const [editTitle, setEditTitle] = useState("")
  const [editLocation, setEditLocation] = useState("")
  const [editRate, setEditRate] = useState("")
  const [editAvailability, setEditAvailability] = useState("available")
  const [editMode, setEditMode] = useState("remote")
  const [editLinkedinUrl, setEditLinkedinUrl] = useState("")
  const [editEmail, setEditEmail] = useState("")
  const [editPhone, setEditPhone] = useState("")
  const [editError, setEditError] = useState<string | null>(null)
  function openEdit(row: MyCandidateRow) {
    setEditFor(row)
    const parts = splitFullName(row.fullName)
    setEditFirstName(parts.firstName)
    setEditLastName(parts.lastName)
    setEditTitle(row.title ?? "")
    setEditLocation(row.location ?? "")
    setEditRate(row.rateUsd ? String(row.rateUsd) : "")
    setEditAvailability(row.availability ?? "available")
    setEditMode(row.workMode ?? "remote")
    setEditLinkedinUrl(row.linkedinUrl ?? "")
    setEditEmail(row.email ?? "")
    setEditPhone(row.phone ?? "")
    setEditError(null)
  }
  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editFor) return
    if (!editFirstName.trim() || !editLastName.trim()) { setEditError("First name and last name are both required."); return }
    setEditError(null)
    try {
      const res = await updateCandidateFn({
        data: {
          id: editFor.id,
          fullName: joinName({ firstName: editFirstName, lastName: editLastName }),
          firstName: editFirstName.trim(),
          lastName: editLastName.trim(),
          title: editTitle || undefined,
          location: editLocation || undefined,
          rateUsd: editRate ? Math.round(Number(editRate)) : null,
          availability: editAvailability as "available" | "on_project" | "on_hold" | "unavailable",
          workMode: editMode as "onsite" | "remote" | "hybrid",
          linkedinUrl: editLinkedinUrl.trim() || null,
          email: editEmail.trim() || null,
          phone: editPhone.trim() || null,
        },
      })
      if (res.ok) {
        toast.success("Candidate updated")
        setEditFor(null)
        await refresh()
      } else {
        setEditError(res.message)
        toast.error(res.message ?? "Could not update the candidate")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not update the candidate"
      setEditError(message)
      toast.error(message)
    }
  }

  // New bench table (unblocks the empty-workspace dead end)
  const [newBenchOpen, setNewBenchOpen] = useState(false)
  const [newBenchName, setNewBenchName] = useState("")
  const [newBenchError, setNewBenchError] = useState<string | null>(null)
  async function handleCreateBench(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNewBenchError(null)
    try {
      const res = await createBenchFn({ data: { name: newBenchName.trim() } })
      if (res.ok && res.bench) {
        toast.success("Bench created")
        setNewBenchOpen(false)
        setNewBenchName("")
        await refresh()
        setBenchId(res.bench.id)
      } else {
        setNewBenchError(res.message ?? "Could not create this bench")
      }
    } catch (error) {
      setNewBenchError(error instanceof Error ? error.message : "Could not create this bench")
    }
  }

  // Bench custom fields for the selected bench table
  const [fieldsOpen, setFieldsOpen] = useState(false)
  const [fieldRows, setFieldRows] = useState<BenchFieldRow[]>([])
  const [fieldsError, setFieldsError] = useState<string | null>(null)
  const [fieldsSaving, setFieldsSaving] = useState(false)
  const selectedBench = benches.find((b) => b.id === data.benchId) ?? benches[0]
  function openBenchFields() {
    if (!selectedBench) return
    setFieldRows(benchFieldRowsFromFields(selectedBench.fields))
    setFieldsError(null)
    setFieldsOpen(true)
  }
  function updateFieldRow(index: number, patch: Partial<BenchFieldRow>) {
    setFieldRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }
  async function handleSaveBenchFields(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedBench) return
    const payload = benchFieldsPayloadFromRows(fieldRows)
    if (payload.error) {
      setFieldsError(payload.error)
      return
    }
    setFieldsError(null)
    setFieldsSaving(true)
    try {
      const res = await saveBenchFieldsFn({ data: { benchId: selectedBench.id, fields: payload.fields } })
      if (res.ok) {
        toast.success("Bench fields saved")
        setFieldsOpen(false)
        await refresh()
      } else {
        setFieldsError(res.message ?? "Could not save the bench fields")
      }
    } catch (error) {
      setFieldsError(error instanceof Error ? error.message : "Could not save the bench fields")
    } finally {
      setFieldsSaving(false)
    }
  }

  // Rename bench table
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameBenchId, setRenameBenchId] = useState("")
  const [renameName, setRenameName] = useState("")
  const [renameError, setRenameError] = useState<string | null>(null)
  async function handleRenameBench(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRenameError(null)
    try {
      const res = await renameBenchFn({ data: { id: renameBenchId, name: renameName.trim() } })
      if (res.ok) {
        toast.success("Bench renamed")
        setRenameOpen(false)
        await refresh()
      } else {
        setRenameError(res.message)
      }
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : "Could not rename this bench")
    }
  }

  // Delete candidate
  const [deleteFor, setDeleteFor] = useState<MyCandidateRow | null>(null)
  async function handleDelete() {
    if (!deleteFor) return
    try {
      const res = await deleteCandidateFn({ data: { id: deleteFor.id } })
      if (res.ok) { toast.success("Candidate deleted"); await refresh() }
      else toast.error(res.message ?? "Could not delete this candidate")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete this candidate")
    }
  }

  // Submissions sheet
  const [subsFor, setSubsFor] = useState<MyCandidateRow | null>(null)
  const [subsItems, setSubsItems] = useState<SubmissionRow[]>([])
  const [subsLoading, setSubsLoading] = useState(false)
  useEffect(() => {
    if (!subsFor) return
    let cancelled = false
    setSubsLoading(true)
    setSubsItems([])
    void listSubmissionsFn({ data: { candidateId: subsFor.id } }).then((res) => {
      if (cancelled) return
      setSubsItems(res.items)
      setSubsLoading(false)
    }).catch((error: unknown) => {
      if (cancelled) return
      setSubsLoading(false)
      toast.error(error instanceof Error ? error.message : "Could not load submissions")
    })
    return () => { cancelled = true }
  }, [subsFor])

  // Upload hotlist
  const [hotOpen, setHotOpen] = useState(false)
  const [hotFileName, setHotFileName] = useState("")
  const [hotBase64, setHotBase64] = useState("")
  const [hotPlan, setHotPlan] = useState<PlannedTab[]>([])
  const [hotError, setHotError] = useState<string | null>(null)
  const [hotBusy, setHotBusy] = useState(false)
  const [hotText, setHotText] = useState("")
  const [hotResult, setHotResult] = useState<ImportResultSummary | null>(null)
  async function handleHotTextImport() {
    setHotError(null)
    setHotResult(null)
    setHotBusy(true)
    try {
      const res = await importPastedHotlistFn({ data: { benchId, text: hotText } })
      const summary = summarizePastedImport(res)
      setHotResult(summary)
      if (res.imported > 0) {
        toast.success(`Imported ${res.imported} consultants${res.failed ? `, ${res.failed} could not be read` : ""}`)
        await refresh()
        if (summary.failed === 0) {
          setHotOpen(false)
          setHotText("")
          setHotResult(null)
        }
      }
    } catch (error) {
      setHotError(error instanceof Error ? error.message : "Could not import that text")
    } finally {
      setHotBusy(false)
    }
  }
  async function handleHotFile(file: File) {
    setHotError(null)
    setHotResult(null)
    setHotPlan([])
    setHotFileName(file.name)
    setHotBusy(true)
    try {
      const base64 = await fileToBase64(file)
      setHotBase64(base64)
      const res = await previewMigrationPlanFn({ data: { base64 } })
      if (res.ok) {
        // Plan first: nothing is pre-selected into the bench. Each tab shows
        // its proposed destination; the user confirms or changes it.
        setHotPlan(res.plan)
        if (res.plan.length === 0) setHotError("No sheets were found in this workbook.")
      } else {
        setHotError(res.message)
        toast.error(res.message ?? "Could not read that workbook")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not read that workbook"
      setHotError(message)
      toast.error(message)
    } finally {
      setHotBusy(false)
    }
  }
  async function handlePlanImport() {
    setHotError(null)
    setHotResult(null)
    setHotBusy(true)
    try {
      const res = await importMigrationPlanFn({
        data: { base64: hotBase64, plan: hotPlan.map((t) => ({ name: t.name, destination: t.destination })) },
      })
      const summary = summarizeMigrationReport(res.report, res.imported, res.message)
      setHotResult(summary)
      if (res.imported > 0) {
        toast.success(`Imported ${res.imported} records`)
        await refresh()
        if (summary.details.length === 0) {
          setHotOpen(false)
          setHotFileName(""); setHotBase64(""); setHotPlan([]); setHotText("")
          setHotResult(null)
        }
      }
    } catch (error) {
      setHotError(error instanceof Error ? error.message : "Could not import this workbook")
    } finally {
      setHotBusy(false)
    }
  }
  function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void navigate({ to: "/my-candidates", search: { ...search, q, page: 1 } })
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== search.q) {
        void navigate({ to: "/my-candidates", search: { ...search, q, page: 1 } })
      }
    }, 500)
    return () => clearTimeout(t)
  }, [q, search, navigate])

  const kpis = {
    total: data.benchTotal,
    available: data.availableTotal,
    benches: benches.length,
    openJobs: openJobs.length,
  }

const sorting: SortingState = useMemo(() => {
    if (search.sort === "position.asc") return []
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
    void navigate({ to: "/my-candidates", search: { ...search, page: next.pageIndex + 1, pageSize: next.pageSize } })
  }

  function handleSortingChange(
    updater: SortingState | ((old: SortingState) => SortingState),
  ) {
    const next = typeof updater === "function" ? updater(sorting) : updater
    const first = next[0]
    const sort = first ? first.id + "." + (first.desc ? "desc" : "asc") : "position.asc"
    void navigate({ to: "/my-candidates", search: { ...search, sort, page: 1 } })
  }

  function sortHeader(label: string) {
    return ({ column }: { column: Column<MyCandidateRow> }) => (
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

  const columns = useMemo<Array<ColumnDef<MyCandidateRow>>>(
    () => [
      {
        accessorKey: "fullName",
        header: sortHeader("Consultant"),
        cell: ({ row }) => {
          const item = row.original
          return (
            <>
              <Link to="/candidates/$id" params={{ id: item.id }} className="block font-medium hover:underline">
                {item.fullName}
              </Link>
              <span className="block text-sm text-muted-foreground">{item.title ?? "—"}{item.companyName ? ` · ${item.companyName}` : ""}</span>
            </>
          )
        },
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
        cell: ({ row }) => <Badge variant="secondary">{availabilityLabel(row.original.availability)}</Badge>,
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
                  <Button type="button" variant="ghost" size="icon" aria-label={"Submissions for " + item.fullName} onClick={() => setSubsFor(item)}>
                    <ClipboardList />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Submissions</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label={"Edit " + item.fullName} onClick={() => openEdit(item)}>
                    <Pencil />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Edit candidate</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label={"Delete " + item.fullName} onClick={() => setDeleteFor(item)}>
                    <Trash2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Delete</TooltipContent>
              </Tooltip>
            </span>
          )
        },
      },
    ],
    // openEdit closes over loader data; setters are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openJobs],
  )

  const table = useReactTable({
    data: candidates,
    columns,
    state: { pagination, sorting },
    onPaginationChange: handlePaginationChange,
    onSortingChange: handleSortingChange,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    pageCount: data.pageCount,
  })

  const isFiltered = q !== "" || search.availability !== "all" || search.page > 1 || search.sort !== "position.asc"

  return (
    <PageShell
      title="My Candidates"
      description="Consultants on your team bench. Add profiles, import a hotlist workbook, and submit candidates to open jobs."
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => setNewBenchOpen(true)} disabled={needsSignIn}>New bench</Button>
          <Button type="button" variant="outline" onClick={() => openBenchFields()} disabled={needsSignIn || benches.length === 0}>Bench fields</Button>
          <Button type="button" variant="outline" onClick={() => setHotOpen(true)} disabled={needsSignIn || benches.length === 0}>Upload Hotlist</Button>
          <Button type="button" onClick={() => setAddOpen(true)} disabled={needsSignIn || benches.length === 0}>Add Candidate</Button>
        </>
      }
    >
      {needsSignIn ? (
        <Alert>
          <TriangleAlert />
          <AlertTitle>Sign in to manage your bench</AlertTitle>
          <AlertDescription>
            <span className="block">Your consultant profiles are scoped to your team and require a session.</span>
            <span className="mt-3 block">
              <Button asChild><Link to="/employer/login">Go to sign in</Link></Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : null}

      {data.status === "empty-bench" ? (
        <Alert>
          <TriangleAlert />
          <AlertTitle>No bench table yet</AlertTitle>
          <AlertDescription>
            <span className="block">Create a bench table in your workspace first, then add or import consultants into it.</span>
            <span className="mt-3 block">
              <Button type="button" onClick={() => setNewBenchOpen(true)}>Create a bench</Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : null}

      <p className="text-sm text-muted-foreground">
        {kpis.total} consultants · {kpis.available} available · {kpis.benches} bench tables
      </p>

      

      <PageSurface label="My candidates table">
        <FilterBar onSubmit={handleApply}>
        
          <FilterKeyword id="mc-q" label="Keyword" value={q} onChange={setQ} placeholder="Search your consultants" />
          {benches.length > 1 ? (
          <>
          <SelectField
            label="Bench table" labelClassName="sr-only"
            name="bench"
            className="w-52"
            value={data.benchId ?? null}
            options={benches.map((b) => ({ value: b.id, label: b.name }))}
            onValueChange={(v) => void navigate({ to: "/my-candidates", search: { ...search, bench: v ?? undefined, page: 1 } })}
          />
          <Button type="button" variant="outline" size="icon" aria-label="Rename bench table" title="Rename bench table" onClick={() => { setRenameBenchId(data.benchId ?? ""); setRenameName(benches.find((b) => b.id === data.benchId)?.name ?? ""); setRenameOpen(true) }}>
            <Pencil />
          </Button>
          </>
          ) : null}
          <SelectField
            label="Availability" labelClassName="sr-only"
            name="availability"
            className="w-44"
            value={search.availability}
            options={[
              { value: "all", label: "All" },
              { value: "available", label: "Available" },
              { value: "on_project", label: "On project" },
              { value: "on_hold", label: "On hold" },
              { value: "unavailable", label: "Unavailable" },
            ]}
            onValueChange={(v) => void navigate({ to: "/my-candidates", search: { ...search, availability: (v as MyCandidatesSearch["availability"]) ?? "all", page: 1 } })}
          />
        
        
          {isFiltered ? (
          <FilterResetButton onClick={() => { setQ(""); void navigate({ to: "/my-candidates", search: { ...search, q: "", availability: "all", page: 1, pageSize: 20, sort: "position.asc" } }) }} />
        ) : null}
      </FilterBar>
        {needsSignIn || candidates.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia><UserSearch /></EmptyMedia>
              <EmptyTitle>{needsSignIn ? "Sign in required" : "No consultants yet"}</EmptyTitle>
              <EmptyDescription>
                {needsSignIn ? "Sign in to see consultants on your team bench." : "Add a candidate or upload a hotlist workbook to get started."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <p className="border-b px-4 py-3 text-sm text-muted-foreground">{data.total} {data.total === 1 ? "consultant" : "consultants"}</p>
            <div className="flex flex-col gap-3 p-4 sm:hidden">
              {candidates.map((item) => (
                <div key={item.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col">
                      <Link to="/candidates/$id" params={{ id: item.id }} className="font-medium hover:underline">
                        {item.fullName}
                      </Link>
                      <span className="text-sm text-muted-foreground">{item.title ?? "—"}{item.companyName ? " · " + item.companyName : ""}</span>
                    </div>
                    <span className="flex shrink-0 items-center gap-1">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" aria-label={"Submissions for " + item.fullName} onClick={() => setSubsFor(item)}>
                            <ClipboardList />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Submissions</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" aria-label={"Edit " + item.fullName} onClick={() => openEdit(item)}>
                            <Pencil />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Edit candidate</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" aria-label={"Delete " + item.fullName} onClick={() => setDeleteFor(item)}>
                            <Trash2 />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Delete</TooltipContent>
                      </Tooltip>
                    </span>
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
                page={data.page}
                total={data.total}
                pageSize={search.pageSize}
                onPageChange={(nextPage) => void navigate({ to: "/my-candidates", search: { ...search, page: nextPage } })}
                onPageSizeChange={(pageSize) => void navigate({ to: "/my-candidates", search: { ...search, pageSize, page: 1 } })}
              />
            </div>
          </>
        )}
      </PageSurface>

      <Sheet open={subsFor !== null} onOpenChange={(open) => { if (!open) setSubsFor(null) }}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Submissions</SheetTitle>
            <SheetDescription>{subsFor ? subsFor.fullName : ""}</SheetDescription>
          </SheetHeader>
          {subsLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Loading…</p>
          ) : subsItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No submissions yet for this consultant.</p>
          ) : (
            <div className="flex flex-col gap-3 overflow-y-auto">
              {subsItems.map((s) => (
                <div key={s.id} className="flex flex-col gap-1 rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium capitalize">{s.status.replaceAll("_", " ")}</p>
                    <Badge variant="secondary">{s.createdAt ?? ""}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">Job {s.requirementId ?? "—"}</p>
                </div>
              ))}
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={addOpen} onOpenChange={setAddOpen} title="Add candidate" description="Adds a consultant profile to your bench.">
        <form onSubmit={handleAdd} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 rounded-lg border p-3">
            <p className="text-sm font-medium">Paste a resume (plain text)</p>
            <p className="text-xs text-muted-foreground">Copy the resume text and paste it here. We fill the simple fields below for you to check — nothing is saved until you press Add candidate.</p>
            <Textarea aria-label="Paste resume text" rows={5} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste resume text here…" />
            <div><Button type="button" variant="outline" disabled={pasteBusy || !pasteText.trim()} onClick={() => void handlePasteResume()}>{pasteBusy ? "Reading…" : "Fill from resume"}</Button></div>
            {pasteError ? (
              <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not read that resume</AlertTitle><AlertDescription>{pasteError}</AlertDescription></Alert>
            ) : null}
          </div>
          {benches.length > 1 ? (<SelectField label="Bench table" labelClassName="sr-only" name="bench" value={benchId || null} placeholder="Select a bench" options={benches.map((b) => ({ value: b.id, label: b.name }))} onValueChange={(v) => setBenchId(v ?? "")} />) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-first-name">First name</Label>
              <Input id="mc-first-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-last-name">Last name</Label>
              <Input id="mc-last-name" value={lastName} onChange={(e) => setLastName(e.target.value)} required />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-title">Title</Label>
              <Input id="mc-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="mc-linkedin">LinkedIn URL (optional)</Label>
            <Input id="mc-linkedin" value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="https://www.linkedin.com/in/…" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-email">Email (optional)</Label>
              <Input id="mc-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-phone">Phone (optional)</Label>
              <Input id="mc-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 …" />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="mc-skills">Skills (comma separated)</Label>
            <Input id="mc-skills" value={skillsCsv} onChange={(e) => setSkillsCsv(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-location">Location</Label>
              <Input id="mc-location" value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-auth">Work authorization</Label>
              <Input id="mc-auth" value={authorization} onChange={(e) => setAuthorization(e.target.value)} placeholder="e.g. H1B" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-rate">Rate ($/hr)</Label>
              <Input id="mc-rate" type="number" min="0" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-exp">Experience (yrs)</Label>
              <Input id="mc-exp" type="number" min="0" value={experience} onChange={(e) => setExperience(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-company">Company</Label>
              <Input id="mc-company" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Availability" labelClassName="sr-only" name="add-availability" value={availability} options={[{ value: "available", label: "Available" }, { value: "on_project", label: "On project" }, { value: "on_hold", label: "On hold" }, { value: "unavailable", label: "Unavailable" }]} onValueChange={(v) => setAvailability(v ?? "available")} />
            <SelectField label="Work mode" name="add-mode" value={workMode} options={[{ value: "remote", label: "Remote" }, { value: "hybrid", label: "Hybrid" }, { value: "onsite", label: "Onsite" }]} onValueChange={(v) => setWorkMode(v ?? "remote")} />
          </div>
          {addError ? (
            <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not add this candidate</AlertTitle><AlertDescription>{addError}</AlertDescription></Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={adding}>{adding ? "Adding…" : "Add candidate"}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={editFor !== null} onOpenChange={(open) => { if (!open) setEditFor(null) }} title="Update candidate" description={editFor?.fullName}>
        <form onSubmit={handleUpdate} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-edit-first-name">First name</Label>
              <Input id="mc-edit-first-name" value={editFirstName} onChange={(e) => setEditFirstName(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-edit-last-name">Last name</Label>
              <Input id="mc-edit-last-name" value={editLastName} onChange={(e) => setEditLastName(e.target.value)} required />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-edit-title">Title</Label>
              <Input id="mc-edit-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="mc-edit-linkedin">LinkedIn URL (optional)</Label>
            <Input id="mc-edit-linkedin" value={editLinkedinUrl} onChange={(e) => setEditLinkedinUrl(e.target.value)} placeholder="https://www.linkedin.com/in/…" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-edit-email">Email (optional)</Label>
              <Input id="mc-edit-email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} placeholder="name@example.com" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-edit-phone">Phone (optional)</Label>
              <Input id="mc-edit-phone" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="+1 …" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-edit-location">Location</Label>
              <Input id="mc-edit-location" value={editLocation} onChange={(e) => setEditLocation(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="mc-edit-rate">Rate ($/hr)</Label>
              <Input id="mc-edit-rate" type="number" min="0" value={editRate} onChange={(e) => setEditRate(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Availability" labelClassName="sr-only" name="edit-availability" value={editAvailability} options={[{ value: "available", label: "Available" }, { value: "on_project", label: "On project" }, { value: "on_hold", label: "On hold" }, { value: "unavailable", label: "Unavailable" }]} onValueChange={(v) => setEditAvailability(v ?? "available")} />
            <SelectField label="Work mode" name="edit-mode" value={editMode} options={[{ value: "remote", label: "Remote" }, { value: "hybrid", label: "Hybrid" }, { value: "onsite", label: "Onsite" }]} onValueChange={(v) => setEditMode(v ?? "remote")} />
          </div>
          {editError ? (
            <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not update this candidate</AlertTitle><AlertDescription>{editError}</AlertDescription></Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit">Save changes</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={hotOpen} onOpenChange={(open) => { setHotOpen(open); if (!open) setHotResult(null) }} title="Migrate from your sheet" description="Upload your workbook once. We classify each tab (bench / submissions / skip) for you to check — nothing imports into the bench by accident.">
        <div className="flex flex-col gap-4">
          <FilePicker accept=".xlsx,.xls,.csv" prompt="Choose a workbook" fileName={hotFileName || undefined} onFile={(f) => void handleHotFile(f)} />
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Or paste consultant text</p>
            <p className="text-xs text-muted-foreground">One consultant per block, separated by a blank line. Each block is read simply and added to the selected bench.</p>
            <Textarea aria-label="Paste consultant text" rows={6} value={hotText} onChange={(e) => setHotText(e.target.value)} placeholder={"Name\nTitle\nSkills: Java, AWS\n\nNext Name\nTitle\nSkills: React"} />
            <div><Button type="button" variant="outline" disabled={hotBusy || !hotText.trim() || !benchId} onClick={() => void handleHotTextImport()}>{hotBusy ? "Working…" : "Import pasted text"}</Button></div>
          </div>
          {hotBusy && hotPlan.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Reading workbook…</p>
          ) : null}
          {hotPlan.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Import plan — check each tab, then import</p>
              <p className="text-xs text-muted-foreground">Bench tabs become consultants. Submission tabs become submission records. Nothing is guessed: unclear tabs are skipped until you choose.</p>
              {hotPlan.map((tab, index) => (
                <div key={tab.name} className="flex flex-wrap items-start gap-2 rounded-md border px-3 py-2">
                  <div className="flex min-w-40 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-medium">{tab.name} · {tab.rowCount} rows</span>
                    <span className="text-xs text-muted-foreground">{tab.reason}</span>
                  </div>
                  <Badge variant={tab.confidence === "high" ? "secondary" : "outline"}>{tab.confidence}</Badge>
                  <SelectField
                    label={`Destination for ${tab.name}`}
                    labelClassName="sr-only"
                    name={`tab-${index}`}
                    className="w-44"
                    value={tab.destination}
                    options={[
                      { value: "bench", label: "Consultants (bench)" },
                      { value: "submissions", label: "Submission records" },
                      { value: "interviews", label: "Interview records" },
                      { value: "skip", label: "Skip" },
                    ]}
                    onValueChange={(v) => setHotPlan((prev) => prev.map((t, i) => i === index ? { ...t, destination: (v as PlannedTab["destination"]) ?? "skip" } : t))}
                  />
                </div>
              ))}
            </div>
          ) : null}
          {hotError ? (
            <Alert variant="destructive"><TriangleAlert /><AlertTitle>Hotlist problem</AlertTitle><AlertDescription>{hotError}</AlertDescription></Alert>
          ) : null}
          {hotResult ? (
            <div className="flex flex-col gap-2">
              {hotResult.allFailed ? (
                <Alert variant="destructive">
                  <TriangleAlert />
                  <AlertTitle>Nothing was imported</AlertTitle>
                  <AlertDescription>
                    {hotResult.failed} {hotResult.failed === 1 ? "entry" : "entries"} could not be read. Fix the entries below and try again — rows already imported stay imported.
                  </AlertDescription>
                </Alert>
              ) : null}
              <div className="flex flex-col gap-1 rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">Import result</p>
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary">{hotResult.imported} imported</Badge>
                    {hotResult.failed > 0 ? <Badge variant="secondary">{hotResult.failed} failed</Badge> : null}
                    <Button type="button" variant="ghost" size="sm" onClick={() => setHotResult(null)}>Dismiss</Button>
                  </div>
                </div>
                {hotResult.details.length > 0 ? (
                  <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                    {hotResult.details.map((detail, index) => (
                      <li key={index} className="text-sm">
                        <span className="font-medium">{detail.label}</span>{" "}
                        <span className="text-muted-foreground">{detail.message}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="button" disabled={hotBusy || hotPlan.length === 0 || !hotBase64} onClick={() => void handlePlanImport()}>{hotBusy ? "Working…" : "Import per plan"}</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen} title="Rename bench table" description="Tables imported from sheets keep their tab name. Rename so benches are tellable apart.">
        <form onSubmit={handleRenameBench} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="bench-rename">Bench name</Label>
            <Input id="bench-rename" value={renameName} onChange={(e) => setRenameName(e.target.value)} required />
          </div>
          {renameError ? (
            <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not rename</AlertTitle><AlertDescription>{renameError}</AlertDescription></Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={renameName.trim().length === 0}>Save name</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={newBenchOpen} onOpenChange={setNewBenchOpen} title="New bench table" description="A named table for your consultants — for example a second bench for another skill or client stack.">
        <form onSubmit={handleCreateBench} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="bench-new">Bench name</Label>
            <Input id="bench-new" value={newBenchName} onChange={(e) => setNewBenchName(e.target.value)} placeholder="e.g. Main bench" required />
          </div>
          {newBenchError ? (
            <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not create the bench</AlertTitle><AlertDescription>{newBenchError}</AlertDescription></Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={newBenchName.trim().length === 0}>Create bench</Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={fieldsOpen} onOpenChange={setFieldsOpen} title="Bench fields" description={selectedBench ? "Columns for " + selectedBench.name + " — label, type and visibility for each field. Changes apply to this bench table only." : undefined}>
        <form onSubmit={handleSaveBenchFields} className="flex flex-col gap-4">
          {fieldRows.map((row, index) => (
            <div key={index} className="flex flex-col gap-2 rounded-md border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Field {index + 1}{row.key ? " · " + row.key : ""}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={fieldRows.length <= 1}
                  onClick={() => setFieldRows((prev) => prev.filter((_, i) => i !== index))}
                >
                  Remove
                </Button>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={"bench-field-label-" + index}>Label</Label>
                <Input
                  id={"bench-field-label-" + index}
                  value={row.label}
                  onChange={(e) => updateFieldRow(index, { label: e.target.value })}
                  placeholder="e.g. Visa"
                  required
                />
              </div>
              <div className="grid items-center gap-3 sm:grid-cols-2">
                <SelectField
                  label="Type"
                  labelClassName="sr-only"
                  name={"bench-field-type-" + index}
                  value={row.type}
                  options={[
                    { value: "text", label: "Text" },
                    { value: "number", label: "Number" },
                    { value: "dropdown", label: "Dropdown" },
                  ]}
                  onValueChange={(v) => updateFieldRow(index, { type: (v as BenchFieldRow["type"]) ?? "text" })}
                />
                <Checkbox label="Hidden" checked={row.hidden} onCheckedChange={(checked) => updateFieldRow(index, { hidden: checked })} />
              </div>
              {row.type === "dropdown" ? (
                <div className="flex flex-col gap-1">
                  <Label htmlFor={"bench-field-options-" + index}>Dropdown options (comma separated)</Label>
                  <Input
                    id={"bench-field-options-" + index}
                    value={row.optionsCsv}
                    onChange={(e) => updateFieldRow(index, { optionsCsv: e.target.value })}
                    placeholder="e.g. H1B, GC, USC"
                  />
                </div>
              ) : null}
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={() => { setFieldRows((prev) => [...prev, blankBenchFieldRow()]); setFieldsError(null) }}
            >
              Add field
            </Button>
          </div>
          {fieldsError ? (
            <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not save the bench fields</AlertTitle><AlertDescription>{fieldsError}</AlertDescription></Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={fieldsSaving}>{fieldsSaving ? "Saving…" : "Save fields"}</Button>
          </div>
        </form>
      </Dialog>

      <ConfirmAlertDialog
        open={deleteFor !== null}
        onOpenChange={(open) => { if (!open) setDeleteFor(null) }}
        title="Delete this candidate?"
        description={deleteFor ? `"${deleteFor.fullName}" will be permanently removed from your bench.` : undefined}
        confirmLabel="Delete"
        confirmVariant="destructive"
        onConfirm={() => void handleDelete()}
      />
    </PageShell>
  )
}

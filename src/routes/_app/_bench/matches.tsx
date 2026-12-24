import { useEffect, useState, type FormEvent } from "react"
import { Link, createFileRoute, useNavigate, useRouter, useRouterState } from "@tanstack/react-router"
import { Sparkles, TriangleAlert, UserSearch } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import { ComboboxField } from "@/components/wrappers/combobox"
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { Skeleton } from "@/components/ui/skeleton"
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
import { toast } from "@/components/wrappers/toast"
import { listCandidatesPage } from "@/features/candidates/functions"
import { findOpenMatchesFn, submitToOpenRequirementFn } from "@/features/marketplace/functions"
import {
  employmentLabel,
  getPublicRequirementFn,
  metaLine,
  modeLabel,
  type RequirementRow,
} from "@/features/public-requirements"
import {
  FilterBar,
  FilterKeyword,
  FilterResetButton,
  PageShell,
  PageSurface,
} from "@/features/shell"
import {
  getRequirementContact,
  RequirementContactBlock,
} from "@/routes/_app/-requirement-contact"
import { formatGaps, formatMatchScore, topReasonFactors } from "./-matches-helpers"

type MatchesSearch = { candidateId: string; requirementId: string; q: string }

const MATCHES_SEARCH: MatchesSearch = { candidateId: "", requirementId: "", q: "" }

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : ""
}

function validateSearch(search: Record<string, unknown>): MatchesSearch {
  return {
    candidateId: text(search.candidateId, 120),
    requirementId: text(search.requirementId, 120),
    q: text(search.q, 200),
  }
}

type ConsultantOption = { id: string; fullName: string; title: string; rateUsd: number | null }
type SubmitTarget = { id: string; title: string; rateUsd: number | null }

export const Route = createFileRoute("/_app/_bench/matches")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const matchesRequest = deps.candidateId
      ? findOpenMatchesFn({ data: { candidateId: deps.candidateId, q: deps.q, limit: 50 } })
          .then((rows) => ({ rows, error: null as string | null }))
          .catch(() => ({ rows: [], error: "Could not load matches right now." as string | null }))
      : Promise.resolve({ rows: [], error: null as string | null })
    const pinnedRequest = deps.requirementId
      ? getPublicRequirementFn({ data: { id: deps.requirementId } })
      : Promise.resolve(null)

    const [candidatePage, matches, pinnedResult] = await Promise.all([
      listCandidatesPage({
        data: { q: "", availability: "all", page: 1, pageSize: 100, sort: "fullName.asc" },
      }),
      matchesRequest,
      pinnedRequest,
    ])

    const consultants: ConsultantOption[] = candidatePage.items.map((row) => ({
      id: row.id,
      fullName: row.fullName,
      title: row.title,
      rateUsd: row.rateUsd,
    }))
    const pinned: RequirementRow | null = pinnedResult?.ok ? pinnedResult.row : null
    // ok:false is a load outage (fn caught its error); ok:true + null row is
    // genuinely gone from the public listing. Keep them distinct in the UI.
    const pinnedError =
      pinnedResult && !pinnedResult.ok ? "Could not load this job right now." : null
    return { consultants, matches: matches.rows, matchesError: matches.error, pinned, pinnedError }
  },
  component: MatchesPage,
})

function MatchesPage() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const router = useRouter()
  const isLoading = useRouterState({ select: (state) => state.isLoading })

  const [q, setQ] = useState(search.q)
  const selected = data.consultants.find((row) => row.id === search.candidateId) ?? null

  function go(next: MatchesSearch) {
    void navigate({ to: "/matches", search: next })
  }

  function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    go({ ...search, q })
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if (q !== search.q) go({ ...search, q })
    }, 500)
    return () => clearTimeout(timer)
    // go changes identity every render; the timeout only reacts to q/search changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, search])

  const [submitFor, setSubmitFor] = useState<SubmitTarget | null>(null)
  const [submitRate, setSubmitRate] = useState("")
  const [submitNote, setSubmitNote] = useState("")
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitCode, setSubmitCode] = useState<string | null>(null)
  const [overrideReason, setOverrideReason] = useState("")
  const [submitting, setSubmitting] = useState(false)

  function openSubmit(target: SubmitTarget) {
    setSubmitFor(target)
    setSubmitRate(target.rateUsd != null ? String(target.rateUsd) : selected?.rateUsd != null ? String(selected.rateUsd) : "")
    setSubmitNote("")
    setSubmitError(null)
    setSubmitCode(null)
    setOverrideReason("")
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!submitFor || !selected) return
    const rate = submitRate ? Math.round(Number(submitRate)) : null
    if (rate !== null && rate <= 0) {
      setSubmitCode("rate_required")
      setSubmitError("Enter the agreed rate before submitting.")
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const result = await submitToOpenRequirementFn({
        data: {
          candidateId: selected.id,
          requirementId: submitFor.id,
          rateUsd: rate ?? undefined,
          note: submitNote.trim() || undefined,
          holdOverrideReason:
            submitCode === "hold" && overrideReason.trim() ? overrideReason.trim() : undefined,
        },
      })
      if (result.ok) {
        toast.success("Consultant submitted")
        setSubmitFor(null)
        await navigate({
          to: "/submissions",
          search: { q: "", status: "all", chain: "all", month: "all", recruiterId: "all", page: 1, pageSize: 20 },
        })
      } else {
        setSubmitCode(result.code)
        setSubmitError(result.message)
        toast.error(result.message)
      }
    } catch {
      setSubmitCode("unknown")
      setSubmitError("Could not submit right now. Try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <PageShell
      title="Matches"
      description="Rank other teams' open jobs for one of your consultants, then submit."
    >
      {search.requirementId ? (
        <PageSurface label="Job you opened">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            {data.pinnedError ? (
              <Alert variant="destructive" className="w-full">
                <TriangleAlert />
                <AlertTitle>Could not load this job</AlertTitle>
                <AlertDescription>
                  <span className="block">{data.pinnedError}</span>
                  <Button type="button" variant="outline" className="mt-3" onClick={() => void router.invalidate()}>
                    Retry
                  </Button>
                </AlertDescription>
              </Alert>
            ) : data.pinned ? (
              <>
                <div className="min-w-0">
                  <p className="font-medium">{data.pinned.title}</p>
                  <p className="text-sm text-muted-foreground">{metaLine(data.pinned)}</p>
                  <RequirementContactBlock
                    contact={getRequirementContact(data.pinned.postedBy, data.pinned.postedByCompany)}
                    variant="inline"
                  />
                </div>
                <Button type="button" onClick={() => openSubmit(data.pinned!)} disabled={!selected}>
                  Submit
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                This requirement is no longer in the public listing.
              </p>
            )}
          </div>
        </PageSurface>
      ) : null}

      <PageSurface label="Open matches">
        {data.consultants.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia><UserSearch /></EmptyMedia>
              <EmptyTitle>Add a consultant first</EmptyTitle>
              <EmptyDescription>Matches are ranked for one consultant on your bench.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild>
                <Link to="/my-candidates" search={{ q: "", availability: "all", page: 1, pageSize: 20, sort: "position.asc" }}>
                  Go to My Candidates
                </Link>
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <FilterBar onSubmit={handleApply}>
              <ComboboxField
                label="Consultant"
                labelClassName="sr-only"
                name="candidateId"
                className="w-full sm:w-64"
                value={search.candidateId || null}
                placeholder="Pick a consultant"
                options={data.consultants.map((row) => ({ value: row.id, label: row.fullName }))}
                onValueChange={(value) => go({ ...search, candidateId: value ?? "" })}
              />
              <FilterKeyword id="matches-q" label="Keyword" value={q} onChange={setQ} placeholder="e.g. java" />
              {search.candidateId || search.q || search.requirementId ? (
                <FilterResetButton
                  onClick={() => {
                    setQ("")
                    go(MATCHES_SEARCH)
                  }}
                />
              ) : null}
            </FilterBar>

            {!search.candidateId ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia><Sparkles /></EmptyMedia>
                  <EmptyTitle>Pick a consultant to rank open jobs</EmptyTitle>
                  <EmptyDescription>Every match is scored against one consultant's skills, visa, location and rate.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : data.matchesError ? (
              <div className="p-4">
                <Alert variant="destructive">
                  <TriangleAlert />
                  <AlertTitle>Could not load matches</AlertTitle>
                  <AlertDescription>
                    <span className="block">{data.matchesError}</span>
                    <Button type="button" variant="outline" className="mt-3" onClick={() => void router.invalidate()}>
                      Retry
                    </Button>
                  </AlertDescription>
                </Alert>
              </div>
            ) : isLoading ? (
              <div className="flex flex-col gap-2 p-4">
                {[0, 1, 2, 3].map((row) => (
                  <Skeleton key={row} className="h-10 w-full" />
                ))}
              </div>
            ) : data.matches.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No open jobs from other teams match right now</EmptyTitle>
                  <EmptyDescription>Try a broader keyword or check back when more teams publish.</EmptyDescription>
                </EmptyHeader>
                {search.q ? (
                  <EmptyContent>
                    <Button type="button" variant="outline" onClick={() => { setQ(""); go({ ...search, q: "" }) }}>
                      Clear keyword
                    </Button>
                  </EmptyContent>
                ) : null}
              </Empty>
            ) : (
              <>
                <div className="flex flex-col gap-3 p-4 sm:hidden">
                  {data.matches.map((row) => (
                    <div
                      key={row.id}
                      className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 font-medium">{row.title}</span>
                        {row.match ? (
                          <Badge variant="secondary">{formatMatchScore(row.match.score)}</Badge>
                        ) : null}
                      </div>
                      {row.match && topReasonFactors(row.match.reasons).length ? (
                        <p className="text-xs text-muted-foreground">
                          {topReasonFactors(row.match.reasons).join(" · ")}
                        </p>
                      ) : null}
                      {row.match?.reasons.length ? (
                        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                          {row.match.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      ) : null}
                      {row.match?.gaps.length ? (
                        <p className="text-xs text-muted-foreground">
                          <span className="font-medium">Missing:</span> {formatGaps(row.match.gaps).join(" · ")}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                        <span>{row.location ?? "—"}</span>
                        <Badge variant="secondary">{employmentLabel(row.employmentType)}</Badge>
                        <span>{modeLabel(row.workMode) ?? "—"}</span>
                        <span>{row.rateUsd ? "$" + row.rateUsd + "/hr" : "—"}</span>
                        {row.expiresAt ? <span>Expires {row.expiresAt.slice(0, 10)}</span> : null}
                      </div>
                      <div className="flex justify-end">
                        <Button type="button" size="sm" onClick={() => openSubmit(row)}>Submit</Button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden sm:block">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Title</TableHead>
                      <TableHead>Location</TableHead>
                      <TableHead>Contract</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead>Rate</TableHead>
                      <TableHead>Expires</TableHead>
                      <TableHead>Score</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.matches.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="max-w-md">
                          <p className="font-medium">{row.title}</p>
                          {row.match?.reasons.length ? (
                            <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
                              {row.match.reasons.map((reason) => (
                                <li key={reason}>{reason}</li>
                              ))}
                            </ul>
                          ) : null}
                          {row.match?.gaps.length ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              <span className="font-medium">Missing:</span> {formatGaps(row.match.gaps).join(" \u00b7 ")}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>{row.location ?? "\u2014"}</TableCell>
                        <TableCell><Badge variant="secondary">{employmentLabel(row.employmentType)}</Badge></TableCell>
                        <TableCell>{modeLabel(row.workMode) ?? "\u2014"}</TableCell>
                        <TableCell>{row.rateUsd ? "$" + row.rateUsd + "/hr" : "\u2014"}</TableCell>
                        <TableCell>{row.expiresAt ? row.expiresAt.slice(0, 10) : "\u2014"}</TableCell>
                        <TableCell>
                          {row.match ? (
                            <div className="flex flex-col items-start gap-1">
                              <Badge variant="secondary">{formatMatchScore(row.match.score)}</Badge>
                              {topReasonFactors(row.match.reasons).length ? (
                                <p className="text-xs text-muted-foreground">
                                  {topReasonFactors(row.match.reasons).join(" \u00b7 ")}
                                </p>
                              ) : null}
                            </div>
                          ) : "\u2014"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button type="button" size="sm" onClick={() => openSubmit(row)}>Submit</Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
                </div>
              </>
            )}
          </>
        )}
      </PageSurface>

      <Dialog
        open={submitFor !== null}
        onOpenChange={(open) => { if (!open) setSubmitFor(null) }}
        title="Submit consultant"
        description={submitFor ? submitFor.title : undefined}
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">Consultant</dt>
              <dd className="font-medium">{selected?.fullName ?? "\u2014"}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">Job</dt>
              <dd className="font-medium">{submitFor?.title ?? "\u2014"}</dd>
            </div>
          </dl>
          <div className="flex flex-col gap-1">
            <Label htmlFor="matches-rate">Agreed rate ($/hr)</Label>
            <Input id="matches-rate" type="number" min="1" value={submitRate} onChange={(event) => setSubmitRate(event.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="matches-note">Note</Label>
            <Textarea id="matches-note" rows={3} value={submitNote} onChange={(event) => setSubmitNote(event.target.value)} />
          </div>
          {submitCode === "hold" ? (
            <div className="flex flex-col gap-1">
              <Label htmlFor="matches-override">Hold override reason</Label>
              <Input id="matches-override" value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} required />
            </div>
          ) : null}
          {submitError ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not submit</AlertTitle>
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={submitting || (submitCode === "hold" && !overrideReason.trim())}>
              {submitting ? <Spinner data-icon="inline-start" /> : null}
              {submitting ? "Submitting..." : "Submit consultant"}
            </Button>
          </div>
        </form>
      </Dialog>
    </PageShell>
  )
}

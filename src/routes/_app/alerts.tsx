import { useState, type FormEvent } from "react"
import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { Bell, BellRing, Copy, Pause, Pencil, Play, Trash2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/wrappers/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Button } from "@/components/wrappers/button"
import { ConfirmAlertDialog } from "@/components/wrappers/alert-dialog"
import { Dialog } from "@/components/wrappers/dialog"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { SelectField } from "@/components/wrappers/select"
import { toast } from "@/components/wrappers/toast"
import {
  createAlert,
  deleteAlert,
  listAlerts,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  previewAlert,
  setAllAlertsActive,
  setAlertActive,
  updateAlert,
} from "@/features/alerts/functions"
import { nextDuplicateName, sortAlerts, type AlertSortKey } from "./-alerts-helpers"
import { PageShell, PageSurface } from "@/features/shell"

export const Route = createFileRoute("/_app/alerts")({
  loader: async () => {
    const [alerts, notifications] = await Promise.all([
      listAlerts({ data: {} }),
      listNotifications({ data: { limit: 50 } }),
    ])
    return {
      alerts,
      notifications: notifications.items,
      notificationsNextCursor: notifications.nextCursor,
    }
  },
  component: AlertsPage,
})

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

const FILTER_LABELS: Record<string, string> = {
  workMode: "Work mode",
  employmentType: "Type",
  state: "State",
  city: "City",
  visa: "Work authorization",
  experienceMin: "Min experience",
  rateMin: "Min rate",
}

function filterSummary(filters: Record<string, string | number | boolean>): string {
  const parts = Object.entries(filters)
    .filter(([key, value]) => key !== "email" && value !== "" && value !== "any")
    .map(([key, value]) => `${FILTER_LABELS[key] ?? key}: ${String(value)}`)
  return parts.length > 0 ? parts.join(" · ") : "No filters"
}

type AlertPreview = {
  matchedCount: number
  evaluatedCount: number
  items: Array<{ id: string; title: string; location: string | null }>
}

function PreviewResult({ preview }: { preview: AlertPreview }) {
  return (
    <div className="flex flex-col gap-1">
      {preview.matchedCount > 0 ? (
        <>
          <p className="text-sm font-medium">
            {preview.matchedCount} current match{preview.matchedCount === 1 ? "" : "es"}
          </p>
          <ul className="flex flex-col gap-1">
            {preview.items.slice(0, 3).map((item) => (
              <li key={item.id} className="text-sm">
                <Link
                  to="/jobs/$slug"
                  params={{ slug: item.id }}
                  className="hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {item.title}
                </Link>
                {item.location ? (
                  <span className="text-muted-foreground"> — {item.location}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          No current matches — new requirements will still be checked
        </p>
      )}
    </div>
  )
}

function AlertsPage() {
  const { alerts, notifications: initialNotifications, notificationsNextCursor } =
    Route.useLoaderData()
  const router = useRouter()
  const [name, setName] = useState("")
  const [query, setQuery] = useState("")
  const [workMode, setWorkMode] = useState("any")
  const [employmentType, setEmploymentType] = useState("any")
  const [stateCode, setStateCode] = useState("")
  const [city, setCity] = useState("")
  const [visa, setVisa] = useState("")
  const [minExperience, setMinExperience] = useState("")
  const [minRate, setMinRate] = useState("")
  const [busy, setBusy] = useState(false)
  const [markingAllRead, setMarkingAllRead] = useState(false)
  const [notifications, setNotifications] = useState(initialNotifications)
  const [nextCursor, setNextCursor] = useState(notificationsNextCursor)
  const [loadingMore, setLoadingMore] = useState(false)
  const [preview, setPreview] = useState<AlertPreview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [deleteFor, setDeleteFor] = useState<{ id: string; name: string } | null>(null)
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null)
  const [editFor, setEditFor] = useState<{ id: string } | null>(null)
  const [editName, setEditName] = useState("")
  const [editQuery, setEditQuery] = useState("")
  const [editWorkMode, setEditWorkMode] = useState("any")
  const [editEmploymentType, setEditEmploymentType] = useState("any")
  const [editStateCode, setEditStateCode] = useState("")
  const [editCity, setEditCity] = useState("")
  const [editVisa, setEditVisa] = useState("")
  const [editMinExperience, setEditMinExperience] = useState("")
  const [editMinRate, setEditMinRate] = useState("")
  const [editSaving, setEditSaving] = useState(false)
  const [editPreview, setEditPreview] = useState<AlertPreview | null>(null)
  const [editPreviewing, setEditPreviewing] = useState(false)
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused">("all")
  const [sortBy, setSortBy] = useState<AlertSortKey>("newest")
  const [emailMe, setEmailMe] = useState(true)
  const [editEmailMe, setEditEmailMe] = useState(true)
  const [bulkActiveFor, setBulkActiveFor] = useState<boolean | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)

  async function refresh() {
    await router.invalidate()
  }

  function buildFilters(
    nextWorkMode: string,
    nextEmploymentType: string,
    nextStateCode: string,
    nextVisa: string,
    nextExperienceMin: string,
    nextRateMin: string,
    nextCity: string,
    emailOff: boolean,
  ) {
    const filters: {
      workMode?: "remote" | "onsite" | "hybrid"
      employmentType?: "c2c" | "w2" | "c2h" | "fulltime"
      state?: string
      city?: string
      email?: string
      visa?: string
      experienceMin?: number
      rateMin?: number
    } = {}
    if (nextWorkMode !== "any")
      filters.workMode = nextWorkMode as "remote" | "onsite" | "hybrid"
    if (nextEmploymentType !== "any") {
      filters.employmentType = nextEmploymentType as "c2c" | "w2" | "c2h" | "fulltime"
    }
    if (nextStateCode.trim()) filters.state = nextStateCode.trim()
    if (nextCity.trim() && nextCity.trim().toLowerCase() !== "any") {
      filters.city = nextCity.trim()
    }
    if (emailOff) filters.email = "off"
    if (nextVisa.trim()) filters.visa = nextVisa.trim()
    if (nextExperienceMin.trim()) {
      const experienceMin = Number.parseInt(nextExperienceMin, 10)
      if (Number.isFinite(experienceMin) && experienceMin >= 0) {
        filters.experienceMin = experienceMin
      }
    }
    if (nextRateMin.trim()) {
      const rateMin = Number.parseInt(nextRateMin, 10)
      if (Number.isFinite(rateMin) && rateMin >= 0) {
        filters.rateMin = rateMin
      }
    }
    return filters
  }

  function currentFilters() {
    return buildFilters(
      workMode,
      employmentType,
      stateCode,
      visa,
      minExperience,
      minRate,
      city,
      !emailMe,
    )
  }

  function editFilters() {
    return buildFilters(
      editWorkMode,
      editEmploymentType,
      editStateCode,
      editVisa,
      editMinExperience,
      editMinRate,
      editCity,
      !editEmailMe,
    )
  }

  function closeEdit() {
    setEditFor(null)
    setEditPreview(null)
  }

  function openEdit(alert: (typeof alerts)[number]) {
    setEditPreview(null)
    setEditFor({ id: alert.id })
    setEditName(alert.name)
    setEditQuery(alert.query)
    setEditWorkMode(
      alert.filters.workMode === "remote" ||
        alert.filters.workMode === "onsite" ||
        alert.filters.workMode === "hybrid"
        ? alert.filters.workMode
        : "any",
    )
    setEditEmploymentType(
      alert.filters.employmentType === "c2c" ||
        alert.filters.employmentType === "w2" ||
        alert.filters.employmentType === "c2h" ||
        alert.filters.employmentType === "fulltime"
        ? alert.filters.employmentType
        : "any",
    )
    setEditStateCode(
      typeof alert.filters.state === "string" ? alert.filters.state : "",
    )
    setEditCity(typeof alert.filters.city === "string" ? alert.filters.city : "")
    setEditEmailMe(alert.filters.email !== "off")
    setEditVisa(typeof alert.filters.visa === "string" ? alert.filters.visa : "")
    setEditMinExperience(
      typeof alert.filters.experienceMin === "number"
        ? String(alert.filters.experienceMin)
        : "",
    )
    setEditMinRate(
      typeof alert.filters.rateMin === "number" ? String(alert.filters.rateMin) : "",
    )
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editFor) return
    setEditSaving(true)
    try {
      await updateAlert({
        data: {
          id: editFor.id,
          name: editName.trim(),
          query: editQuery.trim(),
          filters: editFilters(),
        },
      })
      toast.success("Alert updated")
      closeEdit()
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the alert")
    } finally {
      setEditSaving(false)
    }
  }

  async function handleEditPreview() {
    setEditPreviewing(true)
    try {
      const result = await previewAlert({
        data: { query: editQuery.trim(), filters: editFilters() },
      })
      setEditPreview(result)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not preview matches")
    } finally {
      setEditPreviewing(false)
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      await createAlert({
        data: { name: name.trim(), query: query.trim(), filters: currentFilters() },
      })
      toast.success("Alert created — matching requirements will notify you here")
      setName("")
      setQuery("")
      setStateCode("")
      setCity("")
      setEmailMe(true)
      setVisa("")
      setMinExperience("")
      setMinRate("")
      setPreview(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create the alert")
    } finally {
      setBusy(false)
    }
  }

  async function handlePreview() {
    setPreviewing(true)
    try {
      const result = await previewAlert({
        data: { query: query.trim(), filters: currentFilters() },
      })
      setPreview(result)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not preview matches")
    } finally {
      setPreviewing(false)
    }
  }

  async function handleSetActive(id: string, active: boolean) {
    try {
      await setAlertActive({ data: { id, active } })
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the alert")
    }
  }

  async function handleSetAllActive() {
    const target = bulkActiveFor
    if (target === null || bulkBusy) return
    setBulkBusy(true)
    try {
      const { updated } = await setAllAlertsActive({ data: { active: target } })
      toast.success(
        target
          ? `${updated} alert${updated === 1 ? "" : "s"} resumed`
          : `${updated} alert${updated === 1 ? "" : "s"} paused`,
      )
      setBulkActiveFor(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update alerts")
    } finally {
      setBulkBusy(false)
    }
  }

  async function handleDelete() {
    if (!deleteFor) return
    try {
      await deleteAlert({ data: { id: deleteFor.id } })
      toast.success("Alert deleted")
      setDeleteFor(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete the alert")
    }
  }

  async function handleDuplicate(alert: (typeof alerts)[number]) {
    const name = nextDuplicateName(
      alerts.map((existing) => existing.name),
      alert.name,
    )
    setDuplicatingId(alert.id)
    try {
      const filters = buildFilters(
        typeof alert.filters.workMode === "string" ? alert.filters.workMode : "any",
        typeof alert.filters.employmentType === "string"
          ? alert.filters.employmentType
          : "any",
        typeof alert.filters.state === "string" ? alert.filters.state : "",
        typeof alert.filters.visa === "string" ? alert.filters.visa : "",
        typeof alert.filters.experienceMin === "number"
          ? String(alert.filters.experienceMin)
          : "",
        typeof alert.filters.rateMin === "number" ? String(alert.filters.rateMin) : "",
        typeof alert.filters.city === "string" ? alert.filters.city : "",
        alert.filters.email === "off",
      )
      await createAlert({ data: { name, query: alert.query, filters } })
      toast.success(`Alert duplicated as '${name}' (active)`)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not duplicate the alert")
    } finally {
      setDuplicatingId(null)
    }
  }

  async function handleMarkRead(id: string) {
    try {
      const updated = await markNotificationRead({ data: { notificationId: id } })
      setNotifications((prev) =>
        prev.map((notification) =>
          notification.id === updated.id ? updated : notification,
        ),
      )
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not mark as read")
    }
  }

  async function handleMarkAllRead() {
    setMarkingAllRead(true)
    try {
      const { count } = await markAllNotificationsRead({ data: {} })
      const readAt = new Date().toISOString()
      setNotifications((prev) =>
        prev.map((notification) =>
          notification.readAt ? notification : { ...notification, readAt },
        ),
      )
      toast.success(
        count > 0
          ? `${count} notification${count === 1 ? "" : "s"} marked as read`
          : "All notifications marked as read",
      )
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not mark all as read")
    } finally {
      setMarkingAllRead(false)
    }
  }

  async function handleLoadMore() {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await listNotifications({
        data: { limit: 50, cursor: nextCursor },
      })
      setNotifications((prev) => {
        const seen = new Set(prev.map((notification) => notification.id))
        return [
          ...prev,
          ...page.items.filter((item) => !seen.has(item.id)),
        ]
      })
      setNextCursor(page.nextCursor)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not load more notifications",
      )
    } finally {
      setLoadingMore(false)
    }
  }

  const unreadCount = notifications.filter((n) => !n.readAt).length

  const activeCount = alerts.filter((alert) => alert.active).length
  const pausedCount = alerts.length - activeCount
  const visibleAlerts =
    statusFilter === "all"
      ? alerts
      : alerts.filter((alert) =>
          statusFilter === "active" ? alert.active : !alert.active,
        )
  const displayedAlerts = sortAlerts(visibleAlerts, sortBy)

  const statusFilterControl = (
    <div
      role="group"
      aria-label="Filter alerts by status"
      className="flex flex-wrap gap-2"
    >
      <Button
        type="button"
        size="sm"
        variant={statusFilter === "all" ? "default" : "outline"}
        aria-pressed={statusFilter === "all"}
        onClick={() => setStatusFilter("all")}
      >
        All ({alerts.length})
      </Button>
      <Button
        type="button"
        size="sm"
        variant={statusFilter === "active" ? "default" : "outline"}
        aria-pressed={statusFilter === "active"}
        onClick={() => setStatusFilter("active")}
      >
        Active ({activeCount})
      </Button>
      <Button
        type="button"
        size="sm"
        variant={statusFilter === "paused" ? "default" : "outline"}
        aria-pressed={statusFilter === "paused"}
        onClick={() => setStatusFilter("paused")}
      >
        Paused ({pausedCount})
      </Button>
    </div>
  )

  return (
    <PageShell
      title="Alerts"
      description="Saved searches that watch new requirements for you. When a matching requirement is posted, you get a notification here — no need to refresh the board all day."
    >
      <PageSurface label="New alert" className="flex flex-col gap-4 p-4">
        <form onSubmit={(event) => void handleCreate(event)} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex min-w-52 flex-1 flex-col gap-1">
              <Label htmlFor="alert-name">Alert name</Label>
              <Input
                id="alert-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder='e.g. Remote Java, TX'
                required
              />
            </div>
            <div className="flex min-w-64 flex-2 flex-col gap-1">
              <Label htmlFor="alert-query">Keywords</Label>
              <Input
                id="alert-query"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Skills or words all requirements must mention (optional)"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              label="Work mode"
              name="alert-work-mode"
              className="w-44"
              value={workMode}
              options={[
                { value: "any", label: "Any" },
                { value: "remote", label: "Remote" },
                { value: "hybrid", label: "Hybrid" },
                { value: "onsite", label: "Onsite" },
              ]}
              onValueChange={(value) => setWorkMode(value ?? "any")}
            />
            <SelectField
              label="Type"
              name="alert-employment-type"
              className="w-44"
              value={employmentType}
              options={[
                { value: "any", label: "Any" },
                { value: "c2c", label: "C2C" },
                { value: "w2", label: "W2" },
                { value: "c2h", label: "C2H" },
                { value: "fulltime", label: "Full-time" },
              ]}
              onValueChange={(value) => setEmploymentType(value ?? "any")}
            />
            <div className="flex w-36 flex-col gap-1">
              <Label htmlFor="alert-state">State</Label>
              <Input
                id="alert-state"
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
                placeholder="Any (e.g. TX)"
              />
            </div>
            <div className="flex w-36 flex-col gap-1">
              <Label htmlFor="alert-city">City</Label>
              <Input
                id="alert-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Any (e.g. Austin)"
              />
            </div>
            <div className="flex w-44 flex-col gap-1">
              <Label htmlFor="alert-visa">Work authorization</Label>
              <Input
                id="alert-visa"
                value={visa}
                onChange={(e) => setVisa(e.target.value)}
                placeholder="Any (e.g. H1B, GC, USC)"
              />
            </div>
            <div className="flex w-32 flex-col gap-1">
              <Label htmlFor="alert-experience-min">Min experience (yrs)</Label>
              <Input
                id="alert-experience-min"
                type="number"
                min={0}
                value={minExperience}
                onChange={(e) => setMinExperience(e.target.value)}
                placeholder="Any"
              />
            </div>
            <div className="flex w-32 flex-col gap-1">
              <Label htmlFor="alert-rate-min">Min rate ($/hr)</Label>
              <Input
                id="alert-rate-min"
                type="number"
                min={0}
                value={minRate}
                onChange={(e) => setMinRate(e.target.value)}
                placeholder="Any"
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={previewing || busy}
              onClick={() => void handlePreview()}
            >
              {previewing ? "Previewing…" : "Preview matches"}
            </Button>
            <Button type="submit" disabled={busy || previewing || !name.trim()}>
              <Bell data-icon="inline-start" />
              {busy ? "Creating…" : "Create alert"}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              label="Email me when this matches"
              checked={emailMe}
              onCheckedChange={setEmailMe}
            />
            <span className="text-sm">Email me when this matches</span>
          </div>
        </form>
        {preview ? <PreviewResult preview={preview} /> : null}
      </PageSurface>

      <PageSurface label="My alerts" className="flex flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold">My alerts</h2>
        {alerts.length > 0 ? (
          <div className="flex flex-wrap items-end gap-3">
            {statusFilterControl}
            <SelectField
              label="Sort by"
              name="alert-sort"
              className="w-44"
              value={sortBy}
              options={[
                { value: "newest", label: "Newest" },
                { value: "mostMatches", label: "Most matches" },
                { value: "name", label: "Name A–Z" },
              ]}
              onValueChange={(value) =>
                setSortBy(
                  value === "mostMatches" || value === "name" ? value : "newest",
                )
              }
            />
            {activeCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={bulkBusy}
                onClick={() => setBulkActiveFor(false)}
              >
                <Pause data-icon="inline-start" />
                Pause all
              </Button>
            ) : null}
            {pausedCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={bulkBusy}
                onClick={() => setBulkActiveFor(true)}
              >
                <Play data-icon="inline-start" />
                Resume all
              </Button>
            ) : null}
          </div>
        ) : null}
        {alerts.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No alerts yet</EmptyTitle>
              <EmptyDescription>
                Create your first alert above — for example “Remote Java” — and matching
                requirements will show up under Notifications.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : visibleAlerts.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                {statusFilter === "active" ? "No active alerts" : "No paused alerts"}
              </EmptyTitle>
              <EmptyDescription>
                {statusFilter === "active"
                  ? "All of your alerts are paused. Show all alerts to resume one."
                  : "Every alert is active. Pause an alert and it will show up here."}
              </EmptyDescription>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStatusFilter("all")}
              >
                Show all alerts
              </Button>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col divide-y">
            {displayedAlerts.map((alert) => (
              <li key={alert.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    <span className="min-w-0">{alert.name}</span>
                    {alert.filters.email === "off" ? (
                      <Badge variant="outline">No email</Badge>
                    ) : null}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {[alert.query ? `Keywords: ${alert.query}` : null, filterSummary(alert.filters)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {alert.matchCount > 0
                      ? `${alert.matchCount} match${alert.matchCount === 1 ? "" : "es"}${alert.lastNotifiedAt ? ` · last matched ${dateTime.format(new Date(alert.lastNotifiedAt))}` : ""}`
                      : "No matches yet"}
                  </span>
                </span>
                <Badge variant={alert.active ? "secondary" : "outline"}>
                  {alert.active ? "Active" : "Paused"}
                </Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openEdit(alert)}
                >
                  <Pencil data-icon="inline-start" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleSetActive(alert.id, !alert.active)}
                >
                  {alert.active ? (
                    <Pause data-icon="inline-start" />
                  ) : (
                    <Play data-icon="inline-start" />
                  )}
                  {alert.active ? "Pause" : "Resume"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={duplicatingId === alert.id}
                  onClick={() => void handleDuplicate(alert)}
                >
                  <Copy data-icon="inline-start" />
                  {duplicatingId === alert.id ? "Duplicating…" : "Duplicate"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleteFor({ id: alert.id, name: alert.name })}
                >
                  <Trash2 data-icon="inline-start" />
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PageSurface>

      <PageSurface label="Notifications" className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">Notifications</h2>
          {unreadCount > 0 ? <Badge variant="secondary">{unreadCount} unread</Badge> : null}
          {unreadCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="ml-auto"
              disabled={markingAllRead}
              onClick={() => void handleMarkAllRead()}
            >
              {markingAllRead ? "Marking…" : "Mark all read"}
            </Button>
          ) : null}
        </div>
        {notifications.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No notifications yet</EmptyTitle>
              <EmptyDescription>
                When a requirement matches one of your alerts, it lands here with a link to the
                requirement.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col divide-y">
            {notifications.map((notification) => (
              <li key={notification.id} className="flex flex-wrap items-center gap-3 py-3">
                <BellRing
                  data-icon="inline-start"
                  className={notification.readAt ? "text-muted-foreground" : "text-primary"}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={
                      "block" + (notification.readAt ? "" : " font-medium")
                    }
                  >
                    {notification.requirementId ? (
                      <Link
                        to="/jobs/$slug"
                        params={{ slug: notification.requirementId }}
                        className="hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={() => {
                          if (!notification.readAt) {
                            void markNotificationRead({
                              data: { notificationId: notification.id },
                            }).catch(() => {})
                          }
                        }}
                      >
                        {notification.title}
                      </Link>
                    ) : (
                      notification.title
                    )}
                  </span>
                  {notification.body ? (
                    <span className="block text-sm text-muted-foreground">{notification.body}</span>
                  ) : null}
                  <span className="block text-xs text-muted-foreground">
                    {dateTime.format(new Date(notification.createdAt))}
                  </span>
                </span>
                {notification.readAt ? (
                  <Badge variant="outline">Read</Badge>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleMarkRead(notification.id)}
                  >
                    Mark read
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {nextCursor ? (
          <div className="flex justify-center">
            <Button
              type="button"
              variant="outline"
              className="h-9"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </Button>
          </div>
        ) : null}
      </PageSurface>

      <Dialog
        open={editFor !== null}
        onOpenChange={(open) => {
          if (!open) closeEdit()
        }}
        title="Edit alert"
        description="Update the name, keywords and filters this alert watches for."
      >
        <form
          onSubmit={(event) => void handleSaveEdit(event)}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="edit-alert-name">Alert name</Label>
            <Input
              id="edit-alert-name"
              value={editName}
              onChange={(e) => {
                setEditName(e.target.value)
                setEditPreview(null)
              }}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="edit-alert-query">Keywords</Label>
            <Input
              id="edit-alert-query"
              value={editQuery}
              onChange={(e) => {
                setEditQuery(e.target.value)
                setEditPreview(null)
              }}
              placeholder="Skills or words all requirements must mention (optional)"
            />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              label="Work mode"
              name="edit-alert-work-mode"
              className="w-44"
              value={editWorkMode}
              options={[
                { value: "any", label: "Any" },
                { value: "remote", label: "Remote" },
                { value: "hybrid", label: "Hybrid" },
                { value: "onsite", label: "Onsite" },
              ]}
              onValueChange={(value) => {
                setEditWorkMode(value ?? "any")
                setEditPreview(null)
              }}
            />
            <SelectField
              label="Type"
              name="edit-alert-employment-type"
              className="w-44"
              value={editEmploymentType}
              options={[
                { value: "any", label: "Any" },
                { value: "c2c", label: "C2C" },
                { value: "w2", label: "W2" },
                { value: "c2h", label: "C2H" },
                { value: "fulltime", label: "Full-time" },
              ]}
              onValueChange={(value) => {
                setEditEmploymentType(value ?? "any")
                setEditPreview(null)
              }}
            />
            <div className="flex w-36 flex-col gap-1">
              <Label htmlFor="edit-alert-state">State</Label>
              <Input
                id="edit-alert-state"
                value={editStateCode}
                onChange={(e) => {
                  setEditStateCode(e.target.value)
                  setEditPreview(null)
                }}
                placeholder="Any (e.g. TX)"
              />
            </div>
            <div className="flex w-36 flex-col gap-1">
              <Label htmlFor="edit-alert-city">City</Label>
              <Input
                id="edit-alert-city"
                value={editCity}
                onChange={(e) => {
                  setEditCity(e.target.value)
                  setEditPreview(null)
                }}
                placeholder="Any (e.g. Austin)"
              />
            </div>
            <div className="flex w-44 flex-col gap-1">
              <Label htmlFor="edit-alert-visa">Work authorization</Label>
              <Input
                id="edit-alert-visa"
                value={editVisa}
                onChange={(e) => {
                  setEditVisa(e.target.value)
                  setEditPreview(null)
                }}
                placeholder="Any (e.g. H1B, GC, USC)"
              />
            </div>
            <div className="flex w-32 flex-col gap-1">
              <Label htmlFor="edit-alert-experience-min">
                Min experience (yrs)
              </Label>
              <Input
                id="edit-alert-experience-min"
                type="number"
                min={0}
                value={editMinExperience}
                onChange={(e) => {
                  setEditMinExperience(e.target.value)
                  setEditPreview(null)
                }}
                placeholder="Any"
              />
            </div>
            <div className="flex w-32 flex-col gap-1">
              <Label htmlFor="edit-alert-rate-min">Min rate ($/hr)</Label>
              <Input
                id="edit-alert-rate-min"
                type="number"
                min={0}
                value={editMinRate}
                onChange={(e) => {
                  setEditMinRate(e.target.value)
                  setEditPreview(null)
                }}
                placeholder="Any"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              label="Email me when this matches"
              checked={editEmailMe}
              onCheckedChange={(checked) => {
                setEditEmailMe(checked)
                setEditPreview(null)
              }}
            />
            <span className="text-sm">Email me when this matches</span>
          </div>
          {editPreview ? <PreviewResult preview={editPreview} /> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={closeEdit}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={editPreviewing || editSaving}
              onClick={() => void handleEditPreview()}
            >
              {editPreviewing ? "Previewing…" : "Preview matches"}
            </Button>
            <Button
              type="submit"
              disabled={editSaving || editPreviewing || !editName.trim()}
            >
              {editSaving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmAlertDialog
        open={deleteFor !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteFor(null)
        }}
        title="Delete this alert?"
        description={
          deleteFor
            ? `"${deleteFor.name}" will stop watching new requirements. Existing notifications are kept.`
            : undefined
        }
        confirmLabel="Delete"
        confirmVariant="destructive"
        onConfirm={() => void handleDelete()}
      />
      <ConfirmAlertDialog
        open={bulkActiveFor !== null}
        onOpenChange={(open) => {
          if (!open) setBulkActiveFor(null)
        }}
        title={bulkActiveFor ? "Resume all paused alerts?" : "Pause all active alerts?"}
        description={
          bulkActiveFor === null
            ? undefined
            : bulkActiveFor
              ? `Resume all ${pausedCount} paused alert${pausedCount === 1 ? "" : "s"}? You'll get notifications for matches again.`
              : `Pause all ${activeCount} active alert${activeCount === 1 ? "" : "s"}? You'll stop getting notifications until resumed.`
        }
        confirmLabel={bulkActiveFor ? "Resume all" : "Pause all"}
        onConfirm={() => void handleSetAllActive()}
      />
    </PageShell>
  )
}
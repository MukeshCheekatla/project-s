/**
 * Pure aggregation helpers behind the dashboard. No database, no React:
 * month bucketing, zero-filled scoreboards and consultant x vendor grouping
 * live here so they can be unit tested and shared by service and charts.
 */

export type MonthRange = { month: string; from: Date; to: Date }

export type MonthTotals = {
  submissions: number
  interviews: number
  placements: number
}

const MONTH_KEY = /^(\d{4})-(\d{2})$/

export function isMonthKey(value: string): boolean {
  const match = MONTH_KEY.exec(value)
  if (!match) return false
  const index = Number(match[2])
  return index >= 1 && index <= 12
}

/** UTC month boundaries, [from, to), matching the submission month tabs. */
export function monthRange(month: string): MonthRange | null {
  const match = MONTH_KEY.exec(month)
  if (!match) return null
  const year = Number(match[1])
  const index = Number(match[2])
  if (index < 1 || index > 12) return null
  return {
    month,
    from: new Date(Date.UTC(year, index - 1, 1)),
    to: new Date(Date.UTC(year, index, 1)),
  }
}

/** A Date's month as YYYY-MM. UTC, so a test and a server agree. */
export function monthKey(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return year + '-' + month
}

/** Move a YYYY-MM key by whole months, carrying the year. Invalid input is returned unchanged. */
export function shiftMonth(month: string, delta: number): string {
  const range = monthRange(month)
  if (!range) return month
  return monthKey(
    new Date(Date.UTC(range.from.getUTCFullYear(), range.from.getUTCMonth() + delta, 1)),
  )
}

/** The last `count` months ending at `now`, oldest first. */
export function recentMonths(now: Date, count: number): string[] {
  const months: string[] = []
  for (let index = count - 1; index >= 0; index -= 1) {
    months.push(shiftMonth(monthKey(now), -index))
  }
  return months
}

const monthLabelFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const monthShortLabelFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  timeZone: 'UTC',
})

export function monthLabel(month: string): string {
  const range = monthRange(month)
  return range ? monthLabelFormat.format(range.from) : month
}

export function monthShortLabel(month: string): string {
  const range = monthRange(month)
  return range ? monthShortLabelFormat.format(range.from) : month
}

/** The inclusive last instant of a [from, to) month, for services that use `lte`. */
export function inclusiveMonthEnd(range: MonthRange): Date {
  return new Date(range.to.getTime() - 1)
}

// ---------------------------------------------------------------------------
// Per-recruiter scoreboard
// ---------------------------------------------------------------------------

export type ScoreboardCountRow = MonthTotals & { userId: string }
export type ScoreboardMemberRow = ScoreboardCountRow & { name: string; role: string }
export type ScoreboardRow = ScoreboardMemberRow & {
  previous: MonthTotals
  delta: MonthTotals
}

function totalsOf(row: MonthTotals): MonthTotals {
  return {
    submissions: row.submissions,
    interviews: row.interviews,
    placements: row.placements,
  }
}

/**
 * Merge this month's member rows with last month's counts. Every member keeps a
 * row even with no activity (that is the "who submitted less" answer), and the
 * previous month is zero-filled for people who joined since.
 */
export function mergeScoreboard(
  current: ScoreboardMemberRow[],
  previous: ScoreboardCountRow[],
): ScoreboardRow[] {
  const previousByUser = new Map(previous.map((row) => [row.userId, row]))
  return current
    .map((row) => {
      const before = previousByUser.get(row.userId)
      const previousTotals = before
        ? totalsOf(before)
        : { submissions: 0, interviews: 0, placements: 0 }
      return {
        ...row,
        previous: previousTotals,
        delta: {
          submissions: row.submissions - previousTotals.submissions,
          interviews: row.interviews - previousTotals.interviews,
          placements: row.placements - previousTotals.placements,
        },
      }
    })
    .sort((a, b) => b.submissions - a.submissions || a.name.localeCompare(b.name))
}

export function conversionRate(numerator: number, denominator: number): number {
  return denominator > 0 ? numerator / denominator : 0
}

export function formatPercent(ratio: number): string {
  return Math.round(ratio * 100) + '%'
}

/**
 * Month-over-month change from a previous count to a current count, as a short
 * label. A zero baseline has no meaningful percentage, so it gets a neutral
 * word rather than an infinity, a NaN or a misleading 100%.
 */
export function formatPeriodChange(current: number, previous: number): string {
  if (previous === 0) return current === 0 ? 'no change' : 'new'
  if (current === previous) return 'no change'
  const change = Math.round(((current - previous) / Math.abs(previous)) * 100)
  return (change > 0 ? '+' : '') + change + '%'
}

// ---------------------------------------------------------------------------
// Consultant x vendor matrix
// ---------------------------------------------------------------------------

export type MatrixSourceRow = {
  id: string
  consultantId: string | null
  consultantName: string
  vendor: string
  status: string
  submittedAt: Date | string
  recruiterId: string | null
}

export type MatrixRow = {
  key: string
  consultantId: string | null
  consultantName: string
  vendor: string
  submissions: number
  latestStatus: string
  latestAt: Date
  latestSubmissionId: string
  recruiterIds: string[]
}

/** Human display text: trimmed with inner whitespace collapsed. */
function displayLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

/** Case/space-insensitive label used for grouping, never for display. */
export function normaliseLabel(value: string): string {
  return displayLabel(value).toLowerCase()
}

export function matrixPairKey(
  row: Pick<MatrixSourceRow, 'consultantId' | 'consultantName' | 'vendor'>,
): string {
  const consultant = row.consultantId ?? normaliseLabel(row.consultantName)
  return consultant + '|' + normaliseLabel(row.vendor)
}

function submittedAtValue(value: Date | string): number {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? 0 : date.getTime()
}

/**
 * Group submissions into consultant x vendor pairs: how many times, what the
 * latest status was and when. Free-text vendor variants collapse on the
 * normalised key while the latest spelling is what the table shows.
 */
export function buildConsultantVendorMatrix(rows: MatrixSourceRow[]): MatrixRow[] {
  const groups = new Map<string, { row: MatrixRow; latest: number }>()

  for (const source of rows) {
    const key = matrixPairKey(source)
    const at = submittedAtValue(source.submittedAt)
    const existing = groups.get(key)

    if (!existing) {
      groups.set(key, {
        latest: at,
        row: {
          key,
          consultantId: source.consultantId,
          consultantName: displayLabel(source.consultantName),
          vendor: displayLabel(source.vendor),
          submissions: 1,
          latestStatus: source.status,
          latestAt: new Date(at),
          latestSubmissionId: source.id,
          recruiterIds: source.recruiterId ? [source.recruiterId] : [],
        },
      })
      continue
    }

    existing.row.submissions += 1
    if (source.recruiterId && !existing.row.recruiterIds.includes(source.recruiterId)) {
      existing.row.recruiterIds.push(source.recruiterId)
    }
    // The latest submission owns the display text and the status; ties keep the first seen.
    if (at > existing.latest) {
      existing.latest = at
      existing.row.consultantId = source.consultantId
      existing.row.consultantName = displayLabel(source.consultantName)
      existing.row.vendor = displayLabel(source.vendor)
      existing.row.latestStatus = source.status
      existing.row.latestAt = new Date(at)
      existing.row.latestSubmissionId = source.id
    }
  }

  return [...groups.values()]
    .map((group) => group.row)
    .sort(
      (a, b) =>
        b.submissions - a.submissions ||
        a.consultantName.localeCompare(b.consultantName) ||
        a.vendor.localeCompare(b.vendor),
    )
}

// ---------------------------------------------------------------------------
// Trend and funnel shaping
// ---------------------------------------------------------------------------

export type TrendPoint = {
  bucket: string
  count: number
  interviews: number
  placed: number
}

/** The YYYY-MM of a SQL date_trunc bucket, whether it came back ISO or as a pg timestamp string. */
export function bucketMonthKey(bucket: string): string {
  return bucket.slice(0, 7)
}

/** Zero-fill a sparse trend series so the line chart has one point per month. */
export function fillTrendMonths(points: TrendPoint[], months: string[]): TrendPoint[] {
  const byMonth = new Map(points.map((point) => [bucketMonthKey(point.bucket), point]))
  return months.map((month) => {
    const point = byMonth.get(month)
    return point
      ? { ...point, bucket: month }
      : { bucket: month, count: 0, interviews: 0, placed: 0 }
  })
}

export const INTERVIEW_STATUS_ORDER = [
  'scheduled',
  'pending_feedback',
  'completed',
  'cleared',
  'rejected',
  'no_show',
  'cancelled',
] as const

/** Pipeline order for status rows; unknown statuses follow alphabetically. */
export function orderInterviewFunnel<T extends { status: string; count: number }>(rows: T[]): T[] {
  const rank = new Map<string, number>(INTERVIEW_STATUS_ORDER.map((status, index) => [status, index]))
  return [...rows].sort(
    (a, b) =>
      (rank.get(a.status) ?? INTERVIEW_STATUS_ORDER.length) -
        (rank.get(b.status) ?? INTERVIEW_STATUS_ORDER.length) ||
      b.count - a.count ||
      a.status.localeCompare(b.status),
  )
}

export function interviewStatusLabel(status: string): string {
  return status.replaceAll('_', ' ')
}

// ---------------------------------------------------------------------------
// Follow-up queue: silent open submissions + overdue feedback interviews
// ---------------------------------------------------------------------------

export const DEFAULT_SILENCE_DAYS = 7
export const FOLLOW_UP_LIMIT = 50

const OPEN_FOLLOW_UP_STATUSES = new Set(['submitted', 'reviewing', 'interview'])
const DAY_MS = 24 * 60 * 60 * 1000

export type FollowUpSubmissionRow = {
  id: string
  consultantName: string
  vendor: string
  recruiterName: string | null
  status: string
  submittedAt: Date | string
  lastInboundResponseAt?: Date | string | null
}

export type FollowUpInterviewRow = {
  id: string
  consultantName: string
  scheduledAt: Date | string
  status: string
  submissionId?: string | null
}

export type StaleSubmission = {
  id: string
  consultantName: string
  vendor: string
  recruiterName: string | null
  status: string
  submittedAt: Date
  daysWaiting: number
  lastInboundResponseAt: Date | null
}

export type OverdueFeedback = {
  id: string
  consultantName: string
  scheduledAt: Date
  daysOverdue: number
  submissionId: string | null
}

export type FollowUpQueue = {
  generatedAt: string
  silenceDays: number
  staleSubmissions: StaleSubmission[]
  overdueFeedback: OverdueFeedback[]
  counts: { staleSubmissions: number; overdueFeedback: number }
}

function toDateOrNull(value: Date | string | null | undefined): Date | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function positiveInt(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

/**
 * The daily chase list, derived from rows the team already has. A submission
 * is stale when it is still open and neither it nor any inbound response to
 * it is newer than the silence threshold; an interview is overdue when it is
 * past its scheduled time and still waiting for feedback. Oldest first.
 */
export function buildFollowUpQueue(input: {
  submissions: FollowUpSubmissionRow[]
  interviews: FollowUpInterviewRow[]
  now: Date
  silenceDays?: number
  limit?: number
}): FollowUpQueue {
  const silenceDays = positiveInt(input.silenceDays, DEFAULT_SILENCE_DAYS)
  const limit = positiveInt(input.limit, FOLLOW_UP_LIMIT)
  const nowMs = input.now.getTime()

  const staleSubmissions: StaleSubmission[] = []
  for (const row of input.submissions) {
    if (!OPEN_FOLLOW_UP_STATUSES.has(row.status)) continue
    const submittedAt = toDateOrNull(row.submittedAt)
    if (!submittedAt) continue
    const inbound = toDateOrNull(row.lastInboundResponseAt)
    const lastActivity = inbound && inbound.getTime() > submittedAt.getTime() ? inbound : submittedAt
    const daysWaiting = Math.floor((nowMs - lastActivity.getTime()) / DAY_MS)
    if (daysWaiting < silenceDays) continue
    staleSubmissions.push({
      id: row.id,
      consultantName: row.consultantName,
      vendor: row.vendor,
      recruiterName: row.recruiterName,
      status: row.status,
      submittedAt,
      daysWaiting,
      lastInboundResponseAt: inbound,
    })
  }
  staleSubmissions.sort(
    (a, b) =>
      b.daysWaiting - a.daysWaiting ||
      a.submittedAt.getTime() - b.submittedAt.getTime() ||
      a.id.localeCompare(b.id),
  )

  const overdueFeedback: OverdueFeedback[] = []
  for (const row of input.interviews) {
    if (row.status !== 'pending_feedback') continue
    const scheduledAt = toDateOrNull(row.scheduledAt)
    if (!scheduledAt || scheduledAt.getTime() >= nowMs) continue
    overdueFeedback.push({
      id: row.id,
      consultantName: row.consultantName,
      scheduledAt,
      daysOverdue: Math.floor((nowMs - scheduledAt.getTime()) / DAY_MS),
      submissionId: row.submissionId ?? null,
    })
  }
  overdueFeedback.sort(
    (a, b) => b.daysOverdue - a.daysOverdue || a.scheduledAt.getTime() - b.scheduledAt.getTime() || a.id.localeCompare(b.id),
  )

  const stale = staleSubmissions.slice(0, limit)
  const overdue = overdueFeedback.slice(0, limit)
  return {
    generatedAt: input.now.toISOString(),
    silenceDays,
    staleSubmissions: stale,
    overdueFeedback: overdue,
    counts: { staleSubmissions: stale.length, overdueFeedback: overdue.length },
  }
}

import { and, asc, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm'
import { db } from '../../db'
import { interview, responseEvent, submission, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import {
  buildConsultantVendorMatrix,
  buildFollowUpQueue,
  DEFAULT_SILENCE_DAYS,
  mergeScoreboard,
  monthRange,
  shiftMonth,
  type FollowUpQueue,
  type MatrixRow,
  type MonthRange,
  type MonthTotals,
  type ScoreboardRow,
} from './aggregate'

export type TrendBucket = 'day' | 'week' | 'month'

export type DashboardSummary = {
  generatedAt: string
  submissions: { today: number; thisWeek: number; thisMonth: number; open: number }
  interviews: { today: number; thisWeek: number; upcoming: number }
  placementsThisMonth: number
  byRecruiter: Array<{
    recruiterId: string | null
    name: string
    submissionsThisMonth: number
    openSubmissions: number
  }>
  byChain: Array<{ chain: string; count: number }>
}

const OPEN_STATUSES = ['submitted', 'reviewing', 'interview'] as const

function startOfDay(from = new Date()) {
  const value = new Date(from)
  value.setHours(0, 0, 0, 0)
  return value
}

/** Monday-based week, matching how a bench team reads "this week". */
function startOfWeek(from = new Date()) {
  const value = startOfDay(from)
  const offset = (value.getDay() + 6) % 7
  value.setDate(value.getDate() - offset)
  return value
}

function startOfMonth(from = new Date()) {
  return new Date(from.getFullYear(), from.getMonth(), 1)
}

async function countSubmissions(scope: TeamScope, from: Date) {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(submission)
    .where(and(eq(submission.teamId, scope.teamId), gte(submission.submittedAt, from)))
  return Number(row?.count ?? 0)
}

/**
 * The day/week/month view of the shared sheet, plus who is carrying the volume.
 * Everything is derived from the same rows the team already sees.
 */
export async function getDashboardSummary(scope: TeamScope): Promise<DashboardSummary> {
  const now = new Date()
  const today = startOfDay(now)
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000)
  const week = startOfWeek(now)
  const weekEnd = new Date(week.getTime() + 7 * 24 * 60 * 60 * 1000)
  const month = startOfMonth(now)

  const [todayCount, weekCount, monthCount, openCount, placements, interviewToday, interviewWeek] =
    await Promise.all([
      countSubmissions(scope, today),
      countSubmissions(scope, week),
      countSubmissions(scope, month),
      db
        .select({ count: sql<number>`count(*)` })
        .from(submission)
        .where(
          and(
            eq(submission.teamId, scope.teamId),
            inArray(submission.status, [...OPEN_STATUSES]),
          ),
        )
        .then((rows) => Number(rows[0]?.count ?? 0)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(submission)
        .where(
          and(
            eq(submission.teamId, scope.teamId),
            eq(submission.status, 'placed'),
            gte(submission.closedAt, month),
          ),
        )
        .then((rows) => Number(rows[0]?.count ?? 0)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(interview)
        .where(
          and(
            eq(interview.teamId, scope.teamId),
            gte(interview.scheduledAt, today),
            lt(interview.scheduledAt, tomorrow),
          ),
        )
        .then((rows) => Number(rows[0]?.count ?? 0)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(interview)
        .where(
          and(
            eq(interview.teamId, scope.teamId),
            gte(interview.scheduledAt, week),
            lt(interview.scheduledAt, weekEnd),
          ),
        )
        .then((rows) => Number(rows[0]?.count ?? 0)),
    ])

  const [upcoming] = await db
    .select({ count: sql<number>`count(*)` })
    .from(interview)
    .where(
      and(
        eq(interview.teamId, scope.teamId),
        gte(interview.scheduledAt, now),
        lte(interview.scheduledAt, new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000)),
      ),
    )

  const byRecruiter = await db
    .select({
      recruiterId: submission.recruiterId,
      name: sql<string>`coalesce(${submission.recruiterName}, 'Unassigned')`,
      submissionsThisMonth: sql<number>`count(*) filter (where ${submission.submittedAt} >= ${month})`,
      openSubmissions: sql<number>`count(*) filter (where ${submission.status} in ('submitted', 'reviewing', 'interview'))`,
    })
    .from(submission)
    .where(eq(submission.teamId, scope.teamId))
    .groupBy(submission.recruiterId, sql`coalesce(${submission.recruiterName}, 'Unassigned')`)
    .orderBy(sql`count(*) desc`)

  const byChain = await db
    .select({ chain: submission.chain, count: sql<number>`count(*)` })
    .from(submission)
    .where(eq(submission.teamId, scope.teamId))
    .groupBy(submission.chain)

  return {
    generatedAt: now.toISOString(),
    submissions: {
      today: todayCount,
      thisWeek: weekCount,
      thisMonth: monthCount,
      open: openCount,
    },
    interviews: {
      today: interviewToday,
      thisWeek: interviewWeek,
      upcoming: Number(upcoming?.count ?? 0),
    },
    placementsThisMonth: placements,
    byRecruiter: byRecruiter.map((row) => ({
      recruiterId: row.recruiterId,
      name: row.name,
      submissionsThisMonth: Number(row.submissionsThisMonth),
      openSubmissions: Number(row.openSubmissions),
    })),
    byChain: byChain.map((row) => ({ chain: row.chain, count: Number(row.count) })),
  }
}

/** Daily / weekly / monthly series for a submission-tracking chart. */
export async function getSubmissionTrend(
  scope: TeamScope,
  filters: { from: Date; to: Date; bucket: TrendBucket; recruiterId?: string },
) {
  const conditions = [
    eq(submission.teamId, scope.teamId),
    gte(submission.submittedAt, filters.from),
    lte(submission.submittedAt, filters.to),
  ]
  if (filters.recruiterId) conditions.push(eq(submission.recruiterId, filters.recruiterId))

  const rows = await db
    .select({
      // The cast gives the bound unit a type; date_trunc(unknown, timestamptz) is ambiguous.
      bucket: sql<string>`date_trunc(${filters.bucket}::text, ${submission.submittedAt})`,
      count: sql<number>`count(*)`,
      interviews: sql<number>`count(*) filter (where ${submission.status} = 'interview')`,
      placed: sql<number>`count(*) filter (where ${submission.status} = 'placed')`,
    })
    .from(submission)
    .where(and(...conditions))
    // Group by the selected column's position: repeating the expression with new
    // bind parameters makes Postgres treat select and group as different expressions.
    .groupBy(sql`1`)
    .orderBy(sql`1`)

  return rows.map((row) => ({
    bucket: row.bucket,
    count: Number(row.count),
    interviews: Number(row.interviews),
    placed: Number(row.placed),
  }))
}

export async function getInterviewFunnel(
  scope: TeamScope,
  from: Date,
  to: Date,
  salesPersonId?: string,
) {
  const conditions = [
    eq(interview.teamId, scope.teamId),
    gte(interview.scheduledAt, from),
    lte(interview.scheduledAt, to),
  ]
  if (salesPersonId) conditions.push(eq(interview.salesPersonId, salesPersonId))

  const rows = await db
    .select({ status: interview.status, count: sql<number>`count(*)` })
    .from(interview)
    .where(and(...conditions))
    .groupBy(interview.status)

  return rows.map((row) => ({ status: row.status, count: Number(row.count) }))
}

// ---------------------------------------------------------------------------
// Dashboard sheet-killers: per-recruiter month scoreboard and the
// consultant x vendor matrix. Team scope is always applied; the month is the
// only client input and it is validated at the functions boundary.
// ---------------------------------------------------------------------------

export type RecruiterScoreboard = {
  month: string
  previousMonth: string
  rows: ScoreboardRow[]
  totals: MonthTotals
  previousTotals: MonthTotals
}

export type ConsultantVendorMatrix = {
  month: string
  rows: MatrixRow[]
  /** True when the month held more rows than the matrix query keeps. */
  truncated: boolean
  /** The cap applied to source rows before grouping. */
  rowLimit: number
}

/** Bounded so one enormous month cannot stream the whole sheet into a chart. */
const MATRIX_ROW_LIMIT = 5000

function rangeOrThrow(month: string): MonthRange {
  const range = monthRange(month)
  if (!range) throw new Error('Month must be YYYY-MM')
  return range
}

async function countTotalsInRange(scope: TeamScope, range: MonthRange): Promise<MonthTotals> {
  const placedAt = sql`coalesce(${submission.closedAt}, ${submission.submittedAt})`
  const [subs, interviews, placed] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(submission)
      .where(
        and(
          eq(submission.teamId, scope.teamId),
          gte(submission.submittedAt, range.from),
          lt(submission.submittedAt, range.to),
        ),
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(interview)
      .where(
        and(
          eq(interview.teamId, scope.teamId),
          gte(interview.scheduledAt, range.from),
          lt(interview.scheduledAt, range.to),
        ),
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(submission)
      .where(
        and(
          eq(submission.teamId, scope.teamId),
          eq(submission.status, 'placed'),
          gte(placedAt, range.from),
          lt(placedAt, range.to),
        ),
      ),
  ])
  return {
    submissions: Number(subs[0]?.count ?? 0),
    interviews: Number(interviews[0]?.count ?? 0),
    placements: Number(placed[0]?.count ?? 0),
  }
}

/**
 * One row per company member, including people with no submissions this month:
 * the team members table is the base and the month's activity is left joined.
 */
async function scoreboardCounts(scope: TeamScope, range: MonthRange) {
  const subCounts = db
    .select({
      recruiterId: submission.recruiterId,
      submissions: sql<number>`count(*)`.as('submissions'),
    })
    .from(submission)
    .where(
      and(
        eq(submission.teamId, scope.teamId),
        gte(submission.submittedAt, range.from),
        lt(submission.submittedAt, range.to),
      ),
    )
    .groupBy(submission.recruiterId)
    .as('sub_counts')

  const interviewCounts = db
    .select({
      salesPersonId: interview.salesPersonId,
      interviews: sql<number>`count(*)`.as('interviews'),
    })
    .from(interview)
    .where(
      and(
        eq(interview.teamId, scope.teamId),
        gte(interview.scheduledAt, range.from),
        lt(interview.scheduledAt, range.to),
      ),
    )
    .groupBy(interview.salesPersonId)
    .as('interview_counts')

  const placementCounts = db
    .select({
      recruiterId: submission.recruiterId,
      placements: sql<number>`count(*)`.as('placements'),
    })
    .from(submission)
    .where(
      and(
        eq(submission.teamId, scope.teamId),
        eq(submission.status, 'placed'),
        gte(sql`coalesce(${submission.closedAt}, ${submission.submittedAt})`, range.from),
        lt(sql`coalesce(${submission.closedAt}, ${submission.submittedAt})`, range.to),
      ),
    )
    .groupBy(submission.recruiterId)
    .as('placement_counts')

  const rows = await db
    .select({
      userId: teamMember.userId,
      name: user.name,
      role: teamMember.role,
      submissions: sql<number>`coalesce(${subCounts.submissions}, 0)`,
      interviews: sql<number>`coalesce(${interviewCounts.interviews}, 0)`,
      placements: sql<number>`coalesce(${placementCounts.placements}, 0)`,
    })
    .from(teamMember)
    .innerJoin(user, eq(user.id, teamMember.userId))
    .leftJoin(subCounts, eq(subCounts.recruiterId, teamMember.userId))
    .leftJoin(interviewCounts, eq(interviewCounts.salesPersonId, teamMember.userId))
    .leftJoin(placementCounts, eq(placementCounts.recruiterId, teamMember.userId))
    .where(eq(teamMember.teamId, scope.teamId))
    .orderBy(teamMember.joinedAt)

  return rows.map((row) => ({
    userId: row.userId,
    name: row.name,
    role: row.role,
    submissions: Number(row.submissions),
    interviews: Number(row.interviews),
    placements: Number(row.placements),
  }))
}

/** Chosen month vs the month before, with zero rows kept for every member. */
export async function getRecruiterScoreboard(
  scope: TeamScope,
  filters: { month: string },
): Promise<RecruiterScoreboard> {
  const range = rangeOrThrow(filters.month)
  const previousMonth = shiftMonth(filters.month, -1)
  const previousRange = rangeOrThrow(previousMonth)

  const [current, previous, totals, previousTotals] = await Promise.all([
    scoreboardCounts(scope, range),
    scoreboardCounts(scope, previousRange),
    countTotalsInRange(scope, range),
    countTotalsInRange(scope, previousRange),
  ])

  return {
    month: filters.month,
    previousMonth,
    rows: mergeScoreboard(current, previous),
    totals,
    previousTotals,
  }
}

/** Which consultant went to which vendor/client, how often, and the latest outcome. */
export async function getConsultantVendorMatrix(
  scope: TeamScope,
  filters: { month: string; personId?: string },
): Promise<ConsultantVendorMatrix> {
  const range = rangeOrThrow(filters.month)
  const conditions = [
    eq(submission.teamId, scope.teamId),
    gte(submission.submittedAt, range.from),
    lt(submission.submittedAt, range.to),
  ]
  if (filters.personId) conditions.push(eq(submission.recruiterId, filters.personId))

  const rows = await db
    .select({
      id: submission.id,
      consultantId: submission.candidateId,
      consultantName: submission.candidateName,
      vendor: submission.recipient,
      status: submission.status,
      submittedAt: submission.submittedAt,
      recruiterId: submission.recruiterId,
    })
    .from(submission)
    .where(and(...conditions))
    .orderBy(desc(submission.submittedAt))
    .limit(MATRIX_ROW_LIMIT + 1)

  return {
    month: filters.month,
    rows: buildConsultantVendorMatrix(rows.slice(0, MATRIX_ROW_LIMIT)),
    truncated: rows.length > MATRIX_ROW_LIMIT,
    rowLimit: MATRIX_ROW_LIMIT,
  }
}

// ---------------------------------------------------------------------------
// Follow-up queue: open submissions gone silent + interviews awaiting
// feedback. Read-only derivation over existing rows, always team-scoped;
// the silence rule itself lives in aggregate.ts (buildFollowUpQueue).
// ---------------------------------------------------------------------------

/** Bounded candidate scan, oldest first, so the builder sees the most-aged rows. */
const FOLLOW_UP_CANDIDATE_LIMIT = 500

export async function listFollowUps(
  scope: TeamScope,
  filters: { silenceDays?: number; now?: Date } = {},
): Promise<FollowUpQueue> {
  const now = filters.now ?? new Date()

  const open = await db
    .select({
      id: submission.id,
      consultantName: submission.candidateName,
      vendor: submission.recipient,
      recruiterName: submission.recruiterName,
      status: submission.status,
      submittedAt: submission.submittedAt,
    })
    .from(submission)
    .where(
      and(
        eq(submission.teamId, scope.teamId),
        inArray(submission.status, [...OPEN_STATUSES]),
      ),
    )
    .orderBy(asc(submission.submittedAt), asc(submission.id))
    .limit(FOLLOW_UP_CANDIDATE_LIMIT)

  const lastInboundBySubmission = new Map<string, Date>()
  if (open.length > 0) {
    const responses = await db
      .select({ submissionId: responseEvent.submissionId, occurredAt: responseEvent.occurredAt })
      .from(responseEvent)
      .where(
        and(
          eq(responseEvent.teamId, scope.teamId),
          eq(responseEvent.direction, 'inbound'),
          inArray(
            responseEvent.submissionId,
            open.map((row) => row.id),
          ),
        ),
      )
      .orderBy(asc(responseEvent.occurredAt))
    for (const row of responses) {
      if (row.submissionId) lastInboundBySubmission.set(row.submissionId, row.occurredAt)
    }
  }

  const overdue = await db
    .select({
      id: interview.id,
      consultantName: interview.candidateName,
      scheduledAt: interview.scheduledAt,
      status: interview.status,
      submissionId: interview.submissionId,
    })
    .from(interview)
    .where(
      and(
        eq(interview.teamId, scope.teamId),
        eq(interview.status, 'pending_feedback'),
        lt(interview.scheduledAt, now),
      ),
    )
    .orderBy(asc(interview.scheduledAt), asc(interview.id))
    .limit(FOLLOW_UP_CANDIDATE_LIMIT)

  return buildFollowUpQueue({
    submissions: open.map((row) => ({
      ...row,
      lastInboundResponseAt: lastInboundBySubmission.get(row.id) ?? null,
    })),
    interviews: overdue,
    now,
    silenceDays: filters.silenceDays ?? DEFAULT_SILENCE_DAYS,
  })
}

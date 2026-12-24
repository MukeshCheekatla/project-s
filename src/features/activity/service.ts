import { and, asc, desc, eq, getTableColumns, sql } from 'drizzle-orm'
import { db } from '../../db'
import { activityEvent, user } from '../../db/schema'

/**
 * The tenancy fields an activity row needs. Structural on purpose: activity is
 * a leaf feature and must not import the teams module (teams records activity),
 * while any TeamScope is assignable to this shape.
 */
export type ActivityScope = { teamId: string; userId: string }

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]

export type AppendActivityInput = {
  candidateId?: string | null
  submissionId?: string | null
  requirementId?: string | null
  kind: string
  summary: string
  metadata?: unknown
}

export type ActivityFilters = {
  candidateId?: string
  submissionId?: string
  requirementId?: string
  /** Exact kind match (e.g. 'submission.created'); blank/'all' means no filter. */
  kind?: string
}

/** The metadata column is plain JSON written by this feature; give it a serializable shape. */
export type ActivityMetadata = Record<string, string | number | boolean | null>

export async function appendActivity(
  scope: ActivityScope,
  input: AppendActivityInput,
  executor: Executor = db,
) {
  const [row] = await executor
    .insert(activityEvent)
    .values({
      id: crypto.randomUUID(),
      teamId: scope.teamId,
      createdById: scope.userId,
      actorId: scope.userId,
      candidateId: input.candidateId ?? null,
      submissionId: input.submissionId ?? null,
      requirementId: input.requirementId ?? null,
      kind: input.kind,
      summary: input.summary,
      metadata: input.metadata ?? null,
    })
    .returning()

  return row
}

function activityConditions(scope: ActivityScope, filters: ActivityFilters) {
  const conditions = [eq(activityEvent.teamId, scope.teamId)]

  if (filters.candidateId) conditions.push(eq(activityEvent.candidateId, filters.candidateId))
  if (filters.submissionId) conditions.push(eq(activityEvent.submissionId, filters.submissionId))
  if (filters.requirementId) conditions.push(eq(activityEvent.requirementId, filters.requirementId))
  const kind = filters.kind?.trim()
  if (kind && kind !== 'all') conditions.push(eq(activityEvent.kind, kind))

  return conditions
}

const activityListColumns = {
  ...getTableColumns(activityEvent),
  actorName: user.name,
}

export async function listActivity(scope: ActivityScope, filters: ActivityFilters = {}) {
  const rows = await db
    .select(activityListColumns)
    .from(activityEvent)
    .leftJoin(user, eq(user.id, activityEvent.actorId))
    .where(and(...activityConditions(scope, filters)))
    .orderBy(desc(activityEvent.createdAt))
    .limit(200)

  return rows.map((row) => ({
    ...row,
    metadata: (row.metadata ?? null) as ActivityMetadata | null,
  }))
}

export async function listActivityPage(scope: ActivityScope, filters: ActivityFilters, page: number, pageSize: number) {
  page = Math.max(1, Math.floor(page) || 1)
  pageSize = Math.min(Math.max(1, Math.floor(pageSize) || 20), 100)
  const conditions = activityConditions(scope, filters)
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(activityEvent)
    .where(and(...conditions))
  const total = Number(countRow?.value ?? 0)
  const rows = await db
    .select(activityListColumns)
    .from(activityEvent)
    .leftJoin(user, eq(user.id, activityEvent.actorId))
    .where(and(...conditions))
    .orderBy(desc(activityEvent.createdAt), desc(activityEvent.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
  return {
    items: rows.map((row) => ({
      ...row,
      metadata: (row.metadata ?? null) as ActivityMetadata | null,
    })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

/**
 * Distinct kinds recorded for this team, alphabetical. Kinds are free-form
 * strings written by many features (no central registry), so the filter's
 * options come from the team's own data rather than a hard-coded list.
 */
export async function listActivityKinds(scope: ActivityScope): Promise<string[]> {
  const rows = await db
    .selectDistinct({ kind: activityEvent.kind })
    .from(activityEvent)
    .where(eq(activityEvent.teamId, scope.teamId))
    .orderBy(asc(activityEvent.kind))
  return rows.map((row) => row.kind)
}

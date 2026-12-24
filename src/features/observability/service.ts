import { and, desc, eq, sql } from 'drizzle-orm'

import { db } from '../../db'
import { metricEvent } from '../../db/schema'
import type { TeamScope } from '../teams/server'

export const METRIC_KINDS = [
  'page.viewed',
  'search.performed',
  'search.zero_results',
  'interaction.click',
  'job.viewed',
  'candidate.viewed',
  'recommendation.requested',
  'rate.calculated',
  'alert.created',
  'submission.created',
] as const

export type MetricKind = (typeof METRIC_KINDS)[number]

export type MetricInput = {
  kind: MetricKind
  metadata?: Record<string, string | number | boolean | null>
  teamId?: string | null
  userId?: string | null
  sessionId?: string | null
}

const MAX_BATCH = 100

/** Append-only event writes. The caller supplies attribution; team id never comes from a page. */
export async function recordMetricEvents(events: readonly MetricInput[]): Promise<number> {
  if (events.length === 0) return 0
  if (events.length > MAX_BATCH) throw new RangeError('Metric batch is too large')
  await db.insert(metricEvent).values(
    events.map((event) => ({
      id: crypto.randomUUID(),
      teamId: event.teamId ?? null,
      userId: event.userId ?? null,
      sessionId: event.sessionId ?? null,
      kind: event.kind,
      metadata: event.metadata ?? {},
    })),
  )
  return events.length
}

export async function listMetricRecords(scope: TeamScope, kind: MetricKind | 'all', limit: number) {
  const conditions = [eq(metricEvent.teamId, scope.teamId)]
  if (kind !== 'all') conditions.push(eq(metricEvent.kind, kind))
  return db
    .select()
    .from(metricEvent)
    .where(and(...conditions))
    .orderBy(desc(metricEvent.createdAt))
    .limit(limit)
}

/** Daily counts for a kind, used by lightweight dashboards. */
export async function countMetricsByDay(scope: TeamScope, kind: MetricKind, days = 30) {
  const from = new Date(Date.now() - days * 86_400_000)
  return db
    .select({
      day: sql<string>`to_char(date_trunc('day', ${metricEvent.createdAt}), 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
    })
    .from(metricEvent)
    .where(and(eq(metricEvent.teamId, scope.teamId), eq(metricEvent.kind, kind), sql`${metricEvent.createdAt} >= ${from}`))
    .groupBy(sql`date_trunc('day', ${metricEvent.createdAt})`)
    .orderBy(sql`date_trunc('day', ${metricEvent.createdAt})`)
}

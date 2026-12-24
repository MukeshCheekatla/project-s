import { and, asc, count, desc, eq, gt, gte, ilike, isNotNull, isNull, lt, max, ne, or } from 'drizzle-orm'

import { db } from '../../db'
import {
  alertSubscription,
  client,
  notification,
  requirement,
  teamMember,
  user,
} from '../../db/schema'
import { getMailer } from '../../lib/mail'
import { getAlertQueue } from '../../lib/cloudflare-env'
import type { JobProfile } from '../discovery'
import { decodeCursor, encodeCursor } from '../discovery'
import { getJobRecord, searchJobRecords } from '../discovery/server'
import { appendEvent } from '../provenance/server'
import {
  alertActiveChanged,
  alertCreated,
  alertDeleted,
  alertNotificationCreated,
  alertUpdated,
} from '../provenance'
import type { TeamRole, TeamScope } from '../teams/server'
import { matchesAlert, type AlertCriteria } from './matching'

const MAX_ACTIVE_ALERTS = 200
// Total cross-team alert evaluations for one public requirement (all teams,
// oldest alerts first) so a single posting cannot fan out unbounded.
const MAX_GLOBAL_ALERTS_EVALUATED = 500
// Preview budget is split so neither the team's own requirements nor
// cross-team public ones can starve the other side of the sample.
const PREVIEW_OWN_EVALUATION_LIMIT = 25
const PREVIEW_PUBLIC_EVALUATION_LIMIT = 25
const PREVIEW_SAMPLE_LIMIT = 5

/** Read notifications older than this many days are purged when listing. */
export const READ_NOTIFICATION_RETENTION_DAYS = 90

// Membership roles are the only source of team powers; anything unknown is an
// ordinary member. Mirrors teamRoleOf in mcp/token-store without importing
// the MCP module into alerts.
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const record = error as { code?: unknown; cause?: unknown }
  if (record.code === '23505') return true
  return isUniqueViolation(record.cause)
}

function toTeamRole(value: string | null | undefined): TeamRole {
  return value === 'owner' || value === 'admin' ? value : 'member'
}

export type AlertInput = {
  name: string
  query: string
  filters: Record<string, string | number | boolean>
}

export async function createAlertRecord(scope: TeamScope, input: AlertInput) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(alertSubscription)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        ownerId: scope.userId,
        name: input.name,
        query: input.query,
        filters: input.filters,
      })
      .onConflictDoNothing()
      .returning()

    if (!row) throw new Error('An alert with that name already exists')

    await appendEvent(
      scope,
      alertCreated({ alertId: row.id, name: row.name, active: row.active }),
      tx,
    )

    return row
  })
}

export async function updateAlertRecord(
  scope: TeamScope,
  input: {
    id: string
    name: string
    query: string
    filters: Record<string, string | number | boolean>
  },
) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: alertSubscription.id })
      .from(alertSubscription)
      .where(
        and(
          eq(alertSubscription.teamId, scope.teamId),
          eq(alertSubscription.ownerId, scope.userId),
          eq(alertSubscription.name, input.name),
          ne(alertSubscription.id, input.id),
        ),
      )
      .limit(1)
    if (existing) throw new Error('An alert with that name already exists')

    let updatedRows: Array<typeof alertSubscription.$inferSelect>
    try {
      updatedRows = await tx
        .update(alertSubscription)
        .set({
          name: input.name,
          query: input.query,
          filters: input.filters,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(alertSubscription.id, input.id),
            eq(alertSubscription.teamId, scope.teamId),
            eq(alertSubscription.ownerId, scope.userId),
          ),
        )
        .returning()
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new Error('An alert with that name already exists')
      }
      throw error
    }
    const row = updatedRows[0]
    if (!row) throw new Error('Alert not found')

    await appendEvent(
      scope,
      alertUpdated({ alertId: row.id, name: row.name, query: row.query, active: row.active }),
      tx,
    )

    return row
  })
}

export async function listAlertRecords(scope: TeamScope) {
  const rows = await db
    .select({
      id: alertSubscription.id,
      teamId: alertSubscription.teamId,
      ownerId: alertSubscription.ownerId,
      name: alertSubscription.name,
      query: alertSubscription.query,
      filters: alertSubscription.filters,
      active: alertSubscription.active,
      createdAt: alertSubscription.createdAt,
      updatedAt: alertSubscription.updatedAt,
      matchCount: count(notification.id),
      lastNotifiedAt: max(notification.createdAt),
    })
    .from(alertSubscription)
    .leftJoin(notification, eq(notification.alertId, alertSubscription.id))
    .where(and(eq(alertSubscription.teamId, scope.teamId), eq(alertSubscription.ownerId, scope.userId)))
    .groupBy(alertSubscription.id)
    .orderBy(eq(alertSubscription.active, false), alertSubscription.createdAt)
  return rows.map((row) => ({ ...row, matchCount: Number(row.matchCount) }))
}

export async function setAlertActiveRecord(scope: TeamScope, id: string, active: boolean) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(alertSubscription)
      .set({ active, updatedAt: new Date() })
      .where(
        and(
          eq(alertSubscription.id, id),
          eq(alertSubscription.teamId, scope.teamId),
          eq(alertSubscription.ownerId, scope.userId),
        ),
      )
      .returning()
    if (!row) throw new Error('Alert not found')

    await appendEvent(
      scope,
      alertActiveChanged({ alertId: row.id, active }),
      tx,
    )

    return row
  })
}

export async function setAllAlertsActiveRecord(scope: TeamScope, active: boolean) {
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(alertSubscription)
      .set({ active, updatedAt: new Date() })
      .where(
        and(
          eq(alertSubscription.teamId, scope.teamId),
          eq(alertSubscription.ownerId, scope.userId),
          ne(alertSubscription.active, active),
        ),
      )
      .returning({ id: alertSubscription.id })

    for (const row of rows) {
      await appendEvent(scope, alertActiveChanged({ alertId: row.id, active }), tx)
    }

    return { updated: rows.length }
  })
}

export async function deleteAlertRecord(scope: TeamScope, id: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .delete(alertSubscription)
      .where(
        and(
          eq(alertSubscription.id, id),
          eq(alertSubscription.teamId, scope.teamId),
          eq(alertSubscription.ownerId, scope.userId),
        ),
      )
      .returning({ id: alertSubscription.id })
    if (!row) throw new Error('Alert not found')

    await appendEvent(
      scope,
      alertDeleted({ alertId: row.id }),
      tx,
    )

    return row
  })
}

/**
 * Preview how current requirements match alert criteria. Read-only: evaluates
 * the team's own open requirements plus other teams' public, open, unexpired
 * requirements (mirroring cross-team dispatch for public postings), with a
 * split evaluation budget so neither side starves the other. SQL pre-filters
 * where the column supports it, then matchesAlert applies the exact alert
 * semantics in JS. Writes no notifications.
 */
export async function previewAlertMatchesRecord(scope: TeamScope, input: AlertCriteria) {
  const filters = input.filters
  const workMode = filters.workMode
  const page = await searchJobRecords(scope, {
    q: input.query,
    posted: 'any',
    state: typeof filters.state === 'string' ? filters.state : '',
    city: typeof filters.city === 'string' ? filters.city : '',
    workMode:
      workMode === 'remote' || workMode === 'onsite' || workMode === 'hybrid'
        ? workMode
        : 'any',
    visa: typeof filters.visa === 'string' ? filters.visa : '',
    ...(typeof filters.experienceMin === 'number'
      ? { experienceMin: filters.experienceMin }
      : {}),
    ...(typeof filters.rateMin === 'number' ? { rateMin: filters.rateMin } : {}),
    status: 'open',
    availability: 'all',
    limit: PREVIEW_OWN_EVALUATION_LIMIT,
  })

  // No requirement.city column exists, so for this cross-team set the city
  // filter is applied exactly by matchesAlert below (no SQL prefilter).
  const now = new Date()
  const employmentType = filters.employmentType
  const publicRows = await db
    .select({
      id: requirement.id,
      title: requirement.title,
      skills: requirement.skills,
      location: requirement.location,
      workMode: requirement.workMode,
      workAuthorization: requirement.workAuthorization,
      experienceMin: requirement.experienceMin,
      rateUsd: requirement.rateUsd,
      description: requirement.description,
      employmentType: requirement.employmentType,
      createdAt: requirement.createdAt,
      clientName: client.name,
    })
    .from(requirement)
    .leftJoin(client, eq(client.id, requirement.clientId))
    .where(
      and(
        eq(requirement.isPublic, true),
        eq(requirement.status, 'open'),
        ne(requirement.teamId, scope.teamId),
        or(isNull(requirement.expiresAt), gt(requirement.expiresAt, now)),
        workMode === 'remote' || workMode === 'onsite' || workMode === 'hybrid'
          ? eq(requirement.workMode, workMode)
          : undefined,
        employmentType === 'c2c' ||
          employmentType === 'w2' ||
          employmentType === 'c2h' ||
          employmentType === 'fulltime'
          ? eq(requirement.employmentType, employmentType)
          : undefined,
        typeof filters.visa === 'string' && filters.visa
          ? ilike(requirement.workAuthorization, `%${filters.visa}%`)
          : undefined,
        typeof filters.experienceMin === 'number'
          ? gte(requirement.experienceMin, filters.experienceMin)
          : undefined,
        typeof filters.rateMin === 'number'
          ? gte(requirement.rateUsd, filters.rateMin)
          : undefined,
      ),
    )
    .orderBy(desc(requirement.createdAt), desc(requirement.id))
    .limit(PREVIEW_PUBLIC_EVALUATION_LIMIT)

  const publicJobs: JobProfile[] = publicRows.map((row) => ({
    id: row.id,
    title: row.title,
    skills: row.skills,
    location: row.location,
    workMode: row.workMode,
    workAuthorization: row.workAuthorization,
    experienceYears: row.experienceMin,
    rateUsd: row.rateUsd,
    description: row.description,
    clientName: row.clientName,
    employmentType: row.employmentType,
    createdAt: row.createdAt,
  }))

  const evaluated = new Map<string, { job: JobProfile; source: 'own' | 'public' }>()
  for (const job of page.items) evaluated.set(job.id, { job, source: 'own' })
  for (const job of publicJobs) {
    if (!evaluated.has(job.id)) evaluated.set(job.id, { job, source: 'public' })
  }

  const matched = [...evaluated.values()].filter(({ job }) => matchesAlert(job, input))
  return {
    matchedCount: matched.length,
    evaluatedCount: evaluated.size,
    items: matched.slice(0, PREVIEW_SAMPLE_LIMIT).map(({ job, source }) => ({
      id: job.id,
      title: job.title,
      location: job.location,
      source,
    })),
  }
}

export const previewAlertMatches = previewAlertMatchesRecord

/**
 * Fan out one new requirement to matching active alerts. Public requirements
 * (isPublic on the DB row) evaluate every team's alerts up to a global cap and
 * notify each alert owner; private requirements keep the original behavior of
 * evaluating only the creator's own alerts. The unique (alert, requirement)
 * index makes retries idempotent.
 */
export async function dispatchAlertsForRequirement(scope: TeamScope, job: JobProfile) {
  // The public flag decides the fan-out scope, so read it from the requirement
  // row itself rather than trusting caller-passed job data.
  const [requirementRow] = await db
    .select({ isPublic: requirement.isPublic })
    .from(requirement)
    .where(eq(requirement.id, job.id))
    .limit(1)
  const isPublic = requirementRow?.isPublic ?? false

  const alerts = isPublic
    ? await db
        .select()
        .from(alertSubscription)
        .where(eq(alertSubscription.active, true))
        .orderBy(asc(alertSubscription.createdAt), asc(alertSubscription.id))
        .limit(MAX_GLOBAL_ALERTS_EVALUATED)
    : await db
        .select()
        .from(alertSubscription)
        .where(
          and(
            eq(alertSubscription.teamId, scope.teamId),
            eq(alertSubscription.ownerId, scope.userId),
            eq(alertSubscription.active, true),
          ),
        )
        .limit(MAX_ACTIVE_ALERTS)

  const matched = alerts.filter((alert) =>
    matchesAlert(job, { query: alert.query, filters: alert.filters }),
  )
  if (matched.length === 0) return []

  const inserted = await db
    .insert(notification)
    .values(
      matched.map((alert) => ({
        id: crypto.randomUUID(),
        teamId: alert.teamId,
        userId: alert.ownerId,
        alertId: alert.id,
        requirementId: job.id,
        title: 'New match for ' + alert.name,
        body: job.title + (job.location ? ' — ' + job.location : ''),
      })),
    )
    .onConflictDoNothing()
    .returning()

  // Best-effort per-owner provenance for cross-team notifications actually
  // inserted. Never throws: a provenance failure must not roll back the
  // notification rows above or stop other owners' events. Re-dispatch inserts
  // no new rows, so it appends no second event.
  const ownerScopes = new Map<string, TeamScope>()
  for (const row of inserted) {
    if (row.teamId === scope.teamId || !row.alertId) continue
    try {
      const ownerKey = row.teamId + ':' + row.userId
      let ownerScope = ownerScopes.get(ownerKey)
      if (!ownerScope) {
        const [member] = await db
          .select({ role: teamMember.role })
          .from(teamMember)
          .where(and(eq(teamMember.teamId, row.teamId), eq(teamMember.userId, row.userId)))
          .limit(1)
        ownerScope = {
          teamId: row.teamId,
          userId: row.userId,
          role: toTeamRole(member?.role),
        }
        ownerScopes.set(ownerKey, ownerScope)
      }
      await appendEvent(
        ownerScope,
        alertNotificationCreated({
          notificationId: row.id,
          alertId: row.alertId,
          requirementId: row.requirementId ?? job.id,
          title: row.title,
        }),
      )
    } catch {
      // Provenance is a copy of the dispatch fact, not the record. Continue.
    }
  }

  // Best-effort email copy per alert owner. Never throws: dispatch must not
  // fail because mail is unconfigured or the provider is down. Rows just
  // inserted are new matches; conflict-skipped retries don't re-mail.
  // Alerts with filters.email === 'off' still get notification rows (above)
  // but are excluded from the email copy grouped here; an owner whose matched
  // alerts are all opted out therefore gets no email at all.
  const emailOptOutAlertIds = new Set(
    matched.filter((alert) => alert.filters.email === 'off').map((alert) => alert.id),
  )
  const byOwner = new Map<string, typeof inserted>()
  for (const insertedRow of inserted) {
    if (insertedRow.alertId && emailOptOutAlertIds.has(insertedRow.alertId)) continue
    const group = byOwner.get(insertedRow.userId)
    if (group) group.push(insertedRow)
    else byOwner.set(insertedRow.userId, [insertedRow])
  }
  for (const [ownerId, ownerRows] of byOwner) {
    try {
      const [owner] = await db
        .select({ email: user.email })
        .from(user)
        .where(eq(user.id, ownerId))
        .limit(1)
      if (owner?.email) {
        const lines = ownerRows.map((row) => `- ${row.title}: ${row.body ?? ''}`.trim())
        await getMailer().send({
          to: owner.email,
          subject:
            ownerRows.length === 1 ? ownerRows[0].title : `New matches (${ownerRows.length})`,
          text: lines.join('\n'),
        })
      }
    } catch {
      // Mail is a copy, not the record. The notification rows above stand.
    }
  }

  return inserted
}

/**
 * Post-create alert fan-out shared by every adapter (web server fn, MCP tools).
 * Workers: enqueue to the ALERT_QUEUE consumer. Locally (Node/MCP stdio) the
 * binding is absent, so dispatch inline. A failed queue send falls back inline.
 */
export async function dispatchAlertsForCreatedRequirement(scope: TeamScope, requirementId: string) {
  const job = await getJobRecord(scope, requirementId)
  if (!job) return
  const queue = getAlertQueue()
  let queued = false
  if (queue) {
    try {
      await queue.send({ teamId: scope.teamId, userId: scope.userId, requirementId })
      queued = true
    } catch {
      queued = false
    }
  }
  if (!queued) await dispatchAlertsForRequirement(scope, job)
}

export async function listNotificationRecords(scope: TeamScope, limit: number, cursor?: string) {
  // Retention: purge this user's read notifications older than the retention
  // window, best-effort — listing must never fail because retention did.
  // Unread notifications are never deleted. Uses the
  // notification_team_user_created_idx index, so no migration is needed.
  try {
    const cutoff = new Date(
      Date.now() - READ_NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    )
    await db
      .delete(notification)
      .where(
        and(
          eq(notification.teamId, scope.teamId),
          eq(notification.userId, scope.userId),
          isNotNull(notification.readAt),
          lt(notification.createdAt, cutoff),
        ),
      )
  } catch {
    // Retention is housekeeping, not the record. Continue to list.
  }

  const decoded = decodeCursor(cursor)
  const conditions = [eq(notification.teamId, scope.teamId), eq(notification.userId, scope.userId)]
  if (decoded) {
    conditions.push(
      or(
        lt(notification.createdAt, decoded.createdAt),
        and(lt(notification.createdAt, new Date(decoded.createdAt.getTime() + 1)), lt(notification.id, decoded.id)),
      )!,
    )
  }

  const rows = await db
    .select()
    .from(notification)
    .where(and(...conditions))
    .orderBy(desc(notification.createdAt), desc(notification.id))
    .limit(limit + 1)

  const hasMore = rows.length > limit
  const page = rows.slice(0, limit)
  const last = page[page.length - 1]
  return {
    items: page,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  }
}

export async function markNotificationReadRecord(scope: TeamScope, id: string) {
  const [row] = await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(and(eq(notification.id, id), eq(notification.teamId, scope.teamId), eq(notification.userId, scope.userId)))
    .returning()
  if (!row) throw new Error('Notification not found')
  return row
}

export async function markAllNotificationsReadRecord(scope: TeamScope) {
  const updated = await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notification.teamId, scope.teamId),
        eq(notification.userId, scope.userId),
        isNull(notification.readAt),
      ),
    )
    .returning({ id: notification.id })
  return updated.length
}

export async function hasUnreadRecords(scope: TeamScope): Promise<boolean> {
  const [row] = await db
    .select({ id: notification.id })
    .from(notification)
    .where(
      and(
        eq(notification.teamId, scope.teamId),
        eq(notification.userId, scope.userId),
        isNull(notification.readAt),
      ),
    )
    .limit(1)
  return Boolean(row)
}

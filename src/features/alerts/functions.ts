import { createServerFn } from '@tanstack/react-start'

import { assertTeamCanWrite } from '@/features/billing/server'
import { z } from 'zod'

import { requireTeamContext } from '@/features/teams/context'
import {
  createAlertRecord,
  deleteAlertRecord,
  hasUnreadRecords,
  listAlertRecords,
  listNotificationRecords,
  markAllNotificationsReadRecord,
  markNotificationReadRecord,
  previewAlertMatchesRecord,
  setAllAlertsActiveRecord,
  setAlertActiveRecord,
  updateAlertRecord,
} from './service'

const alertFiltersSchema = z
  .object({
    workMode: z.enum(['remote', 'onsite', 'hybrid']).optional(),
    employmentType: z.enum(['c2c', 'w2', 'c2h', 'fulltime']).optional(),
    state: z.string().trim().max(80).optional(),
    city: z.string().trim().max(80).optional(),
    visa: z.string().trim().max(40).optional(),
    experienceMin: z.number().int().min(0).max(50).optional(),
    rateMin: z.number().int().min(0).max(100000).optional(),
  })
  .default({})

const createAlertSchema = z.object({
  name: z.string().trim().min(1).max(120),
  query: z.string().trim().max(500).default(''),
  filters: alertFiltersSchema,
})

const updateAlertSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1).max(120),
    query: z.string().trim().max(500).default(''),
    filters: alertFiltersSchema,
  })
  .strict()

const previewAlertSchema = z.object({
  query: z.string().trim().max(500).default(''),
  filters: alertFiltersSchema,
})

function toFilterRecord(filters: {
  workMode?: 'remote' | 'onsite' | 'hybrid'
  employmentType?: 'c2c' | 'w2' | 'c2h' | 'fulltime'
  state?: string
  city?: string
  visa?: string
  experienceMin?: number
  rateMin?: number
}) {
  const record: Record<string, string | number | boolean> = {}
  if (filters.workMode) record.workMode = filters.workMode
  if (filters.employmentType) record.employmentType = filters.employmentType
  if (filters.state) record.state = filters.state
  if (filters.city) record.city = filters.city
  if (filters.visa) record.visa = filters.visa
  if (filters.experienceMin !== undefined) record.experienceMin = filters.experienceMin
  if (filters.rateMin !== undefined) record.rateMin = filters.rateMin
  return record
}

function serializeAlert(row: {
  id: string
  name: string
  query: string
  filters: Record<string, string | number | boolean>
  active: boolean
  createdAt: Date
  updatedAt: Date
}) {
  return {
    id: row.id,
    name: row.name,
    query: row.query,
    filters: row.filters,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Web adapters over the alerts service (session-scoped; team from session only). */
export const createAlert = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createAlertSchema.parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    await assertTeamCanWrite(scope)
    const row = await createAlertRecord(scope, {
      name: data.name,
      query: data.query,
      filters: toFilterRecord(data.filters),
    })
    return serializeAlert(row)
  })

export const updateAlert = createServerFn({ method: 'POST' })
  .validator((input: unknown) => updateAlertSchema.parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    await assertTeamCanWrite(scope)
    const row = await updateAlertRecord(scope, {
      id: data.id,
      name: data.name,
      query: data.query,
      filters: toFilterRecord(data.filters),
    })
    return serializeAlert(row)
  })

export const previewAlert = createServerFn({ method: 'POST' })
  .validator((input: unknown) => previewAlertSchema.parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    // Read-only preview: deliberately no assertTeamCanWrite gate.
    const result = await previewAlertMatchesRecord(scope, {
      query: data.query,
      filters: toFilterRecord(data.filters),
    })
    return result
  })

export const previewAlertMatches = previewAlert

export const listAlerts = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const scope = await requireTeamContext()
    const rows = await listAlertRecords(scope)
    return rows.map((row) => ({
      ...serializeAlert(row),
      matchCount: row.matchCount,
      lastNotifiedAt: row.lastNotifiedAt ? row.lastNotifiedAt.toISOString() : null,
    }))
  })

export const setAlertActive = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ id: z.string().min(1), active: z.boolean() }).parse(input),
  )
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    await assertTeamCanWrite(scope)
    const row = await setAlertActiveRecord(scope, data.id, data.active)
    return serializeAlert(row)
  })

const setAllAlertsActiveSchema = z.object({ active: z.boolean() }).strict()

export const setAllAlertsActive = createServerFn({ method: 'POST' })
  .validator((input: unknown) => setAllAlertsActiveSchema.parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    await assertTeamCanWrite(scope)
    return setAllAlertsActiveRecord(scope, data.active)
  })

function serializeNotification(row: {
  id: string
  title: string
  body: string | null
  requirementId: string | null
  alertId: string | null
  readAt: Date | null
  createdAt: Date
}) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    requirementId: row.requirementId,
    alertId: row.alertId,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }
}

export const listNotifications = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({
        limit: z.number().int().min(1).max(100).default(50),
        cursor: z.string().max(500).optional(),
      })
      .default({ limit: 50 })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    const page = await listNotificationRecords(scope, data.limit, data.cursor)
    return { items: page.items.map(serializeNotification), nextCursor: page.nextCursor }
  })

export const markNotificationRead = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ notificationId: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    await assertTeamCanWrite(scope)
    const row = await markNotificationReadRecord(scope, data.notificationId)
    return serializeNotification(row)
  })

export const markAllNotificationsRead = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const scope = await requireTeamContext()
    await assertTeamCanWrite(scope)
    const count = await markAllNotificationsReadRecord(scope)
    return { count }
  })

export const hasUnreadNotifications = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const scope = await requireTeamContext()
    return hasUnreadRecords(scope)
  })

export const deleteAlert = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    await assertTeamCanWrite(scope)
    await deleteAlertRecord(scope, data.id)
    return { id: data.id }
  })


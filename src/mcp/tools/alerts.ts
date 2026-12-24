import { z } from 'zod'

import {
  createAlertRecord,
  deleteAlertRecord,
  listAlertRecords,
  listNotificationRecords,
  markAllNotificationsReadRecord,
  markNotificationReadRecord,
  setAlertActiveRecord,
  updateAlertRecord,
} from '@/features/alerts/server'

import { defineTool, id } from './shared'

const emptySchema = z.strictObject({})

const alertFilterSchema = z.union([z.string(), z.number(), z.boolean()])

const createAlertSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  query: z.string().trim().min(1).max(500),
  filters: z.record(z.string(), alertFilterSchema).default({}),
})

const updateAlertSchema = z
  .strictObject({
    alertId: id(),
    name: z.string().trim().min(1).max(120).optional(),
    query: z.string().trim().min(1).max(500).optional(),
    filters: z.record(z.string(), alertFilterSchema).optional(),
  })
  .refine((value) => value.name !== undefined || value.query !== undefined || value.filters !== undefined, {
    message: 'Pass at least one of name, query, or filters to update',
  })

const setActiveSchema = z.strictObject({
  alertId: id(),
  active: z.boolean(),
})

const deleteAlertSchema = z.strictObject({ alertId: id() })

const notificationsSchema = z.strictObject({
  limit: z.number().int().min(1).max(100).default(25),
  cursor: z.string().trim().max(500).optional(),
})

const markReadSchema = z.strictObject({ notificationId: id() })

export const alertTools = [
  defineTool({
    name: 'create_alert',
    description: 'Save a bench alert for a search query so matching jobs can notify the caller.',
    schema: createAlertSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) =>
      createAlertRecord(scope, {
        name: input.name,
        query: input.query,
        filters: input.filters,
      }),
  }),
  defineTool({
    name: 'list_alerts',
    description: 'Use this to list your alert subscriptions (active first) before creating, pausing or deleting one. Notifications arrive via list_notifications.',
    schema: emptySchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }) => listAlertRecords(scope),
  }),
  defineTool({
    name: 'update_alert',
    description:
      'Use this to edit an alert subscription name, keywords or filters in place — fields you omit keep their current values — without recreating the alert, so its notification history is kept. To pause or resume use set_alert_active instead; to remove it use delete_alert. Returns the updated alert as the service gives it.',
    schema: updateAlertSchema,
    roles: ['bsr', 'tr'],
    run: async ({ scope }, input) => {
      // The service update replaces name/query/filters wholesale, so merge
      // omitted fields from the current alert the caller owns.
      const existing = (await listAlertRecords(scope)).find((row) => row.id === input.alertId)
      if (!existing) throw new Error('Alert not found')
      return updateAlertRecord(scope, {
        id: input.alertId,
        name: input.name ?? existing.name,
        query: input.query ?? existing.query,
        filters: input.filters ?? existing.filters,
      })
    },
  }),
  defineTool({
    name: 'set_alert_active',
    description: 'Use this to pause or resume one alert subscription without deleting it. To remove it entirely use delete_alert.',
    schema: setActiveSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => setAlertActiveRecord(scope, input.alertId, input.active),
  }),
  defineTool({
    name: 'delete_alert',
    description: 'Delete an alert subscription. Existing notifications are kept.',
    schema: deleteAlertSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => deleteAlertRecord(scope, input.alertId),
  }),
  defineTool({
    name: 'list_notifications',
    description: 'List the caller’s notifications, newest first, with a cursor for the next page.',
    schema: notificationsSchema,
    roles: ['bsr', 'tr', 'consultant', 'operator'],
    run: ({ scope }, input) =>
      listNotificationRecords(scope, input.limit, input.cursor),
  }),
  defineTool({
    name: 'mark_notification_read',
    description: 'Use this to mark one of your notifications as read after list_notifications shows it. Marking read does not delete the notification record.',
    schema: markReadSchema,
    roles: ['bsr', 'tr', 'consultant', 'operator'],
    run: ({ scope }, input) => markNotificationReadRecord(scope, input.notificationId),
  }),
  defineTool({
    name: 'mark_all_notifications_read',
    description:
      'Use this to bulk-clear your unread inbox after reviewing list_notifications: marks every unread notification of yours as read and returns {count} marked. For selective marking use mark_notification_read per item instead. Marking read never deletes notification records.',
    schema: emptySchema,
    roles: ['bsr', 'tr', 'consultant', 'operator'],
    run: async ({ scope }) => ({ count: await markAllNotificationsReadRecord(scope) }),
  }),
]

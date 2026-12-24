import { dispatchAlertsForRequirement } from '@/features/alerts/server'
import { sendTrialEndingReminders, sendTrialExpiredReminders } from '@/features/billing/server'
import { getJobRecord } from '@/features/discovery/server'

type AlertQueueMessageBody = {
  teamId: string
  userId: string
  requirementId: string
}

type AlertQueueMessage = {
  body: AlertQueueMessageBody
  ack: () => void
  retry?: () => void
}

type AlertQueueScope = Parameters<typeof dispatchAlertsForRequirement>[0]

/**
 * Cloudflare Queues consumer (Workers only; registered from
 * vite.cloudflare.config.ts). Replaces the inline alert dispatch in
 * `createRequirement` when the ALERT_QUEUE binding is present: the
 * producer enqueues { teamId, userId, requirementId } and this hook
 * loads the job profile and dispatches alerts off the request path.
 * Triggered by Nitro's `cloudflare:queue` hook (preset module-handler).
 */
export default function alertQueuePlugin(nitroApp: {
  hooks: {
    hook: (
      name: string,
      handler: (payload: { batch: { messages: AlertQueueMessage[] } }) => Promise<void>,
    ) => void
  }
}) {
  nitroApp.hooks.hook('cloudflare:queue', async ({ batch }) => {
    for (const message of batch.messages) {
      try {
        const { teamId, userId, requirementId } = message.body
        // Malformed (poison) or unknown-job messages can never succeed: ack and drop.
        if (!teamId || !userId || !requirementId) {
          message.ack()
          continue
        }
        const scope = { teamId, userId } as AlertQueueScope
        const job = await getJobRecord(scope, requirementId)
        if (job) await dispatchAlertsForRequirement(scope, job)
        message.ack()
      } catch (error) {
        // Dispatch is idempotent (notification unique index), so a retry is safe.
        // Without retry(), rethrow so the platform redelivers instead of dropping.
        if (message.retry) message.retry()
        else throw error
      }
    }
  })

  // Daily trial lifecycle reminders (cron in wrangler.jsonc triggers.crons);
  // each job is best-effort so one failure cannot block the other.
  nitroApp.hooks.hook('cloudflare:scheduled', async () => {
    try {
      await sendTrialEndingReminders()
    } catch (error) {
      console.warn('[billing] trial ending reminders failed', {
        error: error instanceof Error ? error.message : 'unknown error',
      })
    }
    try {
      await sendTrialExpiredReminders()
    } catch (error) {
      console.warn('[billing] trial expired reminders failed', {
        error: error instanceof Error ? error.message : 'unknown error',
      })
    }
  })
}

import { ConsoleMailer } from './console'
import { ResendMailer } from './resend'

import type { Mailer } from './types'

export type { MailDelivery, MailMessage, Mailer } from './types'

/**
 * Pick the mail adapter from `MAIL_PROVIDER`. Feature code depends only on
 * `Mailer`, so swapping providers never touches the invite flow.
 *
 * | MAIL_PROVIDER      | adapter                        |
 * | ------------------ | ------------------------------ |
 * | unset / `console`  | console log (dev/test fallback) |
 * | `resend`           | Resend HTTP API                |
 */
export function getMailer(env: NodeJS.ProcessEnv = process.env): Mailer {
  const provider = (env.MAIL_PROVIDER ?? 'console').trim().toLowerCase()
  if (!provider || provider === 'console') return new ConsoleMailer()
  if (provider === 'resend') {
    if (!env.RESEND_API_KEY) throw new Error('MAIL_PROVIDER=resend needs RESEND_API_KEY')
    return new ResendMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM ?? 'Project S <no-reply@localhost>' })
  }
  throw new Error(`MAIL_PROVIDER '${provider}' is not supported. Use 'console' or 'resend'.`)
}

export { ConsoleMailer } from './console'
export { ResendMailer } from './resend'

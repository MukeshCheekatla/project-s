import type { MailDelivery, Mailer, MailMessage } from './types'

/**
 * Dev/test fallback when no provider is configured: log the message (the
 * invite text carries the accept link) instead of delivering it.
 */
export class ConsoleMailer implements Mailer {
  constructor(private readonly log: (line: string) => void = console.log) {}

  async send(message: MailMessage): Promise<MailDelivery> {
    this.log(`[mail:console] to=${message.to} subject="${message.subject}"`)
    this.log(message.text)
    return 'logged'
  }
}

import type { MailDelivery, Mailer, MailMessage } from './types'

/**
 * Resend HTTP adapter (plain fetch, no SDK). The raw invite token only ever
 * travels in the message body, never in logs or error text.
 */
export class ResendMailer implements Mailer {
  constructor(
    private readonly options: { apiKey: string; from: string; fetchImpl?: typeof fetch },
  ) {}

  async send(message: MailMessage): Promise<MailDelivery> {
    const fetchImpl = this.options.fetchImpl ?? fetch
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.options.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      }),
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(
        `Mail provider rejected the message (${response.status})${detail ? ': ' + detail.slice(0, 200) : ''}`,
      )
    }
    return 'sent'
  }
}

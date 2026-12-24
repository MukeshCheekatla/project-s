/** Shared mail contract. Leaf module so adapters never import the barrel. */
export type MailMessage = { to: string; subject: string; text: string; html?: string }

/** What actually happened: a provider accepted it, or only the dev log ran. */
export type MailDelivery = 'sent' | 'logged'

export interface Mailer {
  send(message: MailMessage): Promise<MailDelivery>
}

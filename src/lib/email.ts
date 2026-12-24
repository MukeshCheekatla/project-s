/**
 * Transactional email. Providers, in order:
 * 1. Cloudflare Workers send_email binding (EMAIL, Nitro __env__):
 *    free-plan sends only reach verified destination addresses from a
 *    routing domain; local wrangler dev simulates delivery to files.
 * 2. Resend REST API (plain fetch, Workers-safe), when configured.
 * Env-gated and never throws: auth flows must not fail because mail is
 * unconfigured or the provider is down. Message bodies can carry a
 * reset/invite token, so logs here only ever include to/subject/status.
 */
import { ConsoleMailer } from './mail/console'

export type SendEmailInput = {
  to: string
  subject: string
  text: string
  html?: string
}

export type SendEmailResult =
  | { sent: true }
  | { sent: false; reason: 'not-configured' }
  | { sent: false }

type CloudflareEmailBinding = {
  send: (message: {
    from: string | { name: string; email: string }
    to: string
    subject: string
    text: string
    html?: string
  }) => Promise<unknown>
}

function cloudflareBinding(): CloudflareEmailBinding | undefined {
  const env = (globalThis as { __env__?: { EMAIL?: unknown } }).__env__
  const binding = env?.EMAIL as CloudflareEmailBinding | undefined
  return binding && typeof binding.send === 'function' ? binding : undefined
}

/** Display Name <addr@x> -> { name, email }; bare address -> { name: null, email }. */
function parseFromAddress(from: string): { name: string | null; email: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from)
  if (match) {
    const name = match[1]!.trim().replace(/^"|"$/g, '')
    return { name: name || null, email: match[2]!.trim() }
  }
  return { name: null, email: from.trim() }
}

async function sendViaCloudflare(
  input: SendEmailInput,
  fromRaw: string,
  binding: CloudflareEmailBinding,
): Promise<SendEmailResult> {
  const { name, email } = parseFromAddress(fromRaw)
  if (!email.includes('@')) {
    console.warn('[email] cloudflare: from address has no mailbox; skipping send', {
      to: input.to,
      subject: input.subject,
    })
    return { sent: false, reason: 'not-configured' }
  }
  try {
    await binding.send({
      from: name ? { name, email } : email,
      to: input.to,
      subject: input.subject,
      text: input.text,
      ...(input.html ? { html: input.html } : {}),
    })
    return { sent: true }
  } catch (error) {
    console.warn('[email] cloudflare send failed', {
      to: input.to,
      subject: input.subject,
      error: error instanceof Error ? error.message : 'unknown error',
    })
    return { sent: false }
  }
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  // EMAIL_FROM is the current name; MAIL_FROM is the earlier invite-mail one.
  const from = (process.env.EMAIL_FROM || process.env.MAIL_FROM)?.trim()
  const provider = process.env.MAIL_PROVIDER?.trim().toLowerCase()
  const binding = cloudflareBinding()

  if (provider === 'cloudflare' || (!provider && binding)) {
    if (!from || !binding) {
      console.warn('[email] cloudflare not configured; skipping send', {
        to: input.to,
        subject: input.subject,
      })
      return { sent: false, reason: 'not-configured' }
    }
    return sendViaCloudflare(input, from, binding)
  }

  const apiKey = process.env.RESEND_API_KEY?.trim()
  if (!apiKey || !from) {
    // Local dev fallback: with no provider configured, log the full
    // message (verification/invite links included) so the flow can be
    // completed from the terminal. Development only - production keeps
    // the to/subject/status-only logging below because bodies carry
    // single-use tokens.
    if (provider === 'console' || process.env.NODE_ENV === 'development') {
      await new ConsoleMailer().send({
        to: input.to,
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
      })
      return { sent: true }
    }
    console.warn('[email] not configured; skipping send', {
      to: input.to,
      subject: input.subject,
    })
    return { sent: false, reason: 'not-configured' }
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: input.to,
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
      }),
    })
    if (!response.ok) {
      console.warn('[email] provider rejected send', {
        to: input.to,
        subject: input.subject,
        status: response.status,
      })
      return { sent: false }
    }
    return { sent: true }
  } catch (error) {
    console.warn('[email] send failed', {
      to: input.to,
      subject: input.subject,
      error: error instanceof Error ? error.message : 'unknown error',
    })
    return { sent: false }
  }
}

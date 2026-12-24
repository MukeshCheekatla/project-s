import { PRODUCT_ROLE_LABELS, type InvitationProductRole } from './invitation-contract'

export type InvitationEmailInput = {
  teamName: string
  inviterName: string
  productRole: InvitationProductRole
  acceptUrl: string
  expiresAt: Date
}

export type InvitationEmail = { subject: string; text: string; html: string }

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Interpolated names are user data: escape them wherever they reach HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char)
}

const expiresFormat = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

/**
 * One template for both bodies. The raw token appears only inside the accept
 * link; the text version is what the console fallback prints.
 */
export function renderInvitationEmail(input: InvitationEmailInput): InvitationEmail {
  const persona = PRODUCT_ROLE_LABELS[input.productRole]
  const expires = `${expiresFormat.format(input.expiresAt)} UTC`
  const subject = `You're invited to join ${input.teamName} on Project S`

  const text = [
    'Hi,',
    '',
    `${input.inviterName} invited you to join ${input.teamName} on Project S as ${persona}.`,
    '',
    `Accept your invite: ${input.acceptUrl}`,
    '',
    `This link expires on ${expires} and can be used once. If you weren't expecting this, you can ignore this email.`,
  ].join('\n')

  const teamName = escapeHtml(input.teamName)
  const inviterName = escapeHtml(input.inviterName)
  const href = escapeHtml(input.acceptUrl)
  const html = [
    '<div>',
    '<p>Hi,</p>',
    `<p>${inviterName} invited you to join ${teamName} on Project S as ${escapeHtml(persona)}.</p>`,
    `<p><a href="${href}">Accept invite</a></p>`,
    `<p>Or paste this link into your browser:<br />${href}</p>`,
    `<p>This link expires on ${escapeHtml(expires)} and can be used once. If you weren't expecting this, you can ignore this email.</p>`,
    '</div>',
  ].join('\n')

  return { subject, text, html }
}

/**
 * BSRs and TRs sign up with their company mailbox. Personal mailboxes are
 * rejected before an account exists; the domain is the company identity.
 */

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'ymail.com',
  'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com',
  'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'yandex.com',
  'zoho.com', 'rediffmail.com', '163.com', 'qq.com',
])

/**
 * Testing escape hatch: when PROJECTS_SKIP_EMAIL_VERIFICATION=1, signup is
 * not gated on clicking a verification link — company membership lands
 * immediately and login is plain email+password. The company-email rule
 * above still applies. Off by default; enable only where mail delivery is
 * not yet trustworthy for testers (see wrangler.jsonc vars / docs).
 */
export function skipEmailVerification(
  envValue: string | undefined = process.env.PROJECTS_SKIP_EMAIL_VERIFICATION,
): boolean {
  const value = envValue?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function emailDomain(email: string): string {
  const normalized = normalizeEmail(email)
  const at = normalized.lastIndexOf('@')
  if (at <= 0 || at === normalized.length - 1) throw new Error('A valid email is required')
  return normalized.slice(at + 1)
}

export function isCompanyEmail(email: string): boolean {
  try {
    const domain = emailDomain(email)
    if (!domain.includes('.')) return false
    return !FREE_EMAIL_DOMAINS.has(domain)
  } catch {
    return false
  }
}

/** "acme-consulting.com" -> "Acme Consulting"; safe for a default company name. */
export function companyNameFromDomain(domain: string): string {
  const base = domain.split('.').slice(0, -1).join('.') || domain
  return base
    .split(/[.-]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .slice(0, 60)
}

export function assertCompanyEmail(email: string): string {
  const domain = emailDomain(email)
  if (FREE_EMAIL_DOMAINS.has(domain)) {
    throw new Error('Use your company email, not a personal mailbox')
  }
  if (!isCompanyEmail(email)) {
    throw new Error('Use a valid company email address')
  }
  return domain
}

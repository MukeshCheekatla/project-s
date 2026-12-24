/**
 * Portable consultant identity (backlog B1). The same resume file, email or
 * phone number resolves to one identity key. No global registry: keys are
 * compared only inside a team or inside an imported provenance bundle.
 */

export type IdentityInput = {
  fullName?: string | null
  email?: string | null
  phone?: string | null
  resumeSha256?: string | null
  linkedin?: string | null
}

export function normalizeEmail(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

export function normalizePhone(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '')
  return digits.length > 10 ? digits.slice(-10) : digits
}

export function normalizeResumeHash(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

/**
 * Canonical consultant LinkedIn profile URL: `https://www.linkedin.com/in/<slug>`.
 * Accepts http/https, www./m./country subdomains, a missing scheme, trailing
 * slashes and query/fragment noise. Company, jobs and school pages and every
 * non-LinkedIn host normalize to ''. Name/handle-only input is not a URL and
 * also normalizes to ''.
 */
export function normalizeLinkedinUrl(value: string | null | undefined): string {
  const raw = (value ?? '').trim()
  if (!raw || /\s/.test(raw)) return ''
  const withScheme = /^https?:\/\//i.test(raw)
    ? raw
    : raw.startsWith('//')
      ? 'https:' + raw
      : 'https://' + raw
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return ''
  }
  if (url.username || url.password) return ''
  const host = url.hostname.toLowerCase()
  if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) return ''
  const segments = url.pathname.split('/').filter(Boolean)
  if (segments[0]?.toLowerCase() !== 'in' || segments.length < 2) return ''
  let slug: string
  try {
    slug = decodeURIComponent(segments[1] as string).toLowerCase()
  } catch {
    return ''
  }
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug)) return ''
  return 'https://www.linkedin.com/in/' + slug
}

/** Slug part of a canonical LinkedIn URL ('' when the value is not a profile URL). */
export function linkedinSlug(value: string | null | undefined): string {
  const canonical = normalizeLinkedinUrl(value)
  return canonical ? canonical.slice('https://www.linkedin.com/in/'.length) : ''
}

/** All comparable keys for an identity. Priority is resume, then LinkedIn, then email, then phone. */
export function identityKeys(input: IdentityInput): string[] {
  const keys: string[] = []
  const resume = normalizeResumeHash(input.resumeSha256)
  const linkedin = linkedinSlug(input.linkedin)
  const email = normalizeEmail(input.email)
  const phone = normalizePhone(input.phone)
  if (resume) keys.push('resume:' + resume)
  if (linkedin) keys.push('linkedin:' + linkedin)
  if (email) keys.push('email:' + email)
  if (phone) keys.push('phone:' + phone)
  return [...new Set(keys)]
}

export function primaryIdentityKey(input: IdentityInput): string | null {
  return identityKeys(input)[0] ?? null
}

/** True when any key is shared. Never compares free-text names. */
export function identitiesMatch(a: IdentityInput, b: IdentityInput): boolean {
  const other = new Set(identityKeys(b))
  return identityKeys(a).some((key) => other.has(key))
}

export async function sha256Hex(content: string | Uint8Array): Promise<string> {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

import { z } from 'zod'

/** A shared profile is complete only when both URL fields hold a value. Derived, never stored. */
export function isCompanyProfileComplete(profile: {
  websiteUrl: string | null
  linkedinUrl: string | null
}): boolean {
  return Boolean(profile.websiteUrl?.trim() && profile.linkedinUrl?.trim())
}

/**
 * Normalize a company URL to its absolute stored form: trim, default to https,
 * accept only http(s), reject credentials and dotless hosts, drop the fragment
 * and a bare trailing slash. Returns null when the value is not a usable URL.
 */
export function normalizeCompanyUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  if (!url.hostname.includes('.')) return null
  url.hash = ''
  const text = url.toString()
  return url.pathname === '/' && !url.search ? text.slice(0, -1) : text
}

/** The LinkedIn field must point at linkedin.com (any path, optional www). */
export function isLinkedInUrl(value: string): boolean {
  const normalized = normalizeCompanyUrl(value)
  if (!normalized) return false
  try {
    const host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, '')
    return host === 'linkedin.com'
  } catch {
    return false
  }
}

const urlText = z.string().trim().min(1, 'Required').max(2048)

/** Server boundary for the shared company profile. Only the two URLs are accepted. */
export const companyProfileInputSchema = z
  .object({ websiteUrl: urlText, linkedinUrl: urlText })
  .superRefine((value, ctx) => {
    if (!normalizeCompanyUrl(value.websiteUrl)) {
      ctx.addIssue({ code: 'custom', path: ['websiteUrl'], message: 'Enter a valid website URL' })
    }
    const linkedin = normalizeCompanyUrl(value.linkedinUrl)
    if (!linkedin) {
      ctx.addIssue({ code: 'custom', path: ['linkedinUrl'], message: 'Enter a valid LinkedIn URL' })
    } else if (!isLinkedInUrl(linkedin)) {
      ctx.addIssue({
        code: 'custom',
        path: ['linkedinUrl'],
        message: 'The LinkedIn URL must be on linkedin.com',
      })
    }
  })
  .transform((value) => ({
    websiteUrl: normalizeCompanyUrl(value.websiteUrl)!,
    linkedinUrl: normalizeCompanyUrl(value.linkedinUrl)!,
  }))

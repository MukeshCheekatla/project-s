import { describe, expect, it } from 'vitest'

import {
  companyProfileInputSchema,
  isCompanyProfileComplete,
  isLinkedInUrl,
  normalizeCompanyUrl,
} from './company-profile'

describe('normalizeCompanyUrl', () => {
  it.each([
    [' https://Acme.com/ ', 'https://acme.com'],
    ['acme.com', 'https://acme.com'],
    ['http://acme.com/about?x=1#team', 'http://acme.com/about?x=1'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeCompanyUrl(input)).toBe(expected)
  })

  it.each([
    'javascript:alert(1)',
    'ftp://acme.com',
    'https://user:pass@acme.com',
    'https://localhost',
    '',
  ])('rejects %s', (input) => {
    expect(normalizeCompanyUrl(input)).toBeNull()
  })
})

describe('isLinkedInUrl', () => {
  it('accepts linkedin.com hosts with or without a scheme', () => {
    expect(isLinkedInUrl('linkedin.com/company/acme')).toBe(true)
    expect(isLinkedInUrl('https://www.linkedin.com/company/acme/')).toBe(true)
  })

  it('rejects lookalike and unrelated hosts', () => {
    for (const value of [
      'https://linkedin.com.evil.test/company/acme',
      'https://lnkd.in/abc',
      'https://example.com/linkedin.com',
    ]) {
      expect(isLinkedInUrl(value)).toBe(false)
    }
  })
})

describe('isCompanyProfileComplete', () => {
  it('is false when either value is missing or blank', () => {
    expect(
      isCompanyProfileComplete({ websiteUrl: null, linkedinUrl: 'https://linkedin.com/company/acme' }),
    ).toBe(false)
    expect(
      isCompanyProfileComplete({ websiteUrl: 'https://acme.com', linkedinUrl: null }),
    ).toBe(false)
    expect(
      isCompanyProfileComplete({ websiteUrl: '  ', linkedinUrl: 'https://linkedin.com/company/acme' }),
    ).toBe(false)
  })

  it('is true when both values are present', () => {
    expect(
      isCompanyProfileComplete({ websiteUrl: 'https://acme.com', linkedinUrl: ' https://linkedin.com ' }),
    ).toBe(true)
  })
})

function issuePaths(input: unknown): string[] {
  const result = companyProfileInputSchema.safeParse(input)
  expect(result.success).toBe(false)
  return result.success ? [] : result.error.issues.map((issue) => String(issue.path[0]))
}

describe('companyProfileInputSchema', () => {
  it('requires both fields', () => {
    const paths = issuePaths({ websiteUrl: '', linkedinUrl: '' })
    expect(paths).toContain('websiteUrl')
    expect(paths).toContain('linkedinUrl')
  })

  it('rejects an invalid website but keeps a valid LinkedIn', () => {
    expect(
      issuePaths({ websiteUrl: 'ftp://acme.com', linkedinUrl: 'https://linkedin.com/company/acme' }),
    ).toEqual(['websiteUrl'])
  })

  it('rejects a LinkedIn URL on another host', () => {
    expect(
      issuePaths({ websiteUrl: 'acme.com', linkedinUrl: 'https://example.com/company/acme' }),
    ).toEqual(['linkedinUrl'])
  })

  it('returns the normalized values', () => {
    expect(
      companyProfileInputSchema.parse({ websiteUrl: ' acme.com ', linkedinUrl: 'linkedin.com/company/acme' }),
    ).toEqual({
      websiteUrl: 'https://acme.com',
      linkedinUrl: 'https://linkedin.com/company/acme',
    })
  })
})

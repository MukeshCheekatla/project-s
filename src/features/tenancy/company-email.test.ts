import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  assertCompanyEmail,
  companyNameFromDomain,
  emailDomain,
  isCompanyEmail,
  skipEmailVerification,
} from './company-email'
import { assertSignupProductRole, companyIdForDomain, parseSignupProductRole } from './company-signup'

describe('company email gate', () => {
  it('accepts a company mailbox and extracts its domain', () => {
    expect(isCompanyEmail('Recruiter@Acme-Consulting.com')).toBe(true)
    expect(emailDomain('Recruiter@Acme-Consulting.com')).toBe('acme-consulting.com')
    expect(assertCompanyEmail('person@acme.com')).toBe('acme.com')
  })

  it('rejects personal mailboxes used by BSRs and TRs to avoid spam', () => {
    for (const email of ['a@gmail.com', 'b@yahoo.com', 'c@outlook.com', 'd@proton.me']) {
      expect(isCompanyEmail(email)).toBe(false)
      expect(() => assertCompanyEmail(email)).toThrow(/company email/i)
    }
  })

  it('rejects malformed addresses', () => {
    expect(isCompanyEmail('not-an-email')).toBe(false)
    expect(() => assertCompanyEmail('not-an-email')).toThrow()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('testing mode: skip-email-verification parses only explicit truthy values', () => {
    for (const value of ['1', 'true', ' TRUE ', 'yes']) {
      expect(skipEmailVerification(value)).toBe(true)
    }
    for (const value of ['', '0', 'false', 'on', 'anything']) {
      expect(skipEmailVerification(value)).toBe(false)
    }
    // No argument reads the environment (unset locally in CI; stubbed here).
    vi.stubEnv('PROJECTS_SKIP_EMAIL_VERIFICATION', '1')
    expect(skipEmailVerification()).toBe(true)
    vi.stubEnv('PROJECTS_SKIP_EMAIL_VERIFICATION', '')
    expect(skipEmailVerification()).toBe(false)
  })

  it('derives a readable company name and a stable company id from the domain', () => {
    expect(companyNameFromDomain('acme-consulting.com')).toBe('Acme Consulting')
    expect(companyIdForDomain('acme.com')).toBe(companyIdForDomain('acme.com'))
    expect(companyIdForDomain('acme.com')).not.toBe(companyIdForDomain('other.com'))
  })

  it('one employer signup: no desk choice required, legacy bsr/tr still parse', () => {
    // New employer accounts carry no product role (null = every desk).
    for (const value of [undefined, null, '']) {
      expect(parseSignupProductRole(value)).toBeNull()
      expect(() => assertSignupProductRole(value)).toThrow(/bsr.*tr/i)
    }
    expect(parseSignupProductRole('bsr')).toBe('bsr')
    expect(parseSignupProductRole('tr')).toBe('tr')
    expect(assertSignupProductRole('bsr')).toBe('bsr')
    expect(assertSignupProductRole('tr')).toBe('tr')
    for (const value of ['owner', 'operator', 'admin', 'employer']) {
      expect(() => parseSignupProductRole(value)).toThrow(/bsr.*tr/i)
    }
  })
})

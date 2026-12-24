import { describe, expect, it } from 'vitest'

import { postSignupTarget, returnToSearch, safeReturnTo } from './return-to'

const requirementId = '0d9a9f44-6b1e-4c5a-9a0e-2f0f1a2b3c4d'

describe('safeReturnTo', () => {
  it('accepts same-origin internal paths and keeps their query', () => {
    expect(safeReturnTo('/jobs?q=java')).toBe('/jobs?q=java')
    expect(safeReturnTo('/jobs/' + requirementId)).toBe('/jobs/' + requirementId)
    expect(safeReturnTo('/jobs')).toBe('/jobs')
    expect(safeReturnTo('/jobs/senior-java-developer')).toBe('/jobs/senior-java-developer')
    expect(safeReturnTo('/jobs/manage')).toBe('/jobs/manage')
    expect(safeReturnTo('/my-jobs')).toBe('/my-jobs')
    expect(safeReturnTo('  /matches?requirementId=abc  ')).toBe('/matches?requirementId=abc')
  })

  it('accepts the claimed-consultant pages and keeps their query', () => {
    expect(safeReturnTo('/my-profile')).toBe('/my-profile')
    expect(safeReturnTo('/claim')).toBe('/claim')
    expect(safeReturnTo('/claim?token=abc')).toBe('/claim?token=abc')
  })

  it('rejects look-alike prefixes of allowed paths (segment-aware matching)', () => {
    expect(safeReturnTo('/my-profile-evil')).toBeUndefined()
    expect(safeReturnTo('/my-profiles')).toBeUndefined()
    expect(safeReturnTo('/claim-evil')).toBeUndefined()
    expect(safeReturnTo('/jobs-evil')).toBeUndefined()
  })

  it('drops the hash and keeps the query', () => {
    expect(safeReturnTo('/jobs?q=java#results')).toBe('/jobs?q=java')
  })

  it('rejects external, protocol-relative and scheme values', () => {
    for (const value of [
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '#frag',
      'jobs',
    ]) {
      expect(safeReturnTo(value), value).toBeUndefined()
    }
  })

  it('rejects auth pages so returnTo cannot loop', () => {
    expect(safeReturnTo('/login')).toBeUndefined()
    expect(safeReturnTo('/login?returnTo=/jobs')).toBeUndefined()
    expect(safeReturnTo('/all-jobs')).toBeUndefined()
    expect(safeReturnTo('/requirements/' + requirementId)).toBeUndefined()
    expect(safeReturnTo('/signup')).toBeUndefined()
    expect(safeReturnTo('/api/public/requirements')).toBeUndefined()
    expect(safeReturnTo('/auth/callback')).toBeUndefined()
  })

  it('rejects control characters and values over 512 characters', () => {
    expect(safeReturnTo('/jobs\u0000')).toBeUndefined()
    expect(safeReturnTo('/jobs\u001f?q=x')).toBeUndefined()
    expect(safeReturnTo('/jobs?q=' + 'a'.repeat(520))).toBeUndefined()
  })

  it('rejects non-strings', () => {
    expect(safeReturnTo(undefined)).toBeUndefined()
    expect(safeReturnTo(null)).toBeUndefined()
    expect(safeReturnTo(['/jobs'])).toBeUndefined()
  })
})

describe('postSignupTarget', () => {
  it('sends pending auto-join users to the shell waiting screen', () => {
    expect(postSignupTarget(true)).toBe('/dashboard')
  })

  it('sends everyone else to onboarding', () => {
    expect(postSignupTarget(false)).toBe('/onboarding')
  })
})

describe('returnToSearch', () => {
  it('keeps a safe target and drops everything else', () => {
    expect(returnToSearch({ returnTo: '/jobs?q=java' })).toEqual({ returnTo: '/jobs?q=java' })
    expect(returnToSearch({ returnTo: 'https://evil.test' })).toEqual({})
    expect(returnToSearch({})).toEqual({})
  })
})

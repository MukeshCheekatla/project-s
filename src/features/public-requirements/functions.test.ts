import { describe, expect, it } from 'vitest'

import { parsePublicRequirementFilters } from '@/api/public'

import { RATE_WINDOW } from '@/lib/rate-limit'

import {
  clientIpFromHeaders,
  DEFAULT_REQUIREMENT_FILTERS,
  PUBLIC_JOB_DETAIL_LIMIT_PER_HOUR,
  PUBLIC_JOB_DETAIL_WINDOW_MS,
  PUBLIC_JOB_LIST_LIMIT_PER_HOUR,
  PUBLIC_JOB_LIST_WINDOW_MS,
  publicJobDetailRateLimitKey,
  publicJobListRateLimitKey,
  requirementFiltersSchema,
} from './functions'

describe('requirementFiltersSchema', () => {
  it('defaults skills to an empty string', () => {
    expect(requirementFiltersSchema.parse({}).skills).toBe('')
    expect(DEFAULT_REQUIREMENT_FILTERS.skills).toBe('')
  })

  it('defaults company to an empty string and passes it through to the public API parser', () => {
    expect(requirementFiltersSchema.parse({}).company).toBe('')
    expect(DEFAULT_REQUIREMENT_FILTERS.company).toBe('')
    const parsed = requirementFiltersSchema.parse({ company: 'Acme Staffing' })
    expect(parsePublicRequirementFilters({ company: parsed.company }).company).toBe('Acme Staffing')
    expect(parsePublicRequirementFilters({}).company).toBe('')
  })

  it('passes the skills CSV through to the public API parser', () => {
    const parsed = requirementFiltersSchema.parse({ skills: 'Java, Spring Boot' })
    expect(parsePublicRequirementFilters({ skills: parsed.skills }).skills).toEqual([
      'java',
      'spring boot',
    ])
  })

  it('round-trips the defaults through a URLSearchParams', () => {
    const defaults = requirementFiltersSchema.parse({})
    const params = new URLSearchParams(
      Object.entries(defaults).map(([key, value]) => [key, String(value)]),
    )
    expect(requirementFiltersSchema.parse(Object.fromEntries(params))).toEqual(defaults)
  })
})

// Handlers are server fns and are not invoked here (that would also need
// request headers and would consume the process-wide limiter); pin the
// keys/limits/IP extraction they enforce.
describe('public job rate limits', () => {
  it('builds per-IP detail and list keys', () => {
    expect(publicJobDetailRateLimitKey('1.2.3.4')).toBe('public-job-detail:1.2.3.4')
    expect(publicJobListRateLimitKey('1.2.3.4')).toBe('public-job-list:1.2.3.4')
  })

  it('caps detail at 60/hour/ip and lists at 120/hour/ip', () => {
    expect(PUBLIC_JOB_DETAIL_LIMIT_PER_HOUR).toBe(120)
    expect(PUBLIC_JOB_LIST_LIMIT_PER_HOUR).toBe(600)
    expect(PUBLIC_JOB_DETAIL_WINDOW_MS).toBe(RATE_WINDOW.hour)
    expect(PUBLIC_JOB_LIST_WINDOW_MS).toBe(RATE_WINDOW.hour)
  })

  it('extracts client IP from x-forwarded-for first hop, then x-real-ip, else unknown', () => {
    expect(clientIpFromHeaders(new Headers({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }))).toBe('1.2.3.4')
    expect(clientIpFromHeaders(new Headers({ 'x-forwarded-for': '  1.2.3.4  ' }))).toBe('1.2.3.4')
    expect(clientIpFromHeaders(new Headers({ 'x-real-ip': '9.9.9.9' }))).toBe('9.9.9.9')
    expect(clientIpFromHeaders(new Headers())).toBe('unknown')
    // Empty forwarded value falls through to x-real-ip.
    expect(clientIpFromHeaders(new Headers({ 'x-forwarded-for': ' ', 'x-real-ip': '9.9.9.9' }))).toBe('9.9.9.9')
  })
})

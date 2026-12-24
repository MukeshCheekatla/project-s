import { describe, expect, it, vi } from 'vitest'

import {
  createRateLimiter,
  handlePublicRequest,
  projectPublicRequirement,
  resolvePublicRequirementSlugOrId,
  type PublicRequirementSource,
} from './public'

const source: PublicRequirementSource = {
  id: 'req-public-1',
  title: 'Senior Java Developer',
  skills: ['Java', 'Spring Boot'],
  workMode: 'remote',
  employmentType: 'c2c',
  rateUsd: 95,
  experienceMin: 5,
  experienceMax: 8,
  workAuthorization: 'H1B',
  description: 'Build public services',
  location: 'Dallas, TX',
  expiresAt: new Date('2026-12-31T00:00:00.000Z'),
  publishedAt: new Date('2026-12-01T00:00:00.000Z'),
  status: 'status-sentinel',
  teamId: 'team-sentinel',
  createdById: 'user-sentinel',
  recruiterEmail: 'mail-sentinel@acme.test',
  notes: 'note-sentinel',
  source: 'source-sentinel',
  slug: 'slug-sentinel',
}

const PUBLIC_KEYS = [
  'id',
  'title',
  'skills',
  'workMode',
  'employmentType',
  'rateUsd',
  'experienceMin',
  'experienceMax',
  'workAuthorization',
  'description',
  'location',
  'expiresAt',
  'publishedAt',
  'slug',
  'postedBy',
  'postedByCompany',
]

describe('projectPublicRequirement', () => {
  it('returns exactly the allowlist keys', () => {
    expect(Object.keys(projectPublicRequirement(source)).sort()).toEqual([...PUBLIC_KEYS].sort())
  })

  it('never serializes internal or private fields', () => {
    const serialized = JSON.stringify(projectPublicRequirement(source))
    for (const sentinel of [
      'team-sentinel',
      'user-sentinel',
      'mail-sentinel',
      'note-sentinel',
      'source-sentinel',
      'status-sentinel',
    ]) {
      expect(serialized).not.toContain(sentinel)
    }
  })

  it('turns a null skill list and dates into the public shape', () => {
    const projected = projectPublicRequirement({
      ...source,
      skills: null,
      expiresAt: null,
      publishedAt: null,
    })
    expect(projected.skills).toEqual([])
    expect(projected.expiresAt).toBeNull()
    expect(projected.publishedAt).toBeNull()
  })
})

describe('projectPublicRequirement contact fields', () => {
  const poster = {
    name: 'Ada Recruiter',
    email: 'ada@example.test',
    linkedin: 'https://www.linkedin.com/in/ada-recruiter',
  }
  const company = {
    name: 'Acme Staffing',
    websiteUrl: 'https://acme.example.test',
    linkedinUrl: 'https://www.linkedin.com/company/acme-staffing',
  }

  it('exposes poster and company contact details from joined rows', () => {
    const projected = projectPublicRequirement(
      { ...source, recruiterEmail: 'preferred-contact@example.test' },
      { poster, company },
    )
    expect(projected.postedBy).toEqual({
      name: 'Ada Recruiter',
      email: 'preferred-contact@example.test',
      linkedinUrl: 'https://www.linkedin.com/in/ada-recruiter',
    })
    expect(projected.postedByCompany).toEqual({
      name: 'Acme Staffing',
      websiteUrl: 'https://acme.example.test',
      linkedinUrl: 'https://www.linkedin.com/company/acme-staffing',
    })
  })

  it('falls back to the poster email when recruiterEmail is absent', () => {
    const projected = projectPublicRequirement(
      { ...source, recruiterEmail: null },
      { poster, company },
    )
    expect(projected.postedBy?.email).toBe('ada@example.test')
  })

  it('hides the whole poster block when the poster is no longer a team member', () => {
    const projected = projectPublicRequirement(
      { ...source, recruiterEmail: 'preferred-contact@example.test' },
      { poster, company, posterIsActiveMember: false },
    )
    expect(projected.postedBy).toBeNull()
    expect(projected.postedByCompany).toEqual({
      name: 'Acme Staffing',
      websiteUrl: 'https://acme.example.test',
      linkedinUrl: 'https://www.linkedin.com/company/acme-staffing',
    })
    const serialized = JSON.stringify(projected)
    expect(serialized).not.toContain('preferred-contact@example.test')
    expect(serialized).not.toContain('ada-recruiter')
  })

  it('keeps internal fields private even when contact rows are present', () => {
    const serialized = JSON.stringify(projectPublicRequirement(source, { poster, company }))
    for (const sentinel of [
      'team-sentinel',
      'user-sentinel',
      'note-sentinel',
      'source-sentinel',
      'status-sentinel',
    ]) {
      expect(serialized).not.toContain(sentinel)
    }
  })

  it('returns null contacts when no poster or company row was joined', () => {
    const projected = projectPublicRequirement(source)
    expect(projected.postedBy).toBeNull()
    expect(projected.postedByCompany).toBeNull()
  })
})

describe('resolvePublicRequirementSlugOrId', () => {
  const UUID = '123e4567-e89b-12d3-a456-426614174000'

  it('prefers a slug match and never looks up by id', async () => {
    const byIdCalls: string[] = []
    const row = await resolvePublicRequirementSlugOrId(
      'senior-java-dev',
      async () => ({ id: 'slug-row' }),
      async (id) => { byIdCalls.push(id); return { id: 'id-row' } },
    )
    expect(row).toEqual({ id: 'slug-row' })
    expect(byIdCalls).toEqual([])
  })

  it('falls back to id for a UUID-shaped value with no slug match', async () => {
    const row = await resolvePublicRequirementSlugOrId(
      UUID,
      async () => null,
      async (id) => ({ id }),
    )
    expect(row).toEqual({ id: UUID })
  })

  it('does not look up by id for a non-UUID slug miss', async () => {
    const byIdCalls: string[] = []
    const row = await resolvePublicRequirementSlugOrId(
      'no-such-job',
      async () => null,
      async (id) => { byIdCalls.push(id); return { id } },
    )
    expect(row).toBeNull()
    expect(byIdCalls).toEqual([])
  })

  it('returns null when neither slug nor id matches', async () => {
    const row = await resolvePublicRequirementSlugOrId(
      UUID,
      async () => null,
      async () => null,
    )
    expect(row).toBeNull()
  })
})

describe('handlePublicRequest', () => {
  it('rejects a method other than GET or HEAD', async () => {
    const response = await handlePublicRequest({ method: 'POST', url: '/api/public/requirements' })
    expect(response.status).toBe(405)
    expect(response.headers.allow).toBe('GET, HEAD')
  })

  it('rejects malformed filters before listing', async () => {
    const response = await handlePublicRequest(
      { method: 'GET', url: '/api/public/requirements?workMode=teleport', clientIp: '10.0.0.1' },
      { limiter: createRateLimiter({ limit: 10, windowMs: 60_000 }) },
    )
    expect(response.status).toBe(400)
    expect(JSON.parse(response.body).error.code).toBe('invalid_filters')
  })

  it('rate limits repeated callers and reports retry-after', async () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => 1_000 })
    const deps = { limiter, list: async () => [] }
    const first = await handlePublicRequest(
      { method: 'GET', url: '/api/public/requirements', clientIp: '10.0.0.2' },
      deps,
    )
    expect(first.status).toBe(200)
    const second = await handlePublicRequest(
      { method: 'GET', url: '/api/public/requirements', clientIp: '10.0.0.2' },
      deps,
    )
    expect(second.status).toBe(429)
    expect(second.headers['retry-after']).toBe('60')
  })

  it('keys the limiter by cf-connecting-ip, ignoring a spoofed x-forwarded-for', async () => {
    const keys: string[] = []
    const response = await handlePublicRequest(
      {
        method: 'GET',
        url: '/api/public/requirements',
        headers: new Headers({ 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1' }),
      },
      {
        limiter: {
          check: (key: string) => {
            keys.push(key)
            return { allowed: true, remaining: 9, retryAfterMs: 0 }
          },
        },
        list: async () => [],
      },
    )
    expect(response.status).toBe(200)
    expect(keys).toEqual(['203.0.113.9'])
  })

  it('returns a generic 500 without leaking the thrown error', async () => {
    const secret = 'pg connection failed postgres://user:hunter2@db.internal:5432/prod'
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const response = await handlePublicRequest(
        { method: 'GET', url: '/api/public/requirements', clientIp: '10.0.0.3' },
        {
          limiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
          list: async () => {
            throw new Error(secret)
          },
        },
      )
      expect(response.status).toBe(500)
      expect(JSON.parse(response.body).error.code).toBe('internal_error')
      expect(response.body).not.toContain(secret)
      expect(response.body).not.toContain('hunter2')
      expect(errorSpy).toHaveBeenCalled()
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('validation errors do not echo the submitted value', async () => {
    const response = await handlePublicRequest(
      { method: 'GET', url: '/api/public/requirements?limit=999999', clientIp: '10.0.0.4' },
      { limiter: createRateLimiter({ limit: 10, windowMs: 60_000 }) },
    )
    expect(response.status).toBe(400)
    expect(response.body).not.toContain('999999')
  })
})

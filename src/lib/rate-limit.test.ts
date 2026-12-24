import { afterEach, describe, expect, it } from 'vitest'

import {
  clientIpFromHeaders,
  createRateLimiter,
  enforceRateLimitAsync,
  RATE_LIMIT_MAX_KEYS,
} from './rate-limit'

const originalAuthUrl = process.env.BETTER_AUTH_URL

function stubWorkersEnv(env: unknown) {
  ;(globalThis as { __env__?: unknown }).__env__ = env
}

afterEach(() => {
  delete (globalThis as { __env__?: unknown }).__env__
  if (originalAuthUrl === undefined) delete process.env.BETTER_AUTH_URL
  else process.env.BETTER_AUTH_URL = originalAuthUrl
})

describe('enforceRateLimitAsync', () => {
  it('consults the binding with the namespaced key and resolves on allow', async () => {
    const keys: string[] = []
    stubWorkersEnv({
      PUBLIC_RATE_LIMITER: {
        limit: async ({ key }: { key: string }) => {
          keys.push(key)
          return { success: true }
        },
      },
    })
    process.env.BETTER_AUTH_URL = 'https://projects.example.com'
    await expect(
      enforceRateLimitAsync('accept:ip:1.2.3.4', 10, 600_000, 'invite-accept:', createRateLimiter()),
    ).resolves.toBeUndefined()
    expect(keys).toEqual(['invite-accept:accept:ip:1.2.3.4'])
  })

  it('rejects when the binding denies, even with a fresh in-process bucket', async () => {
    stubWorkersEnv({ PUBLIC_RATE_LIMITER: { limit: async () => ({ success: false }) } })
    process.env.BETTER_AUTH_URL = 'https://projects.example.com'
    await expect(
      enforceRateLimitAsync('accept:ip:1.2.3.4', 10, 600_000, 'invite-accept:', createRateLimiter()),
    ).rejects.toThrow('Too many attempts. Try again in 10 minutes.')
  })

  it('fails closed in a production-shaped Workers env when the binding is missing', async () => {
    stubWorkersEnv({})
    process.env.BETTER_AUTH_URL = 'https://projects.example.com'
    await expect(enforceRateLimitAsync('k', 10, 600_000, '', createRateLimiter())).rejects.toThrow(
      'Too many attempts',
    )
  })

  it('fails closed when the binding throws in a production-shaped Workers env', async () => {
    stubWorkersEnv({
      PUBLIC_RATE_LIMITER: {
        limit: async () => {
          throw new Error('binding down')
        },
      },
    })
    process.env.BETTER_AUTH_URL = 'https://projects.example.com'
    await expect(enforceRateLimitAsync('k', 10, 600_000, '', createRateLimiter())).rejects.toThrow(
      'Too many attempts',
    )
  })

  it('falls back to the in-process limiter locally and still enforces it', async () => {
    delete process.env.BETTER_AUTH_URL
    const limiter = createRateLimiter()
    await enforceRateLimitAsync('k', 2, 60_000, '', limiter)
    await enforceRateLimitAsync('k', 2, 60_000, '', limiter)
    await expect(enforceRateLimitAsync('k', 2, 60_000, '', limiter)).rejects.toThrow('Too many attempts')
  })

  it('falls back to the in-process limiter in the Node shape (prod URL, no Workers env)', async () => {
    process.env.BETTER_AUTH_URL = 'https://projects.example.com'
    await expect(
      enforceRateLimitAsync('k', 2, 60_000, '', createRateLimiter()),
    ).resolves.toBeUndefined()
  })

  it('still enforces the in-process limit after a binding allow', async () => {
    stubWorkersEnv({ PUBLIC_RATE_LIMITER: { limit: async () => ({ success: true }) } })
    process.env.BETTER_AUTH_URL = 'https://projects.example.com'
    const limiter = createRateLimiter()
    await enforceRateLimitAsync('k', 1, 60_000, '', limiter)
    await expect(enforceRateLimitAsync('k', 1, 60_000, '', limiter)).rejects.toThrow('Too many attempts')
  })
})

describe('clientIpFromHeaders', () => {
  it('prefers cf-connecting-ip over spoofed x-forwarded-for / x-real-ip', () => {
    const headers = new Headers({
      'cf-connecting-ip': '203.0.113.9',
      'x-forwarded-for': '1.1.1.1',
      'x-real-ip': '2.2.2.2',
    })
    expect(clientIpFromHeaders(headers)).toBe('203.0.113.9')
  })

  it('falls through blank cf-connecting-ip to x-real-ip', () => {
    const headers = new Headers({ 'cf-connecting-ip': '   ', 'x-real-ip': '198.51.100.4' })
    expect(clientIpFromHeaders(headers)).toBe('198.51.100.4')
  })

  it('uses the trimmed first x-forwarded-for entry as last resort', () => {
    const headers = new Headers({ 'x-forwarded-for': ' 198.51.100.7 , 70.0.0.1' })
    expect(clientIpFromHeaders(headers)).toBe('198.51.100.7')
  })

  it('returns unknown when no usable header is present', () => {
    expect(clientIpFromHeaders(new Headers())).toBe('unknown')
    expect(clientIpFromHeaders(new Headers({ 'x-forwarded-for': '  ' }))).toBe('unknown')
  })

  it('caps overlong values so junk cannot mint unbounded buckets', () => {
    const headers = new Headers({ 'cf-connecting-ip': 'a'.repeat(100) })
    expect(clientIpFromHeaders(headers)).toHaveLength(64)
  })

  it('prefers cf-connecting-ip over a spoofed x-forwarded-for in record headers', () => {
    const record = { 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1' }
    expect(clientIpFromHeaders(record)).toBe('203.0.113.9')
  })

  it('uses the first entry of an array x-forwarded-for in record headers', () => {
    const record = { 'x-forwarded-for': ['198.51.100.7, 70.0.0.1', '10.0.0.1'] }
    expect(clientIpFromHeaders(record)).toBe('198.51.100.7')
    expect(clientIpFromHeaders({ 'x-forwarded-for': ['198.51.100.7', '70.0.0.1'] })).toBe(
      '198.51.100.7',
    )
  })

  it('returns unknown for record headers with no usable value', () => {
    expect(clientIpFromHeaders({})).toBe('unknown')
    expect(clientIpFromHeaders({ 'x-forwarded-for': undefined })).toBe('unknown')
  })
})

describe('createRateLimiter memory bound', () => {
  it('defaults to a 10,000-key cap', () => {
    expect(RATE_LIMIT_MAX_KEYS).toBe(10_000)
  })

  it('sweeps expired entries at the cap and preserves live ones', () => {
    let now = 0
    const limiter = createRateLimiter(() => now)
    // One live entry at its limit, then fill the map to the cap with
    // short-window entries.
    limiter.check('live', 2, 60_000)
    limiter.check('live', 2, 60_000)
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS - 1; i++) limiter.check(`exp-${i}`, 10, 1_000)

    now = 2_000 // exp-* windows (resetAt 1000) expired; live (60000) has not
    expect(limiter.check('new', 10, 60_000).allowed).toBe(true) // triggers the sweep
    expect(limiter.check('live', 2, 60_000).allowed).toBe(false) // preserved

    // The sweep freed the expired slots in bulk: filling them takes no
    // eviction, and only the next insert past the cap evicts (the oldest
    // window — 'live').
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS - 2; i++) limiter.check(`fill-${i}`, 10, 60_000)
    expect(limiter.check('live', 2, 60_000).allowed).toBe(false)
    limiter.check('one-more', 10, 60_000)
    expect(limiter.check('live', 2, 60_000)).toMatchObject({ allowed: true, remaining: 1 })
  })

  it('evicts the oldest window when every entry is live at the cap', () => {
    let now = 0
    const limiter = createRateLimiter(() => now)
    limiter.check('oldest', 2, 60_000) // resetAt 60_000
    limiter.check('oldest', 2, 60_000)
    now = 1_000
    limiter.check('middle', 2, 60_000) // resetAt 61_000
    limiter.check('middle', 2, 60_000)
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS - 2; i++) limiter.check(`fill-${i}`, 10, 60_000)

    now = 2_000 // nothing expired; inserting past the cap must evict 'oldest'
    expect(limiter.check('new', 10, 60_000).allowed).toBe(true)
    expect(limiter.check('middle', 2, 60_000).allowed).toBe(false) // preserved
    expect(limiter.check('oldest', 2, 60_000)).toMatchObject({ allowed: true, remaining: 1 })
  })
})

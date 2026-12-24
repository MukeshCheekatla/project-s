import { cloudflareRateLimitAllowed } from './cloudflare-env'

export type RateLimitResult = {
  allowed: boolean
  remaining: number
  retryAfterMs: number
}

export type RateLimiter = {
  check(key: string, limit: number, windowMs: number): RateLimitResult
}

const MAX_CLIENT_IP_LENGTH = 64

/** Headers as web `Headers`, or a plain record (e.g. node:http `IncomingMessage.headers`). */
export type ClientIpHeadersInput = Headers | Record<string, string | string[] | undefined>

function headerValue(headers: ClientIpHeadersInput, name: string): string | undefined {
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name) ?? undefined
  }
  // Plain record: Node lower-cases keys, but match case-insensitively anyway.
  // Array values join with ',' — the combined form repeated Headers fields
  // take — so x-forwarded-for keeps its first-entry semantics below.
  const record = headers as Record<string, string | string[] | undefined>
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === name) return Array.isArray(value) ? value.join(',') : value
  }
  return undefined
}

/**
 * Client IP for rate-limit keys, from request headers (web `Headers` or a
 * plain record such as node:http's `IncomingMessage.headers`).
 *
 * Precedence: cf-connecting-ip → x-real-ip → x-forwarded-for (first
 * entry) → 'unknown'. Trust assumptions per deployment shape:
 * - Cloudflare edge (production Workers): cf-connecting-ip is set by
 *   the edge and cannot be spoofed through it — always preferred.
 * - Behind a single trusted proxy that overwrites x-real-ip: trusted.
 * - x-forwarded-for's first entry is client-supplied unless every hop
 *   appends honestly — last resort only. Direct Node with no proxy:
 *   all of these are forgeable; the shared 'unknown' bucket at least
 *   bounds aggregate abuse. Values are trimmed and length-capped so
 *   header junk cannot mint unbounded distinct buckets.
 */
export function clientIpFromHeaders(headers: Headers): string
export function clientIpFromHeaders(headers: Record<string, string | string[] | undefined>): string
export function clientIpFromHeaders(headers: ClientIpHeadersInput): string {
  const cfConnectingIp = headerValue(headers, 'cf-connecting-ip')?.trim()
  if (cfConnectingIp) return cfConnectingIp.slice(0, MAX_CLIENT_IP_LENGTH)
  const realIp = headerValue(headers, 'x-real-ip')?.trim()
  if (realIp) return realIp.slice(0, MAX_CLIENT_IP_LENGTH)
  const forwarded = headerValue(headers, 'x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded.slice(0, MAX_CLIENT_IP_LENGTH)
  return 'unknown'
}

/** Hard cap on in-process limiter keys; see createRateLimiter. */
export const RATE_LIMIT_MAX_KEYS = 10_000

/**
 * Small in-memory fixed-window limiter. Defense in depth only: for invites the
 * 256-bit single-use token is the primary defense. State is per process, so a
 * multi-instance deployment would need a shared store; that is noted, not
 * solved here. The bucket map is capped at RATE_LIMIT_MAX_KEYS so a long-lived
 * process cannot grow it without bound (see pruneForInsert).
 */
export function createRateLimiter(now: () => number = Date.now): RateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>()

  // Bound memory: only when a NEW key would grow the map past the cap, sweep
  // entries whose window has fully expired (resetAt <= now — absolute, so
  // per-call windows stay correct), then if still at cap evict the entry with
  // the earliest resetAt (the oldest window). Both scans are O(cap) and run
  // only on inserts at/over the cap; updates to existing keys never grow the
  // map and skip pruning. Accounting for live keys is unchanged.
  const pruneForInsert = (at: number) => {
    if (buckets.size < RATE_LIMIT_MAX_KEYS) return
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= at) buckets.delete(key)
    }
    if (buckets.size < RATE_LIMIT_MAX_KEYS) return
    let oldestKey: string | undefined
    let oldestResetAt = Number.POSITIVE_INFINITY
    for (const [key, entry] of buckets) {
      if (entry.resetAt < oldestResetAt) {
        oldestResetAt = entry.resetAt
        oldestKey = key
      }
    }
    if (oldestKey !== undefined) buckets.delete(oldestKey)
  }

  return {
    check(key, limit, windowMs) {
      const at = now()
      const current = buckets.get(key)
      if (!current || current.resetAt <= at) {
        if (!current) pruneForInsert(at)
        buckets.set(key, { count: 1, resetAt: at + windowMs })
        return { allowed: true, remaining: limit - 1, retryAfterMs: 0 }
      }
      if (current.count >= limit) {
        return { allowed: false, remaining: 0, retryAfterMs: current.resetAt - at }
      }
      current.count += 1
      return { allowed: true, remaining: limit - current.count, retryAfterMs: 0 }
    },
  }
}

/** The process-wide limiter used by server functions and invite operations. */
export const rateLimiter = createRateLimiter()

export const RATE_WINDOW = {
  tenMinutes: 10 * 60 * 1000,
  hour: 60 * 60 * 1000,
} as const

/** Throw a user-facing error when the key is over its limit. */
export function enforceRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  limiter: RateLimiter = rateLimiter,
): void {
  const result = limiter.check(key, limit, windowMs)
  if (result.allowed) return
  const minutes = Math.max(1, Math.ceil(result.retryAfterMs / 60_000))
  throw new Error(`Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`)
}

/**
 * Sensitive-site variant: consults the Workers Rate Limiting binding
 * first (key = bindingPrefix + key), then applies the in-process check
 * above. cloudflareRateLimitAllowed fails closed on Workers in
 * production-shaped deploys when the binding is missing/throwing, and
 * allows through locally — where the Map check is the enforcement.
 * Throws the same message as the sync version on exceed so callers'
 * existing handling (throw, or 429 mapping) is unchanged.
 */
export async function enforceRateLimitAsync(
  key: string,
  limit: number,
  windowMs: number,
  bindingPrefix = '',
  limiter: RateLimiter = rateLimiter,
): Promise<void> {
  const allowed = await cloudflareRateLimitAllowed('PUBLIC_RATE_LIMITER', bindingPrefix + key)
  if (!allowed) {
    const minutes = Math.max(1, Math.ceil(windowMs / 60_000))
    throw new Error(`Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`)
  }
  enforceRateLimit(key, limit, windowMs, limiter)
}

/**
 * Cloudflare binding access for the Workers deployment.
 *
 * Nitro's cloudflare preset stores the Worker `env` object on
 * `globalThis.__env__` for every fetch/scheduled/queue event
 * (see the preset runtime). String vars/secrets also populate
 * `process.env` under `nodejs_compat`, which is what the rest of the
 * app reads. Object bindings (Hyperdrive, Queues, Rate Limiting) are
 * only reachable through `__env__`; every helper here degrades to the
 * Node/local behavior when the binding is absent.
 */

export type CloudflareRateLimiter = {
  limit: (options: { key: string }) => Promise<{ success: boolean }>
}

export type AlertQueueMessage = {
  teamId: string
  userId: string
  requirementId: string
}

export type CloudflareEnv = {
  HYPERDRIVE?: { connectionString?: string }
  ALERT_QUEUE?: { send: (message: AlertQueueMessage) => Promise<void> }
  PUBLIC_RATE_LIMITER?: CloudflareRateLimiter
  MCP_RATE_LIMITER?: CloudflareRateLimiter
  [key: string]: unknown
}

export function cloudflareEnv(): CloudflareEnv | undefined {
  return (globalThis as { __env__?: CloudflareEnv }).__env__
}

export function getAlertQueue(): CloudflareEnv['ALERT_QUEUE'] {
  return cloudflareEnv()?.ALERT_QUEUE
}

/**
 * Production-shaped = BETTER_AUTH_URL points off-localhost (unset/empty or
 * a localhost host counts as local; unparseable counts as production).
 * Duplicates the trustedOrigins gate in src/lib/auth.ts on purpose:
 * importing auth.ts would drag the whole auth/feature graph into every
 * limiter consumer. Workers never sets NODE_ENV, so the env URL is the
 * reliable signal on both runtimes.
 */
export function isProductionShapedEnvironment(): boolean {
  const url = process.env.BETTER_AUTH_URL?.trim()
  if (!url) return false
  try {
    const { hostname } = new URL(url)
    return hostname !== 'localhost' && hostname !== '127.0.0.1'
  } catch {
    return true
  }
}

/**
 * Workers Rate Limiting binding check. Fail-open only where a real
 * fallback exists: local dev (no production BETTER_AUTH_URL) and the
 * single-process Node path (no __env__ bindings object, where the
 * in-process limiters downstream are effective). On Workers in a
 * production-shaped deploy a missing or throwing binding fails closed
 * (callers answer 429): per-isolate in-memory limiters are not a
 * distributed guard, so unlimited passage must not be the fallback.
 */
export async function cloudflareRateLimitAllowed(
  binding: 'PUBLIC_RATE_LIMITER' | 'MCP_RATE_LIMITER',
  key: string,
): Promise<boolean> {
  const env = cloudflareEnv()
  const failClosed = env !== undefined && isProductionShapedEnvironment()
  const limiter = env?.[binding]
  if (!limiter) return !failClosed
  try {
    const result = await limiter.limit({ key })
    return result.success
  } catch {
    return !failClosed
  }
}

export function cloudflareRateLimitedResponse(): Response {
  return Response.json(
    { error: 'rate_limited' },
    { status: 429, headers: { 'retry-after': '60' } },
  )
}

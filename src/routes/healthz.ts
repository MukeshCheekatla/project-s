import { createFileRoute } from '@tanstack/react-router'
import { sql } from 'drizzle-orm'

import { db } from '@/db'

/**
 * Liveness: GET /healthz -> 200 { ok: true }. Never touches the DB, so a
 * dead database cannot flap a live process out of rotation.
 *
 * Readiness: GET /healthz?ready=1 runs a cheap `select 1` through the
 * existing db client (Hyperdrive on Workers, pg pool on Node) and
 * answers 503 when the database is unreachable. Failure responses carry
 * no error detail — only the booleans flip. Point readiness checks at
 * ?ready=1; keep bare /healthz for liveness.
 */
const READY_PROBE_TIMEOUT_MS = 2_500

function jsonResponse(status: number, body: unknown, method?: string): Response {
  const payload = JSON.stringify(body)
  return new Response(method === 'HEAD' ? null : payload, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(new TextEncoder().encode(payload).byteLength),
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    },
  })
}

async function databaseReachable(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('probe timeout')), READY_PROBE_TIMEOUT_MS)
      }),
    ])
    return true
  } catch {
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function handle({ request }: { request: Request }) {
  const ready = new URL(request.url).searchParams.get('ready') === '1'
  if (!ready) return jsonResponse(200, { ok: true }, request.method)
  const reachable = await databaseReachable()
  return jsonResponse(reachable ? 200 : 503, { ok: reachable, ready: reachable }, request.method)
}

export const Route = createFileRoute('/healthz')({
  server: {
    handlers: { GET: handle, HEAD: handle },
  },
})

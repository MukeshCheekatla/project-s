import 'dotenv/config'
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres'
import { drizzle as drizzlePostgresJs } from 'drizzle-orm/postgres-js'
import { Pool } from 'pg'
import postgres from 'postgres'

import * as schema from './schema'

type PgDatabase = ReturnType<typeof drizzlePg<typeof schema>>

/**
 * Dual-runtime driver:
 * - Node (local dev, MCP bundles, rollback): cached `pg` Pool against
 *   `DATABASE_URL`, unchanged.
 * - Cloudflare Workers: Hyperdrive connection string via the `HYPERDRIVE`
 *   binding (Nitro stores bindings on `globalThis.__env__`), postgres.js
 *   driver with `prepare: false` (required behind Hyperdrive pooling).
 *
 * Workers fix (P0, verified live 2026-12-12): a cached postgres.js client
 * fails every second sequential query — Hyperdrive transaction pooling
 * drops the backend/clientsocket between transactions, postgres.js
 * writes to the dead socket once, then reconnects. So on Workers every
 * query gets a fresh short-lived client that is ended when the query
 * settles; Hyperdrive still pools the backend connection. Node keeps
 * the long-lived pool.
 */
let pgCached: PgDatabase | undefined

function hyperdriveConnectionString(): string | undefined {
  const env = (globalThis as { __env__?: { HYPERDRIVE?: { connectionString?: string } } }).__env__
  return env?.HYPERDRIVE?.connectionString || undefined
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value != null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

/** End the short-lived client once a builder/promise settles. */
function wrapThenable<T>(value: T, finish: () => void): T {
  if (!isThenable(value)) return value
  let finished = false
  const done = () => {
    if (finished) return
    finished = true
    finish()
  }
  return new Proxy(value as object, {
    get(target, prop) {
      const current = Reflect.get(target, prop, target)
      if (prop === 'then' || prop === 'catch' || prop === 'finally') {
        return (...args: unknown[]) => {
          const result = (current as (...a: unknown[]) => Promise<unknown>).apply(target, args)
          return result.finally(done)
        }
      }
      if (typeof current === 'function') {
        return (...args: unknown[]) => wrapThenable(current.apply(target, args), finish)
      }
      return wrapThenable(current, finish)
    },
  }) as T
}

function hyperdriveDb(connectionString: string): PgDatabase {
  const client = postgres(connectionString, { max: 1, prepare: false })
  const real = drizzlePostgresJs(client, { schema }) as unknown as PgDatabase
  let ended = false
  const finish = () => {
    if (ended) return
    ended = true
    void client.end({ timeout: 0 }).catch(() => undefined)
  }
  return new Proxy(real, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target)
      if (typeof value === 'function') {
        return (...args: unknown[]) => wrapThenable(value.apply(target, args), finish)
      }
      return wrapThenable(value, finish)
    },
  })
}

function resolvePgDb(): PgDatabase {
  if (pgCached) return pgCached
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  })
  pgCached = drizzlePg(pool, { schema })
  return pgCached
}

export const db: PgDatabase = new Proxy({} as PgDatabase, {
  get(_target, prop) {
    const hyperdrive = hyperdriveConnectionString()
    if (hyperdrive) {
      const hyperdriveClient = hyperdriveDb(hyperdrive)
      return Reflect.get(hyperdriveClient, prop, hyperdriveClient)
    }
    const client = resolvePgDb() as unknown as Record<string | symbol, unknown>
    const value = Reflect.get(client, prop, client)
    return typeof value === 'function' ? value.bind(client) : value
  },
})

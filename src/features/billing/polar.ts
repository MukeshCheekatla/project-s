/**
 * Polar client + configuration (server-only).
 *
 * One client per process via the SDK fetch-based client, so the same code
 * runs on Node/Nitro locally and on Cloudflare Workers in production.
 * Sandbox and production are separate Polar organizations: each deploy
 * needs its own token and product IDs (see .env.example).
 */
import { createPolar, type Environment } from '@polar-sh/sdk/2026-10'

import type { BillingInterval } from './index'

function requiredEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim()
  if (!value) {
    throw new Error(
      `${name} is not configured — set it in .env locally or as a Worker secret in production`,
    )
  }
  return value
}

/** `sandbox` while developing; omit (or `production`) in production. */
export function polarEnvironment(env: NodeJS.ProcessEnv = process.env): Environment {
  return env.POLAR_ENVIRONMENT === 'sandbox' ? 'sandbox' : 'production'
}

export function createPolarClient(env: NodeJS.ProcessEnv = process.env) {
  return createPolar({
    accessToken: requiredEnv(env, 'POLAR_ACCESS_TOKEN'),
    environment: polarEnvironment(env),
  })
}

export function requirePolarWebhookSecret(env: NodeJS.ProcessEnv = process.env): string {
  return requiredEnv(env, 'POLAR_WEBHOOK_SECRET')
}

/** Per-seat product IDs from the Polar catalog, selected by billing interval. */
export function productIdForInterval(
  interval: BillingInterval,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return requiredEnv(env, interval === 'annual' ? 'POLAR_PRODUCT_ID_ANNUAL' : 'POLAR_PRODUCT_ID_MONTHLY')
}
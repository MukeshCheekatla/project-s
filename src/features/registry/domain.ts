import { createHash } from 'node:crypto'

import { isProductionShapedEnvironment } from '@/lib/cloudflare-env'

/**
 * A shared salt is what makes fingerprints comparable across firms. Every
 * deployment must set REGISTRY_SALT to the same long random value; in
 * production-shaped environments a missing value is a hard config error
 * (fingerprints would otherwise be predictable and forgeable). The
 * fallback below is a development-only value, warned about once.
 */
const DEV_ONLY_FALLBACK_SALT = 'projects-dev-registry-salt'
let warnedAboutFallbackSalt = false

export function registrySalt(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.REGISTRY_SALT?.trim()
  if (configured) return configured
  if (isProductionShapedEnvironment()) {
    throw new Error(
      'REGISTRY_SALT is required in production: set a long random value shared by all registry participants',
    )
  }
  if (!warnedAboutFallbackSalt) {
    warnedAboutFallbackSalt = true
    console.warn('[registry] REGISTRY_SALT unset: using dev-only fallback salt (never valid in production)')
  }
  return DEV_ONLY_FALLBACK_SALT
}

function digest(value: string, salt: string): string {
  return createHash('sha256').update(salt + ':' + value).digest('hex')
}

export function identityFingerprint(identityKey: string, salt = registrySalt()): string {
  return digest(identityKey.trim().toLowerCase(), salt)
}

export function clientFingerprint(clientName: string, salt = registrySalt()): string {
  return digest(clientName.trim().toLowerCase(), salt)
}

/** The only team identifier a peer ever sees. */
export function teamPseudonym(teamId: string, salt = registrySalt()): string {
  return digest('team:' + teamId, salt)
}

export function windowsOverlap(
  left: { start: Date; end: Date },
  right: { start: Date; end: Date },
): boolean {
  return left.start.getTime() <= right.end.getTime() && right.start.getTime() <= left.end.getTime()
}

/** Validate a publish/query window: a real, ordered interval. */
export function normalizeWindow(windowStart: Date, windowEnd: Date): { start: Date; end: Date } {
  if (windowEnd.getTime() < windowStart.getTime()) {
    throw new Error('The window ends before it starts')
  }
  return { start: windowStart, end: windowEnd }
}

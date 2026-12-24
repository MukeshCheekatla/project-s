import { sha256Hex } from './identity'

export const HOLD_DAYS = 90

export function holdExpiresAt(at: Date): Date {
  return new Date(at.getTime() + HOLD_DAYS * 86_400_000)
}

/** One firm per consultant per client for 90 days, from the first consent. */
export function holdApplies(at: Date, now: Date): boolean {
  return at.getTime() <= now.getTime() && holdExpiresAt(at).getTime() > now.getTime()
}

export type ProofKeyParts = {
  identityKey: string
  clientName: string
  requirementKey: string | null
  rateUsd: number | null
  scope: 'representation' | 'submission'
  validFrom: Date
  sourceLabel: string | null
}

/** Stable proof key: the same consent always yields the same key, across firms. */
export async function proofKeyFor(parts: ProofKeyParts): Promise<string> {
  const canonical = JSON.stringify({
    clientName: parts.clientName.trim().toLowerCase(),
    identityKey: parts.identityKey,
    rateUsd: parts.rateUsd,
    requirementKey: parts.requirementKey?.trim().toLowerCase() ?? null,
    scope: parts.scope,
    sourceLabel: parts.sourceLabel?.trim().toLowerCase() ?? null,
    validFrom: parts.validFrom.toISOString(),
  })
  return sha256Hex(canonical)
}

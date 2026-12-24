/** Typed marketplace failures so every adapter can decide its own copy. */
export const MARKETPLACE_ERROR_CODES = [
  'consultant_not_found',
  'requirement_unavailable',
  'own_requirement',
  'rate_required',
  'authorization_missing',
  'hold',
  'unknown',
] as const

export type MarketplaceErrorCode = (typeof MARKETPLACE_ERROR_CODES)[number]

/**
 * A service failure with a stable code. The message stays human-readable for
 * MCP callers; web adapters map the code to fixed copy instead of echoing it.
 */
export class MarketplaceError extends Error {
  readonly code: MarketplaceErrorCode

  constructor(code: MarketplaceErrorCode, message: string) {
    super(message)
    this.name = 'MarketplaceError'
    this.code = code
  }
}

/**
 * The MCP functional roles a token can carry. Single source for every adapter.
 * 'employer' is the one-account role: it may work both the bench-sales and
 * technical-recruiting desks (membership still decides company powers).
 * bsr/tr remain for legacy tokens and per-desk tokens.
 */
export const MCP_ROLES = ['employer', 'bsr', 'tr', 'consultant', 'seeker', 'registry_peer', 'operator'] as const

export type McpRole = (typeof MCP_ROLES)[number]

import type { TeamScope } from '@/features/teams/server'
import { jwtAuthConfigured, looksLikeJwt, resolveJwtActor } from './jwt'
import { MCP_ROLES, type McpRole } from './roles'
import { drizzleMcpTokenStore, hashToken, teamRoleOf, type McpTokenStore } from './token-store'

export { MCP_ROLES, type McpRole }

export type McpActor = {
  teamId: string
  actorId: string
  role: McpRole
  scope: TeamScope
  /** OAuth scopes from a verified JWT; undefined for opaque Project S tokens. */
  scopes?: string[]
  /** Opaque-token expiry/last-used as ISO strings (null = never-expiring legacy row / never used); undefined for JWT actors and test doubles — never invented. */
  tokenExpiresAt?: string | null
  tokenLastUsedAt?: string | null
}

export type McpAuthErrorCode = 'missing' | 'invalid' | 'revoked' | 'forbidden' | 'cross_team'

export class McpAuthError extends Error {
  constructor(
    readonly code: McpAuthErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'McpAuthError'
  }
}

export type { IssuedMcpToken, McpTokenRecord, McpTokenStore } from './token-store'
export { MCP_TOKEN_TTL_MS, hashToken, issueMcpTokenRecord, revokeMcpTokenRecord } from './token-store'

/** Re-stamp lastUsedAt at most hourly per token; resolution itself never waits on this. */
const LAST_USED_TOUCH_INTERVAL_MS = 60 * 60 * 1000

function isMcpRole(value: string): value is McpRole {
  return (MCP_ROLES as readonly string[]).includes(value)
}


/** Build the only header resolveMcpActor accepts. Used by stdio and by resources. */
export function bearerHeaders(token: string | undefined): Headers {
  const headers = new Headers()
  if (token && token.trim()) headers.set('Authorization', `Bearer ${token.trim()}`)
  return headers
}

/**
 * Stdio has no HTTP headers, so the MCP client process passes its token through
 * the environment: MCP_AUTH_TOKEN (raw) or MCP_AUTHORIZATION (full header).
 * Both paths become a bearer header and go through resolveMcpActor unchanged.
 */
export function tokenFromEnvironment(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env.MCP_AUTH_TOKEN?.trim()
  if (raw) return raw
  const header = env.MCP_AUTHORIZATION?.trim()
  if (!header) return undefined
  return /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim() || undefined
}

/**
 * Resolve the caller from a bearer token alone. teamId, actorId and role all come
 * from the token row; headers such as x-team-id or x-mcp-role are deliberately ignored.
 */
export async function resolveMcpActor(
  headers: Headers,
  store: McpTokenStore = drizzleMcpTokenStore,
): Promise<McpActor> {
  const authorization = headers.get('authorization')
  if (!authorization) throw new McpAuthError('missing', 'Missing bearer token')

  const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(authorization.trim())
  if (!match?.[1]) throw new McpAuthError('invalid', 'Invalid authorization header')

  const rawToken = match[1] ?? ''

  // OAuth access tokens (OpenAI/Claude connectors via an external IdP) take the
  // JWT path only. A JWT-shaped token is never downgraded to the opaque-token
  // store, and opaque Project S tokens never enter JWT verification.
  if (jwtAuthConfigured() && looksLikeJwt(rawToken)) {
    try {
      const claims = await resolveJwtActor(rawToken)
      // A verified JWT names a team, but that alone must not grant access:
      // the production store confirms the actor is actually a member, and
      // company powers come from that membership row, never the claim.
      let companyRole: string | undefined
      if (store.findMembership) {
        const membership = await store.findMembership(claims.teamId, claims.actorId)
        if (!membership) {
          throw new McpAuthError('invalid', 'JWT actor is not a member of this company')
        }
        companyRole = membership.role
      }
      return {
        teamId: claims.teamId,
        actorId: claims.actorId,
        role: claims.role,
        scope: {
          teamId: claims.teamId,
          userId: claims.actorId,
          role: teamRoleOf(companyRole),
        },
        scopes: claims.scopes,
      }
    } catch (error) {
      throw new McpAuthError('invalid', error instanceof Error ? error.message : 'Invalid JWT')
    }
  }

  const tokenHash = hashToken(rawToken)
  const record = await store.findByTokenHash(tokenHash)
  if (!record) throw new McpAuthError('invalid', 'Invalid bearer token')
  if (record.revokedAt) throw new McpAuthError('revoked', 'Bearer token has been revoked')
  // Expired reads as plain invalid: same surface as an unknown token, so expiry is not leaked.
  // Null/undefined expiresAt = legacy token issued before expiry existed; it never expires.
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
    throw new McpAuthError('invalid', 'Invalid bearer token')
  }
  if (!isMcpRole(record.role)) throw new McpAuthError('invalid', 'Invalid bearer token role')
  // The production store left-joins membership: an explicit null companyRole
  // means the token owner is no longer a member (removed from the company),
  // so the token must stop working even before it is individually revoked.
  // (Undefined = stores that do not report membership, e.g. test doubles.)
  if (record.companyRole === null) {
    throw new McpAuthError('revoked', 'Token owner is no longer a member of this company')
  }

  // Company powers come from the membership row this token resolves to
  // (looked up server-side), never from the MCP functional role: a bsr/tr
  // token held by an ordinary member stays member-scoped, while a company
  // admin's or owner's token carries that scope (token issuance, both-side tools).
  const scope: TeamScope = {
    teamId: record.teamId,
    userId: record.userId,
    role: teamRoleOf(record.companyRole),
  }

  // Best-effort last-used stamp: at most hourly, and a failed update never fails auth.
  if (
    store.touchLastUsed &&
    (!record.lastUsedAt || record.lastUsedAt.getTime() <= Date.now() - LAST_USED_TOUCH_INTERVAL_MS)
  ) {
    try {
      await store.touchLastUsed(record.id, new Date())
    } catch {
      // Intentionally ignored: tracking must not break resolution.
    }
  }

  return {
    teamId: record.teamId,
    actorId: record.userId,
    role: record.role,
    scope,
    tokenExpiresAt: record.expiresAt?.toISOString() ?? null,
    tokenLastUsedAt: record.lastUsedAt?.toISOString() ?? null,
  }
}

/** Every team-scoped MCP read/write must pass the team from its resolved token. */
export function assertMcpTeamAccess(actor: McpActor, teamId: string): void {
  if (teamId !== actor.teamId) {
    throw new McpAuthError('cross_team', 'That record belongs to another team')
  }
}

/**
 * Role allowlist for tool registration. Tool names/arguments cannot change a
 * role. Functional sides are separated by token role (bsr bench / tr
 * recruiting), but a company admin or owner (from the membership row) is the
 * company manager and may work both sides from MCP. External roles (operator,
 * consultant, registry_peer) are never widened this way.
 */
export function requireMcpRole(
  actor: { role: McpRole; scope?: { role?: string } },
  allowed: readonly McpRole[],
  context?: { tool?: string },
): void {
  if (allowed.includes(actor.role)) return
  const isCompanyAdmin = actor.scope?.role === 'admin' || actor.scope?.role === 'owner'
  const isFunctionalSide = allowed.includes('bsr') || allowed.includes('tr')
  // Only functional-desk tokens widen with company admin scope. External
  // tokens (seeker/consultant/registry_peer/operator) never escalate into
  // bench/recruiting work just because their holder administers a company.
  const isFunctionalToken = actor.role === 'bsr' || actor.role === 'tr'
  if (isCompanyAdmin && isFunctionalSide && isFunctionalToken) return
  // One-employer token: works both desks, like every member in the web app.
  // Company powers still come from the membership role, never from this.
  if (actor.role === 'employer' && isFunctionalSide) return
  throw new McpAuthError(
    'forbidden',
    `Role '${actor.role}' cannot call ${context?.tool ?? 'this tool'}`,
  )
}

import { createPublicKey, verify as cryptoVerify, type KeyObject } from 'node:crypto'

import { MCP_ROLES, type McpRole } from './roles'

/**
 * OAuth 2.1 resource-server verification for external authorization servers
 * (the identity providers behind OpenAI custom connectors and Claude).
 *
 * This server does not issue these tokens. It verifies access tokens signed
 * by the configured issuer (RS256 via its JWKS) and maps verified claims to a
 * Project S actor. Enabled only when MCP_JWT_ISSUER is set; Project S's own
 * hashed bearer tokens keep working when it is not.
 *
 * Configuration (environment):
 *   MCP_JWT_ISSUER          issuer URL, e.g. https://idp.example.com
 *   MCP_JWT_AUDIENCE        expected audience (defaults to MCP_PUBLIC_BASE_URL; at least one must be set)
 *   MCP_JWT_JWKS_URL        JWKS URL (defaults to <issuer>/.well-known/jwks.json)
 *   MCP_JWT_REQUIRED_SCOPE  optional scope that must be present
 *   MCP_JWT_TEAM_CLAIM      team claim name (default "team_id")
 *
 * Claims: sub (actor), the team claim, and mcp_role (or role) naming one of
 * the MCP roles. An absent or unrecognized role claim resolves to the least
 * privileged "seeker" role, never to a wider one.
 */

const CLOCK_TOLERANCE_SECONDS = 60
const KEY_CACHE_MS = 10 * 60 * 1000

type FetchFn = typeof fetch

export type JwtActorClaims = {
  teamId: string
  actorId: string
  role: McpRole
  scopes: string[]
}

const keyCache = new Map<string, { key: KeyObject; expiresAt: number }>()

export function clearJwtKeyCache(): void {
  keyCache.clear()
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

/** JWT verification is active only when an issuer is configured. */
export function jwtAuthConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.MCP_JWT_ISSUER?.trim())
}

/** Cheap shape check so Project S opaque tokens never enter the JWT path. */
export function looksLikeJwt(token: string): boolean {
  const parts = token.split('.')
  if (parts.length !== 3) return false
  try {
    const header = decodeJsonPart(parts[0] ?? '')
    return typeof header.alg === 'string'
  } catch {
    return false
  }
}

function decodeJsonPart(part: string): Record<string, unknown> {
  const parsed = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as unknown
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Malformed JWT segment')
  }
  return parsed as Record<string, unknown>
}

function audienceValues(claims: Record<string, unknown>): string[] {
  const aud = claims.aud
  if (typeof aud === 'string') return [aud]
  if (Array.isArray(aud)) return aud.filter((value): value is string => typeof value === 'string')
  return []
}

function scopeValues(claims: Record<string, unknown>): string[] {
  const scopes = new Set<string>()
  const scope = claims.scope
  if (typeof scope === 'string') {
    for (const value of scope.split(/\s+/)) if (value) scopes.add(value)
  }
  const scp = claims.scp
  if (typeof scp === 'string') {
    for (const value of scp.split(/\s+/)) if (value) scopes.add(value)
  } else if (Array.isArray(scp)) {
    for (const value of scp) if (typeof value === 'string' && value) scopes.add(value)
  }
  return [...scopes]
}

function roleFromClaims(claims: Record<string, unknown>): McpRole {
  const candidate = claims.mcp_role ?? claims.role
  if (typeof candidate === 'string' && (MCP_ROLES as readonly string[]).includes(candidate)) {
    return candidate as McpRole
  }
  return 'seeker'
}

async function getSigningKey(kid: string, jwksUrl: string, fetchFn: FetchFn): Promise<KeyObject> {
  const cacheKey = jwksUrl + '#' + kid
  const cached = keyCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.key

  const response = await fetchFn(jwksUrl)
  if (!response.ok) throw new Error('Could not fetch signing keys')
  const jwks = (await response.json()) as { keys?: Array<Record<string, unknown>> }
  const jwk = (jwks.keys ?? []).find((key) => key.kid === kid && key.kty === 'RSA')
  if (!jwk) throw new Error('Unknown signing key')

  const key = createPublicKey({ key: jwk as never, format: 'jwk' })
  keyCache.set(cacheKey, { key, expiresAt: Date.now() + KEY_CACHE_MS })
  return key
}

/** Verify an OAuth access token and map its claims to a Project S actor. Throws Error on any failure. */
export async function resolveJwtActor(
  token: string,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: FetchFn = fetch,
): Promise<JwtActorClaims> {
  const issuer = stripTrailingSlash(env.MCP_JWT_ISSUER?.trim() ?? '')
  if (!issuer) throw new Error('JWT issuer is not configured')

  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('Malformed JWT')
  const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string]

  const header = decodeJsonPart(encodedHeader)
  if (header.alg !== 'RS256') throw new Error('Unsupported JWT algorithm')
  const kid = header.kid
  if (typeof kid !== 'string' || !kid) throw new Error('JWT has no key id')

  const claims = decodeJsonPart(encodedPayload)

  const jwksUrl =
    env.MCP_JWT_JWKS_URL?.trim() || issuer + '/.well-known/jwks.json'
  const key = await getSigningKey(kid, jwksUrl, fetchFn)
  const valid = cryptoVerify(
    'RSA-SHA256',
    Buffer.from(encodedHeader + '.' + encodedPayload),
    key,
    Buffer.from(encodedSignature, 'base64url'),
  )
  if (!valid) throw new Error('Invalid JWT signature')

  if (typeof claims.iss !== 'string' || stripTrailingSlash(claims.iss) !== issuer) {
    throw new Error('Invalid JWT issuer')
  }

  const expectedAudience = stripTrailingSlash(
    env.MCP_JWT_AUDIENCE?.trim() || env.MCP_PUBLIC_BASE_URL?.trim() || '',
  )
  // Fail closed: a token minted for another resource (or none) must never be
  // accepted just because this deployment did not configure an audience.
  if (!expectedAudience) throw new Error('JWT audience is not configured')
  if (!audienceValues(claims).some((aud) => stripTrailingSlash(aud) === expectedAudience)) {
    throw new Error('Invalid JWT audience')
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  const exp = claims.exp
  if (typeof exp !== 'number' || nowSeconds > exp + CLOCK_TOLERANCE_SECONDS) {
    throw new Error('JWT is expired')
  }
  const nbf = claims.nbf
  if (typeof nbf === 'number' && nowSeconds + CLOCK_TOLERANCE_SECONDS < nbf) {
    throw new Error('JWT is not yet valid')
  }

  const sub = claims.sub
  if (typeof sub !== 'string' || !sub.trim()) throw new Error('JWT has no subject')

  const teamClaim = env.MCP_JWT_TEAM_CLAIM?.trim() || 'team_id'
  const teamId = claims[teamClaim]
  if (typeof teamId !== 'string' || !teamId.trim()) throw new Error('JWT has no team claim')

  const scopes = scopeValues(claims)
  const requiredScope = env.MCP_JWT_REQUIRED_SCOPE?.trim()
  if (requiredScope && !scopes.includes(requiredScope)) {
    throw new Error('JWT is missing the required scope')
  }

  return { teamId: teamId.trim(), actorId: sub.trim(), role: roleFromClaims(claims), scopes }
}

import { createMcpHandler, validateHostHeader } from '@modelcontextprotocol/server'
import type { AuthInfo, McpServer } from '@modelcontextprotocol/server'
import { createRateLimiter, handlePublicRequest, type RateLimiter } from '@/api/public'
import { clientIpFromHeaders } from '@/lib/rate-limit'
import { McpAuthError, resolveMcpActor, type McpActor } from './auth'
import { createMcpServer, MCP_SERVER_INFO } from './server'

/**
 * Web-standard adapter for every machine-facing surface of the product:
 * MCP streamable HTTP, public requirements, health, plugin docs and the
 * OAuth welcomed metadata. Registered route files are thin adapters that
 * delegate here, so ordering, limits, auth and error shapes live in one
 * module behind one seam: Request in, Response out.
 *
 * The standalone Node server in ./http.ts serves the same surfaces for
 * backward-compatible local runs; the literals and helpers below are the
 * single source both adapters draw from.
 */

export const MAX_BODY_BYTES = 1_000_000
export const MCP_SCOPES = ['projects.read', 'projects.write']

export const PLUGIN_DOCS_TEXT = [
  'Project S MCP plugin documentation',
  '',
  'Project S is a C2C staffing MCP server: consultant bench records, jobs,',
  'authorization and rate checks, submissions, interviews, responses, and an',
  'append-only provenance ledger. Tools never accept a company, team, user or role',
  'as an argument; the caller identity comes from the bearer token. Requirement',
  'tools also answer to job aliases (post_job for post_requirement, create_job for',
  'create_requirement).',
  '',
  'Authentication: a per-company Project S bearer token, or an OAuth 2.1 access',
  'token issued by the configured authorization server (verified as a JWT with',
  'issuer, audience, expiry and scope checks). Public job search at',
  'GET /api/public/jobs (alias GET /api/public/requirements — same handler) needs',
  'no token and returns only published rows.',
  '',
  'Employer tokens: Project S has one Employer account type. An employer',
  'MCP token works both desks (bench sales and technical recruiting); the',
  'holder membership role (owner, admin or member) still decides company',
  'powers such as token issuance. Legacy bsr and tr desk tokens keep',
  'working, and a new signup first token is issued as an employer token.',
  '',
  'Data: tool results are scoped to the caller company. Provenance events are',
  'append-only and can be exported as a verifiable bundle. Duplicate warnings are',
  'in-firm unless an opt-in hashed registry hit is returned, and a registry hit is',
  'a warning, not global duplicate protection.',
  '',
  'Protected resource metadata: /.well-known/oauth-protected-resource',
].join('\n')

export type McpHttpDeps = {
  resolveActor?: (headers: Headers) => Promise<McpActor>
  limiter?: RateLimiter
  createServer?: () => McpServer
  log?: (fields: Record<string, unknown>) => void
  now?: () => number
}

function defaultLog(fields: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify({ at: new Date().toISOString(), ...fields }) + '\n')
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
  method?: string,
): Response {
  const payload = JSON.stringify(body)
  return new Response(method === 'HEAD' ? null : payload, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(new TextEncoder().encode(payload).byteLength),
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  })
}

function textResponse(text: string, method?: string): Response {
  return new Response(method === 'HEAD' ? null : text, {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'content-length': String(new TextEncoder().encode(text).byteLength),
    },
  })
}

/** Shared trusted client-IP extraction (@/lib/rate-limit); re-exported for existing route imports. */
export { clientIpFromHeaders }

/**
 * Hostnames allowed by the DNS-rebinding guard for a configured public base.
 * Loopback spellings are equivalent (localhost / 127.0.0.1 / [::1]) — MCP
 * clients and local dev servers mix them freely (e.g. base ...:3002 on
 * localhost, requests arriving on 127.0.0.1:<port>).
 */
export function allowedMcpHostnames(publicBase: string): string[] {
  const hostname = new URL(publicBase).hostname
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
    ? ['localhost', '127.0.0.1', '[::1]']
    : [hostname]
}

export function protectedResourceMetadataUrl(): string | null {
  const base = process.env.MCP_PUBLIC_BASE_URL?.replace(/\/+$/, '')
  if (!base) return null
  return base + '/.well-known/oauth-protected-resource'
}

export function unauthorizedResponse(message = 'Missing or invalid MCP bearer token'): Response {
  const metadata = protectedResourceMetadataUrl()
  const challenge = metadata
    ? `Bearer resource_metadata="${metadata}", scope="${MCP_SCOPES.join(' ')}"`
    : 'Bearer'
  return jsonResponse(
    401,
    { error: 'unauthorized', error_description: message },
    { 'www-authenticate': challenge },
  )
}

function bearerTokenFromHeaders(headers: Headers): string | null {
  const header = headers.get('authorization')
  if (!header) return null
  const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(header.trim())
  return match?.[1] ?? null
}

/**
 * Resolve the bearer actor and shape the AuthInfo tools receive. Throws
 * McpAuthError for missing/invalid/revoked credentials; anything else
 * propagates to the caller's 500 path.
 */
export async function resolveBearerActor(
  headers: Headers,
  resolveActor: (headers: Headers) => Promise<McpActor> = resolveMcpActor,
): Promise<{ actor: McpActor; authInfo: AuthInfo }> {
  const actor = await resolveActor(headers)
  const token = bearerTokenFromHeaders(headers) ?? ''
  return {
    actor,
    authInfo: {
      token,
      clientId: actor.actorId,
      scopes: [actor.role],
      extra: { teamId: actor.teamId, role: actor.role },
    },
  }
}

export function healthResponse(request?: Request): Response {
  return jsonResponse(200, { status: 'ok', ...MCP_SERVER_INFO }, {}, request?.method)
}

export function pluginDocsResponse(request: Request): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse(405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD' }, request.method)
  }
  return textResponse(PLUGIN_DOCS_TEXT, request.method)
}

export function openaiChallengeResponse(request: Request): Response {
  const token = process.env.OPENAI_APPS_CHALLENGE_TOKEN?.trim()
  if (!token) return jsonResponse(404, { error: 'challenge_not_configured' }, {}, request.method)
  return textResponse(token, request.method)
}

/** RFC 9728 payload shared by the web adapter and the standalone HTTP server. */
export function protectedResourcePayload(): Record<string, unknown> | null {
  const base = process.env.MCP_PUBLIC_BASE_URL?.replace(/\/+$/, '')
  const issuer = (process.env.MCP_JWT_ISSUER || process.env.OAUTH_ISSUER)?.replace(/\/+$/, '')
  if (!base || !issuer) return null
  const policyUri = process.env.MCP_RESOURCE_POLICY_URI?.trim()
  const tosUri = process.env.MCP_RESOURCE_TOS_URI?.trim()
  return {
    resource: base,
    authorization_servers: [issuer],
    scopes_supported: MCP_SCOPES,
    bearer_methods_supported: ['header'],
    resource_documentation: base + '/docs/mcp-plugin',
    ...(policyUri ? { resource_policy_uri: policyUri } : {}),
    ...(tosUri ? { resource_tos_uri: tosUri } : {}),
  }
}

export function protectedResourceResponse(request?: Request): Response {
  const payload = protectedResourcePayload()
  if (!payload) return jsonResponse(404, { error: 'oauth_not_configured' }, {}, request?.method)
  return jsonResponse(200, payload, {}, request?.method)
}

export async function publicRequirementsResponse(request: Request): Promise<Response> {
  const result = await handlePublicRequest({
    method: request.method,
    url: request.url,
    headers: request.headers,
    clientIp: clientIpFromHeaders(request.headers),
  })
  return new Response(request.method === 'HEAD' ? null : result.body, {
    status: result.status,
    headers: result.headers,
  })
}

/** Request headers minus content-length, for replaying a buffered body. */
function forwardedHeaders(request: Request): Headers {
  const headers = new Headers(request.headers)
  headers.delete('content-length')
  return headers
}

/**
 * The /mcp handler. Ordering is contract, preserved from the standalone
 * server: rate limit -> declared/streamed body cap -> method -> auth ->
 * host validation -> SDK v2 handler. Auth failures are 401 even with a
 * malformed body; over-limit is 429/413 even unauthenticated.
 */
export function createMcpHttpHandler(deps: McpHttpDeps = {}): (request: Request) => Promise<Response> {
  const resolveActor = deps.resolveActor ?? resolveMcpActor
  const limiter = deps.limiter ?? createRateLimiter({ limit: 120, windowMs: 60_000 })
  const createServer = deps.createServer ?? createMcpServer
  const log = deps.log ?? defaultLog
  const now = deps.now ?? (() => Date.now())
  // SDK v2 serving entry: fresh server instance per request, stateless.
  // Default legacy posture serves 2025-era clients (ChatGPT/Codex today) from
  // the same factory; default response mode answers single-body unless a
  // handler emits a mid-call notification (none of ours do).
  const mcpHandler = createMcpHandler(createServer)

  return async (request: Request): Promise<Response> => {
    const startedAt = now()
    const requestId = crypto.randomUUID()
    let statusForLog = 500
    let logged = false
    const logFinish = () => {
      if (logged) return
      logged = true
      log({
        level: statusForLog >= 500 ? 'error' : 'info',
        msg: 'mcp_request',
        requestId,
        method: request.method,
        path: new URL(request.url).pathname,
        status: statusForLog,
        durationMs: now() - startedAt,
      })
    }
    const respond = (response: Response): Response => {
      statusForLog = response.status
      logFinish()
      return response
    }

    try {
      const decision = limiter.check(clientIpFromHeaders(request.headers))
      if (!decision.allowed) {
        const retryAfterSeconds = Math.ceil(decision.retryAfterMs / 1000)
        return respond(
          jsonResponse(
            429,
            { error: 'rate_limited', retryAfterSeconds },
            { 'retry-after': String(retryAfterSeconds) },
          ),
        )
      }

      const declaredLength = Number(request.headers.get('content-length') ?? 0)
      if (declaredLength > MAX_BODY_BYTES) {
        return respond(jsonResponse(413, { error: 'payload_too_large' }))
      }

      let bodyText: string | undefined
      if (request.method === 'POST') {
        const chunks: Uint8Array[] = []
        let size = 0
        const reader = request.body?.getReader()
        while (reader) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > MAX_BODY_BYTES) {
            return respond(jsonResponse(413, { error: 'payload_too_large' }))
          }
          chunks.push(value)
        }
        const bytes = new Uint8Array(size)
        let offset = 0
        for (const chunk of chunks) {
          bytes.set(chunk, offset)
          offset += chunk.byteLength
        }
        bodyText = new TextDecoder().decode(bytes)
      }

      if (request.method !== 'POST' && request.method !== 'GET' && request.method !== 'DELETE') {
        return respond(
          jsonResponse(405, { error: 'method_not_allowed' }, { allow: 'GET, POST, DELETE' }),
        )
      }

      let authInfo: AuthInfo
      try {
        authInfo = (await resolveBearerActor(request.headers, resolveActor)).authInfo
      } catch (error) {
        if (error instanceof McpAuthError) return respond(unauthorizedResponse())
        throw error
      }

      // DNS-rebinding guard: the v2 handler trusts its caller, so validate
      // Host against the configured public origin before dispatch (only when
      // MCP_PUBLIC_BASE_URL is set; local dev binds stay permissive).
      const publicBase = process.env.MCP_PUBLIC_BASE_URL?.replace(/\/+$/, '')
      if (publicBase) {
        // Real HTTP requests carry a Host header; in-process Request objects
        // (tests, some runtimes) may not, so fall back to the URL host.
        const hostValue = request.headers.get('host') ?? new URL(request.url).host
        const result = validateHostHeader(hostValue, allowedMcpHostnames(publicBase))
        if (!result.ok) {
          return respond(
            Response.json(
              { jsonrpc: '2.0', error: { code: -32000, message: result.message }, id: null },
              { status: 403, headers: { 'Content-Type': 'application/json' } },
            ),
          )
        }
      }

      // The body was buffered above for the size cap; replay it into a fresh
      // Request for the handler (the original body stream is consumed).
      const upstreamRequest =
        bodyText === undefined
          ? request
          : new Request(request.url, {
              method: request.method,
              headers: forwardedHeaders(request),
              body: bodyText,
              signal: request.signal,
            })
      const transportResponse = await mcpHandler.fetch(upstreamRequest, { authInfo })
      return respond(transportResponse)
    } catch (error) {
      log({
        level: 'error',
        msg: 'mcp_request_failed',
        requestId,
        method: request.method,
        path: new URL(request.url).pathname,
        error: error instanceof Error ? error.message : String(error),
      })
      statusForLog = 500
      logged = true
      return jsonResponse(500, { error: 'internal_error', requestId })
    }
  }
}

/** Shared handler for the app process: one limiter across all requests. */
export const handleMcpHttpRequest = createMcpHttpHandler()

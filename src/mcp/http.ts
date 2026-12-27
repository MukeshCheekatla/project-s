import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { pathToFileURL } from 'node:url'
import { createMcpHandler, validateHostHeader } from '@modelcontextprotocol/server'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { createRateLimiter, handlePublicRequest } from '@/api/public'
import { clientIpFromHeaders } from '@/lib/rate-limit'
import { createMcpServer, MCP_SERVER_INFO } from './server'
import { McpAuthError } from './auth'
import {
  PLUGIN_DOCS_TEXT,
  allowedMcpHostnames,
  protectedResourcePayload,
  resolveBearerActor,
  unauthorizedResponse,
} from './http-adapter'

/**
 * Streamable HTTP entrypoint for MCP clients (ChatGPT connectors, Codex,
 * MCP Inspector). This is the only network surface of the product besides the
 * public requirements read API.
 *
 * Layout:
 *   POST/GET/DELETE /mcp   MCP streamable HTTP, bearer token required
 *   GET /.well-known/oauth-protected-resource   OAuth resource metadata (when configured)
 *   GET /api/public/requirements   published requirements, no token, rate limited
 *   GET /healthz           liveness for a load balancer
 *
 * Every request is authenticated before it reaches a tool, and the verified
 * AuthInfo is passed to the SDK v2 handler. Tools never read a team from arguments.
 */

const MAX_BODY_BYTES = 1_000_000
const DEFAULT_PORT = 3002

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 })

// SDK v2 serving entry: fresh server instance per request, stateless; the
// default legacy posture serves 2025-era clients from the same factory.
const mcpHandler = createMcpHandler(createMcpServer)

function clientIp(request: IncomingMessage): string {
  // Shared trusted precedence (cf-connecting-ip first) over the plain record
  // headers; the socket address remains the host-resolved fallback when no
  // proxy headers are present (direct Node connections).
  const fromHeaders = clientIpFromHeaders(request.headers)
  return fromHeaders !== 'unknown' ? fromHeaders : request.socket.remoteAddress || 'unknown'
}

function log(fields: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify({ at: new Date().toISOString(), ...fields }) + '\n')
}

// API security headers, applied once at handler entry (plus forced
// merges in the web-response writers below, whose upstream headers
// would otherwise override setHeader values in writeHead). No HSTS:
// this server is plain node:http (start:mcp; localhost/desktop tooling
// or behind a terminator that owns HSTS, as the CF deployment does via
// routeRules) — HSTS over plain HTTP is ignored at best, harmful at worst.
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
} as const

// Auth-adjacent surfaces: MCP tool traffic (responses can carry issued
// tokens) and the /.well-known OAuth/challenge endpoints.
function isSensitivePath(pathname: string): boolean {
  return pathname === '/mcp' || pathname.startsWith('/.well-known/')
}

function applySecurityHeaders(response: ServerResponse, pathname: string): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value)
  if (isSensitivePath(pathname)) response.setHeader('cache-control', 'no-store')
}

function sendJson(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(payload)),
    'x-content-type-options': 'nosniff',
    ...headers,
  })
  response.end(payload)
}

function headersFrom(request: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item)
    } else if (value !== undefined) {
      headers.set(name, value)
    }
  }
  return headers
}

async function sendWebResponse(response: ServerResponse, webResponse: Response): Promise<void> {
  // Both call sites are /mcp auth responses: force no-store over any
  // upstream cache-control (writeHead headers override setHeader).
  response.writeHead(webResponse.status, {
    ...Object.fromEntries(webResponse.headers),
    ...SECURITY_HEADERS,
    'cache-control': 'no-store',
  })
  response.end(await webResponse.text())
}

/** Verify the bearer token against the per-team token store. */
async function authenticate(request: IncomingMessage): Promise<AuthInfo | null> {
  try {
    const { authInfo } = await resolveBearerActor(headersFrom(request))
    return authInfo
  } catch (error) {
    if (error instanceof McpAuthError) return null
    throw error
  }
}

async function handleMcp(
  request: IncomingMessage,
  response: ServerResponse,
  body: string | undefined,
): Promise<void> {
  if (request.method !== 'POST' && request.method !== 'GET' && request.method !== 'DELETE') {
    sendJson(response, 405, { error: 'method_not_allowed' }, { allow: 'GET, POST, DELETE' })
    return
  }

  const auth = await authenticate(request)
  if (!auth) {
    await sendWebResponse(response, unauthorizedResponse())
    return
  }

  const host = request.headers.host ?? 'localhost'
  const url = 'http://' + host + (request.url ?? '/')

  // DNS-rebinding guard when a public base URL is configured (see adapter).
  // Validate the raw Host value: a constructed Request does not reliably
  // expose a host header in Node, which 403s every call when this is set.
  const publicBase = process.env.MCP_PUBLIC_BASE_URL?.replace(/\/+$/, '')
  if (publicBase) {
    const result = validateHostHeader(host, allowedMcpHostnames(publicBase))
    if (!result.ok) {
      await sendWebResponse(
        response,
        Response.json(
          { jsonrpc: '2.0', error: { code: -32000, message: result.message }, id: null },
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      return
    }
  }

  const abort = new AbortController()
  response.on('close', () => abort.abort())
  const webHeaders = headersFrom(request)
  webHeaders.delete('content-length')
  const webRequest = new Request(url, {
    method: request.method,
    headers: webHeaders,
    body,
    signal: abort.signal,
  })
  const webResponse = await mcpHandler.fetch(webRequest, { authInfo: auth })

  response.writeHead(webResponse.status, {
    ...Object.fromEntries(webResponse.headers),
    ...SECURITY_HEADERS,
    'cache-control': 'no-store',
  })
  if (!webResponse.body) {
    response.end()
    return
  }
  const reader = webResponse.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    response.write(value)
  }
  response.end()
}

export function createMcpHttpServer() {
  return createServer(async (request, response) => {
    const startedAt = Date.now()
    const url = new URL(request.url ?? '/', 'http://localhost')
    const requestId = crypto.randomUUID()

    response.on('finish', () => {
      log({
        level: response.statusCode >= 500 ? 'error' : 'info',
        msg: 'mcp_request',
        requestId,
        method: request.method,
        path: url.pathname,
        status: response.statusCode,
        durationMs: Date.now() - startedAt,
      })
    })

    applySecurityHeaders(response, url.pathname)

    try {
      if (url.pathname === '/healthz') {
        sendJson(response, 200, { status: 'ok', ...MCP_SERVER_INFO })
        return
      }

      if (url.pathname === '/.well-known/openai-apps-challenge') {
        const token = process.env.OPENAI_APPS_CHALLENGE_TOKEN?.trim()
        if (!token) {
          sendJson(response, 404, { error: 'challenge_not_configured' })
          return
        }
        response.writeHead(200, {
          'content-type': 'text/plain; charset=utf-8',
          'content-length': String(Buffer.byteLength(token)),
        })
        response.end(request.method === 'HEAD' ? undefined : token)
        return
      }

      if (url.pathname === '/docs/mcp-plugin') {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          sendJson(response, 405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD' })
          return
        }
        response.writeHead(200, {
          'content-type': 'text/plain; charset=utf-8',
          'content-length': String(Buffer.byteLength(PLUGIN_DOCS_TEXT)),
        })
        response.end(request.method === 'HEAD' ? undefined : PLUGIN_DOCS_TEXT)
        return
      }

      if (
        url.pathname === '/.well-known/oauth-protected-resource' ||
        url.pathname.startsWith('/.well-known/oauth-protected-resource/')
      ) {
        const payload = protectedResourcePayload()
        if (!payload) {
          sendJson(response, 404, { error: 'oauth_not_configured' })
          return
        }
        sendJson(response, 200, payload)
        return
      }

      if (url.pathname === '/api/public/requirements' || url.pathname === '/api/public/jobs') {
        const result = await handlePublicRequest({
          method: request.method,
          url: request.url,
          headers: headersFrom(request),
          clientIp: clientIp(request),
        })
        response.writeHead(result.status, {
          ...result.headers,
          'content-length': String(Buffer.byteLength(result.body)),
        })
        response.end(request.method === 'HEAD' ? undefined : result.body)
        return
      }

      if (url.pathname !== '/mcp') {
        sendJson(response, 404, { error: 'not_found' })
        return
      }

      const decision = limiter.check(clientIp(request))
      if (!decision.allowed) {
        sendJson(
          response,
          429,
          { error: 'rate_limited', retryAfterSeconds: Math.ceil(decision.retryAfterMs / 1000) },
          { 'retry-after': String(Math.ceil(decision.retryAfterMs / 1000)) },
        )
        return
      }

      const declaredLength = Number(request.headers['content-length'] ?? 0)
      if (declaredLength > MAX_BODY_BYTES) {
        sendJson(response, 413, { error: 'payload_too_large' })
        return
      }

      let body: string | undefined
      if (request.method === 'POST') {
        const chunks: Buffer[] = []
        let size = 0
        for await (const chunk of request) {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
          size += buffer.byteLength
          if (size > MAX_BODY_BYTES) {
            sendJson(response, 413, { error: 'payload_too_large' })
            return
          }
          chunks.push(buffer)
        }
        body = Buffer.concat(chunks).toString('utf8')
      }

      await handleMcp(request, response, body)
    } catch (error) {
      log({
        level: 'error',
        msg: 'mcp_request_failed',
        requestId,
        method: request.method,
        path: url.pathname,
        error: error instanceof Error ? error.message : String(error),
      })
      if (!response.headersSent) {
        sendJson(response, 500, { error: 'internal_error', requestId })
      } else {
        response.end()
      }
    }
  })
}

export async function startMcpHttpServer(): Promise<ReturnType<typeof createMcpHttpServer>> {
  const port = Number(process.env.MCP_HTTP_PORT ?? process.env.PORT ?? DEFAULT_PORT)
  const host = process.env.MCP_HTTP_HOST ?? '0.0.0.0'
  const server = createMcpHttpServer()

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve())
  })

  log({ level: 'info', msg: 'mcp_http_listening', host, port, path: '/mcp' })

  const shutdown = (signal: string) => {
    log({ level: 'info', msg: 'mcp_http_shutdown', signal })
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 5_000).unref()
  }
  process.once('SIGINT', () => shutdown('SIGINT'))
  process.once('SIGTERM', () => shutdown('SIGTERM'))

  return server
}

const entry = process.argv[1]
if (entry && import.meta.url === pathToFileURL(entry).href) {
  startMcpHttpServer().catch((error: unknown) => {
    log({ level: 'error', msg: 'mcp_http_failed', error: error instanceof Error ? error.message : String(error) })
    process.exitCode = 1
  })
}

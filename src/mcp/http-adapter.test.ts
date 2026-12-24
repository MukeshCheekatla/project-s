import { afterEach, describe, expect, it, vi } from 'vitest'
import { McpAuthError, type McpActor } from './auth'
import {
  createMcpHttpHandler,
  healthResponse,
  openaiChallengeResponse,
  pluginDocsResponse,
  protectedResourceResponse,
  type McpHttpDeps,
} from './http-adapter'

const fakeActor: McpActor = {
  teamId: 'team-a',
  actorId: 'user-1',
  role: 'seeker',
  scope: { teamId: 'team-a', userId: 'user-1', role: 'member' },
}

function makeHandler(overrides: McpHttpDeps = {}) {
  return createMcpHttpHandler({
    log: () => {},
    resolveActor: async (headers) => {
      if (headers.get('authorization') === 'Bearer good-token') return fakeActor
      throw new McpAuthError('invalid', 'Invalid bearer token')
    },
    ...overrides,
  })
}

function rpcRequest(method: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost/mcp', {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

const initializeBody = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'adapter-test', version: '1.0.0' },
  },
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('createMcpHttpHandler', () => {
  it('answers initialize for an authenticated caller', async () => {
    const handler = makeHandler()
    const response = await handler(
      rpcRequest('POST', initializeBody, { authorization: 'Bearer good-token' }),
    )
    expect(response.status).toBe(200)
    // SDK v2 legacy serving frames the single response as one SSE event.
    const text = await response.text()
    const dataLine = text
      .split('\n')
      .find((line) => line.startsWith('data:'))
    const body = JSON.parse(dataLine ? dataLine.slice(5).trim() : text) as {
      result?: { serverInfo?: { name?: string } }
    }
    expect(body.result?.serverInfo?.name).toBe('projects')
  })

  it('rejects unauthenticated calls with the Bearer challenge', async () => {
    const handler = makeHandler()
    const response = await handler(rpcRequest('POST', initializeBody))
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toContain('Bearer')
    const body = (await response.json()) as { error?: string }
    expect(body.error).toBe('unauthorized')
  })

  it('checks the method after limits and before auth', async () => {
    const handler = makeHandler()
    const response = await handler(rpcRequest('PUT', initializeBody))
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toContain('POST')
  })

  it('rejects streamed bodies over the cap with 413', async () => {
    const handler = makeHandler()
    const response = await handler(
      rpcRequest('POST', 'x'.repeat(1_000_001), { authorization: 'Bearer good-token' }),
    )
    expect(response.status).toBe(413)
  })

  it('keys the limiter by cf-connecting-ip, ignoring a spoofed x-forwarded-for', async () => {
    const keys: string[] = []
    const handler = makeHandler({
      limiter: {
        check: (key: string) => {
          keys.push(key)
          return { allowed: true, remaining: 119, retryAfterMs: 0 }
        },
      },
    })
    const response = await handler(
      rpcRequest('POST', initializeBody, {
        authorization: 'Bearer good-token',
        'cf-connecting-ip': '203.0.113.9',
        'x-forwarded-for': '1.1.1.1',
      }),
    )
    expect(response.status).toBe(200)
    expect(keys).toEqual(['203.0.113.9'])
  })

  it('rate-limits before auth when the limiter denies', async () => {
    const handler = makeHandler({
      limiter: { check: () => ({ allowed: false, remaining: 0, retryAfterMs: 5_000 }) },
    })
    const response = await handler(rpcRequest('POST', initializeBody))
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('5')
  })
})

describe('machine surface helpers', () => {
  it('health answers ok without a database', async () => {
    const response = healthResponse(new Request('http://localhost/healthz'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as { status?: string; name?: string }
    expect(body.status).toBe('ok')
    expect(body.name).toBe('projects')
  })

  it('plugin docs serves text and rejects other methods', async () => {
    const ok = pluginDocsResponse(new Request('http://localhost/docs/mcp-plugin'))
    expect(ok.status).toBe(200)
    const docsText = await ok.text()
    expect(docsText).toContain('Project S MCP plugin documentation')
    expect(docsText).toContain('GET /api/public/jobs (alias GET /api/public/requirements — same handler)')
    expect(docsText).toContain('post_job for post_requirement')
    expect(docsText).toContain('create_job for')
    expect(docsText).toContain('create_requirement)')
    expect(docsText.split('Employer tokens:').length - 1).toBe(1)
    expect(docsText).toContain('An employer')
    expect(docsText).toContain('works both desks (bench sales and technical recruiting)')
    const denied = pluginDocsResponse(
      new Request('http://localhost/docs/mcp-plugin', { method: 'POST' }),
    )
    expect(denied.status).toBe(405)
  })

  it('challenge and protected-resource are 404 until configured', async () => {
    vi.stubEnv('OPENAI_APPS_CHALLENGE_TOKEN', '')
    vi.stubEnv('MCP_PUBLIC_BASE_URL', '')
    vi.stubEnv('MCP_JWT_ISSUER', '')
    vi.stubEnv('OAUTH_ISSUER', '')
    const challenge = openaiChallengeResponse(new Request('http://localhost/.well-known/openai-apps-challenge'))
    expect(challenge.status).toBe(404)
    const resource = protectedResourceResponse(new Request('http://localhost/.well-known/oauth-protected-resource'))
    expect(resource.status).toBe(404)
  })
})

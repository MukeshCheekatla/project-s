import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./auth', async () => {
  const actual = await vi.importActual<typeof import('./auth')>('./auth')
  return {
    ...actual,
    resolveMcpActor: vi.fn(async (headers: Headers) => {
      if (headers.get('authorization') !== 'Bearer test-token') {
        throw new actual.McpAuthError('invalid', 'Invalid MCP token')
      }
      return {
        teamId: 'team-test',
        userId: 'user-test',
        actorId: 'user-test',
        role: 'bsr' as const,
        scope: { teamId: 'team-test', userId: 'user-test', role: 'admin' as const },
      }
    }),
  }
})

// Capture every key the standalone server's limiter sees, by wrapping (not
// replacing) @/api/public's rate limiter factory; behavior is unchanged.
const capturedLimiterKeys = vi.hoisted(() => [] as string[])

vi.mock('@/api/public', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/public')>()
  return {
    ...actual,
    createRateLimiter: (options: Parameters<typeof actual.createRateLimiter>[0]) => {
      const inner = actual.createRateLimiter(options)
      return {
        check: (key: string) => {
          capturedLimiterKeys.push(key)
          return inner.check(key)
        },
      }
    },
  }
})

import { createMcpHttpServer } from './http'

let baseUrl = ''
let server: ReturnType<typeof createMcpHttpServer>

beforeAll(async () => {
  server = createMcpHttpServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as AddressInfo
  baseUrl = 'http://127.0.0.1:' + address.port
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

const accept = 'application/json, text/event-stream'

function mcpRequest(body: unknown, token?: string) {
  return fetch(baseUrl + '/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept,
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  })
}

// SDK v2 legacy-stateless serving frames single-message responses as one
// SSE event; modern json mode answers plain JSON. Accept both wire shapes.
async function mcpJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if ((response.headers.get('content-type') ?? '').includes('text/event-stream')) {
    const dataLines = text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean)
    return JSON.parse(dataLines[dataLines.length - 1] ?? '')
  }
  return JSON.parse(text)
}

const initialize = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'vitest', version: '1.0.0' },
  },
}

describe('MCP streamable HTTP transport', () => {
  it('reports health without auth', async () => {
    const response = await fetch(baseUrl + '/healthz')
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ status: 'ok', name: 'projects' })
  })

  it('refuses /mcp without a bearer token', async () => {
    const response = await mcpRequest(initialize)
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toContain('Bearer')
  })

  it('sets API security headers on healthz', async () => {
    const response = await fetch(baseUrl + '/healthz')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
  })

  it('sets no-store on auth-adjacent responses regardless of status', async () => {
    const unauthorized = await mcpRequest(initialize)
    expect(unauthorized.status).toBe(401)
    expect(unauthorized.headers.get('cache-control')).toBe('no-store')
    expect(unauthorized.headers.get('x-content-type-options')).toBe('nosniff')
    expect(unauthorized.headers.get('x-frame-options')).toBe('DENY')

    const challenge = await fetch(baseUrl + '/.well-known/openai-apps-challenge')
    expect(challenge.headers.get('cache-control')).toBe('no-store')
    expect(challenge.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('refuses an invalid bearer token', async () => {
    const response = await mcpRequest(initialize, 'wrong-token')
    expect(response.status).toBe(401)
  })

  it('initializes a stateless MCP session with a valid token', async () => {
    const response = await mcpRequest(initialize, 'test-token')
    expect(response.status).toBe(200)
    const body = (await mcpJson(response)) as {
      result?: { serverInfo?: { name?: string }; instructions?: string }
    }
    expect(body.result?.serverInfo?.name).toBe('projects')
    expect(body.result?.instructions).toContain('authorization')
  })

  it('lists the full tool surface over HTTP', async () => {
    const response = await mcpRequest(
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      'test-token',
    )
    expect(response.status).toBe(200)
    const body = (await mcpJson(response)) as { result?: { tools?: Array<{ name: string }> } }
    const names = body.result?.tools?.map((tool) => tool.name) ?? []
    expect(names).toEqual(expect.arrayContaining(['whoami', 'create_submission', 'verify_integrity']))
  })

  it('serves published public requirements without auth', async () => {
    const response = await fetch(baseUrl + '/api/public/requirements?limit=1')
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data?: unknown[]; count?: number }
    expect(Array.isArray(body.data)).toBe(true)
    expect(body.count).toBe(body.data?.length)
  })

  it('rejects invalid public requirement filters with 400', async () => {
    const response = await fetch(baseUrl + '/api/public/requirements?limit=999')
    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'invalid_filters' } })
  })

  it('serves protected-resource metadata for the configured JWT issuer', async () => {
    const prevIssuer = process.env.MCP_JWT_ISSUER
    const prevBase = process.env.MCP_PUBLIC_BASE_URL
    process.env.MCP_JWT_ISSUER = 'https://idp.example.test'
    process.env.MCP_PUBLIC_BASE_URL = 'https://projects.example.test'
    try {
      const response = await fetch(baseUrl + '/.well-known/oauth-protected-resource')
      expect(response.status).toBe(200)
      const body = (await response.json()) as { authorization_servers?: string[] }
      expect(body.authorization_servers).toContain('https://idp.example.test')
    } finally {
      if (prevIssuer === undefined) delete process.env.MCP_JWT_ISSUER
      else process.env.MCP_JWT_ISSUER = prevIssuer
      if (prevBase === undefined) delete process.env.MCP_PUBLIC_BASE_URL
      else process.env.MCP_PUBLIC_BASE_URL = prevBase
    }
  })

  it('serves protected-resource metadata at the /mcp path suffix too', async () => {
    const prevIssuer = process.env.MCP_JWT_ISSUER
    const prevBase = process.env.MCP_PUBLIC_BASE_URL
    process.env.MCP_JWT_ISSUER = 'https://idp.example.test'
    process.env.MCP_PUBLIC_BASE_URL = 'https://projects.example.test'
    try {
      const response = await fetch(baseUrl + '/.well-known/oauth-protected-resource/mcp')
      expect(response.status).toBe(200)
      const body = (await response.json()) as { authorization_servers?: string[] }
      expect(body.authorization_servers).toContain('https://idp.example.test')
    } finally {
      if (prevIssuer === undefined) delete process.env.MCP_JWT_ISSUER
      else process.env.MCP_JWT_ISSUER = prevIssuer
      if (prevBase === undefined) delete process.env.MCP_PUBLIC_BASE_URL
      else process.env.MCP_PUBLIC_BASE_URL = prevBase
    }
  })

  it('includes the scope hint in the 401 WWW-Authenticate challenge', async () => {
    const prevIssuer = process.env.MCP_JWT_ISSUER
    const prevBase = process.env.MCP_PUBLIC_BASE_URL
    process.env.MCP_JWT_ISSUER = 'https://idp.example.test'
    process.env.MCP_PUBLIC_BASE_URL = 'https://projects.example.test'
    try {
      const response = await mcpRequest(initialize)
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toContain('resource_metadata=')
      expect(response.headers.get('www-authenticate')).toContain('scope="projects.read projects.write"')
    } finally {
      if (prevIssuer === undefined) delete process.env.MCP_JWT_ISSUER
      else process.env.MCP_JWT_ISSUER = prevIssuer
      if (prevBase === undefined) delete process.env.MCP_PUBLIC_BASE_URL
      else process.env.MCP_PUBLIC_BASE_URL = prevBase
    }
  })

  it('serves the OpenAI domain challenge token when configured', async () => {
    const previous = process.env.OPENAI_APPS_CHALLENGE_TOKEN
    process.env.OPENAI_APPS_CHALLENGE_TOKEN = 'challenge-token-123'
    try {
      const response = await fetch(baseUrl + '/.well-known/openai-apps-challenge')
      expect(response.status).toBe(200)
      await expect(response.text()).resolves.toBe('challenge-token-123')
    } finally {
      if (previous === undefined) delete process.env.OPENAI_APPS_CHALLENGE_TOKEN
      else process.env.OPENAI_APPS_CHALLENGE_TOKEN = previous
    }
  })

  it('serves the MCP plugin documentation page referenced by PRM', async () => {
    const response = await fetch(baseUrl + '/docs/mcp-plugin')
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('Project S')
    expect(text).toContain('provenance')
  })

  it('returns 404 when OAuth metadata is not configured', async () => {
    const previous = process.env.OAUTH_ISSUER
    delete process.env.OAUTH_ISSUER
    const response = await fetch(baseUrl + '/.well-known/oauth-protected-resource')
    expect(response.status).toBe(404)
    if (previous) process.env.OAUTH_ISSUER = previous
  })

  it('keys the /mcp limiter by cf-connecting-ip, ignoring a spoofed x-forwarded-for', async () => {
    const before = capturedLimiterKeys.length
    const response = await fetch(baseUrl + '/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept,
        'cf-connecting-ip': '203.0.113.77',
        'x-forwarded-for': '1.1.1.1',
      },
      body: JSON.stringify(initialize),
    })
    // The limiter runs before auth, so an unauthenticated call still proves
    // which address the request was bucketed under.
    expect(response.status).toBe(401)
    expect(capturedLimiterKeys.slice(before)).toEqual(['203.0.113.77'])
  })
})

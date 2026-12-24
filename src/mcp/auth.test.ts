import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  McpAuthError,
  assertMcpTeamAccess,
  bearerHeaders,
  MCP_TOKEN_TTL_MS,
  hashToken,
  requireMcpRole,
  resolveMcpActor,
  tokenFromEnvironment,
  type McpTokenRecord,
  type McpTokenStore,
} from './auth'
import {
  createRateLimiter,
  parsePublicRequirementFilters,
  projectPublicRequirement,
} from '../api/public'

const rawToken = 'tl_live_abc123'
const row: McpTokenRecord = {
  id: 'tok-1',
  teamId: 'team-a',
  userId: 'user-1',
  tokenHash: hashToken(rawToken),
  role: 'bsr',
  revokedAt: null,
}

function storeWith(...rows: McpTokenRecord[]): McpTokenStore {
  return {
    async findByTokenHash(tokenHash) {
      return rows.find((candidate) => candidate.tokenHash === tokenHash) ?? null
    },
  }
}

function bearer(token: string | undefined) {
  const headers = new Headers()
  if (token !== undefined) headers.set('Authorization', `Bearer ${token}`)
  return headers
}

async function authError(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(McpAuthError)
    return error as McpAuthError
  }
  throw new Error('Expected resolveMcpActor to reject')
}

describe('hashToken', () => {
  it('matches the SHA-256 of the raw token (no raw storage, no secret prefix)', () => {
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
    expect(hashToken(rawToken)).toBe(createHash('sha256').update(rawToken).digest('hex'))
  })

  it('is deterministic and distinguishes different tokens', () => {
    expect(hashToken(rawToken)).toBe(hashToken(rawToken))
    expect(hashToken(rawToken)).not.toBe(hashToken('tl_live_other'))
  })
})

describe('resolveMcpActor', () => {
  it('rejects a missing token without resolving a team or actor', async () => {
    const error = await authError(resolveMcpActor(new Headers(), storeWith(row)))
    expect(error.code).toBe('missing')
  })

  it('rejects a malformed authorization header', async () => {
    const basic = new Headers({ Authorization: 'Basic abc' })
    expect((await authError(resolveMcpActor(basic, storeWith(row)))).code).toBe('invalid')

    const emptyBearer = new Headers({ Authorization: 'Bearer' })
    expect((await authError(resolveMcpActor(emptyBearer, storeWith(row)))).code).toBe('invalid')
  })

  it('rejects an unknown token', async () => {
    const error = await authError(resolveMcpActor(bearer('not-a-real-token'), storeWith(row)))
    expect(error.code).toBe('invalid')
  })

  it('rejects a revoked token even though its hash is known', async () => {
    const revoked = { ...row, id: 'tok-2', revokedAt: new Date('2026-12-01T00:00:00Z') }
    const error = await authError(
      resolveMcpActor(bearer(rawToken), storeWith(revoked)),
    )
    expect(error.code).toBe('revoked')
  })

  it('rejects an expired token as plain invalid (no expiry leak)', async () => {
    const expired = { ...row, expiresAt: new Date(Date.now() - 1000) }
    const error = await authError(resolveMcpActor(bearer(rawToken), storeWith(expired)))
    expect(error.code).toBe('invalid')
    expect(error.message).toBe('Invalid bearer token')
  })

  it('accepts a token whose expiry is still in the future', async () => {
    const live = { ...row, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) }
    const actor = await resolveMcpActor(bearer(rawToken), storeWith(live))
    expect(actor.actorId).toBe('user-1')
  })

  it('accepts a legacy token with null expiry (never expires)', async () => {
    const legacy = { ...row, expiresAt: null }
    const actor = await resolveMcpActor(bearer(rawToken), storeWith(legacy))
    expect(actor.actorId).toBe('user-1')
  })

  it('carries token expiry and last-used from the opaque row as ISO strings', async () => {
    const expiresAt = new Date('2027-03-01T00:00:00.000Z')
    const lastUsedAt = new Date('2026-12-10T12:00:00.000Z')
    const actor = await resolveMcpActor(bearer(rawToken), storeWith({ ...row, expiresAt, lastUsedAt }))
    expect(actor.tokenExpiresAt).toBe(expiresAt.toISOString())
    expect(actor.tokenLastUsedAt).toBe(lastUsedAt.toISOString())
  })

  it('reports null expiry/last-used for a legacy opaque token row', async () => {
    const actor = await resolveMcpActor(bearer(rawToken), storeWith({ ...row, expiresAt: null, lastUsedAt: null }))
    expect(actor.tokenExpiresAt).toBeNull()
    expect(actor.tokenLastUsedAt).toBeNull()
  })

  it('stamps newly issued tokens with a 90-day TTL', () => {
    expect(MCP_TOKEN_TTL_MS).toBe(90 * 24 * 60 * 60 * 1000)
  })

  it('does not touch lastUsedAt when it was stamped within the last hour', async () => {
    const touchLastUsed = vi.fn(async () => {})
    const recent = { ...row, lastUsedAt: new Date() }
    const store: McpTokenStore = {
      async findByTokenHash() { return recent },
      touchLastUsed,
    }
    const actor = await resolveMcpActor(bearer(rawToken), store)
    expect(actor.actorId).toBe('user-1')
    expect(touchLastUsed).not.toHaveBeenCalled()
  })

  it('touches lastUsedAt when it is null or stale (over an hour)', async () => {
    const touchLastUsed = vi.fn(async () => {})
    const stale = { ...row, lastUsedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }
    const store: McpTokenStore = {
      async findByTokenHash() { return stale },
      touchLastUsed,
    }
    await resolveMcpActor(bearer(rawToken), store)
    expect(touchLastUsed).toHaveBeenCalledOnce()
    expect(touchLastUsed).toHaveBeenCalledWith('tok-1', expect.any(Date))

    const neverUsed = { ...row, lastUsedAt: null }
    const nullStore: McpTokenStore = {
      async findByTokenHash() { return neverUsed },
      touchLastUsed,
    }
    touchLastUsed.mockClear()
    await resolveMcpActor(bearer(rawToken), nullStore)
    expect(touchLastUsed).toHaveBeenCalledOnce()
    expect(touchLastUsed).toHaveBeenCalledWith('tok-1', expect.any(Date))
  })

  it('never fails auth when the lastUsedAt touch throws', async () => {
    const touchLastUsed = vi.fn(async () => { throw new Error('db down') })
    const store: McpTokenStore = {
      async findByTokenHash() { return { ...row, lastUsedAt: null } },
      touchLastUsed,
    }
    const actor = await resolveMcpActor(bearer(rawToken), store)
    expect(actor.actorId).toBe('user-1')
    expect(touchLastUsed).toHaveBeenCalledOnce()
  })

  it('rejects a token whose owner has no membership row (removed member)', async () => {
    const removed = { ...row, companyRole: null }
    const error = await authError(resolveMcpActor(bearer(rawToken), storeWith(removed)))
    expect(error.code).toBe('revoked')
  })

  it('rejects a token row with an unknown role', async () => {
    const malformed = { ...row, role: 'owner' }
    const error = await authError(resolveMcpActor(bearer(rawToken), storeWith(malformed)))
    expect(error.code).toBe('invalid')
  })

  it('resolves team and actor from the token only, with a member TeamScope', async () => {
    const actor = await resolveMcpActor(bearer(rawToken), storeWith(row))

    expect(actor.teamId).toBe('team-a')
    expect(actor.actorId).toBe('user-1')
    expect(actor.role).toBe('bsr')
    expect(actor.scope).toEqual({ teamId: 'team-a', userId: 'user-1', role: 'member' })
  })

  it('carries the company role from the membership row (owner/admin/member)', async () => {
    const adminRow = { ...row, companyRole: 'admin' }
    const actor = await resolveMcpActor(bearer(rawToken), storeWith(adminRow))
    expect(actor.scope).toEqual({ teamId: 'team-a', userId: 'user-1', role: 'admin' })

    const memberRow = { ...row, companyRole: 'member' }
    const member = await resolveMcpActor(bearer(rawToken), storeWith(memberRow))
    expect(member.scope.role).toBe('member')

    const ownerRow = { ...row, companyRole: 'owner' }
    const owner = await resolveMcpActor(bearer(rawToken), storeWith(ownerRow))
    expect(owner.scope.role).toBe('owner')
  })

  it('ignores client-supplied team id and role headers', async () => {
    const headers = bearer(rawToken)
    headers.set('x-team-id', 'team-b')
    headers.set('x-mcp-role', 'operator')

    const actor = await resolveMcpActor(headers, storeWith(row))
    expect(actor.teamId).toBe('team-a')
    expect(actor.role).toBe('bsr')
    expect(() => assertMcpTeamAccess(actor, 'team-b')).toThrow(McpAuthError)
  })

  it('refuses access to another team even with a valid token', () => {
    const actor = {
      teamId: 'team-a',
      actorId: 'user-1',
      role: 'bsr' as const,
      scope: { teamId: 'team-a', userId: 'user-1', role: 'member' as const },
    }
    expect(() => assertMcpTeamAccess(actor, 'team-a')).not.toThrow()
    try {
      assertMcpTeamAccess(actor, 'team-b')
    } catch (error) {
      expect((error as McpAuthError).code).toBe('cross_team')
      return
    }
    throw new Error('Expected cross-team access to be refused')
  })

  it('enforces the role allowlist independently of tool arguments', async () => {
    const actor = await resolveMcpActor(bearer(rawToken), storeWith(row))
    expect(() => requireMcpRole(actor, ['bsr'])).not.toThrow()
    try {
      requireMcpRole(actor, ['tr'], { tool: 'create_requirement' })
    } catch (error) {
      expect((error as McpAuthError).code).toBe('forbidden')
      return
    }
    throw new Error('Expected a BSR token to be refused a TR-only tool')
  })

  it('widens a company admin to the functional sides only', () => {
    const adminActor = {
      teamId: 'team-a',
      actorId: 'user-1',
      role: 'bsr' as const,
      scope: { teamId: 'team-a', userId: 'user-1', role: 'admin' as const },
    }
    expect(() => requireMcpRole(adminActor, ['bsr'])).not.toThrow()
    expect(() => requireMcpRole(adminActor, ['tr'])).not.toThrow()
    expect(() => requireMcpRole(adminActor, ['consultant'])).toThrow(/cannot call/)

    const ownerActor = {
      ...adminActor,
      role: 'tr' as const,
      scope: { ...adminActor.scope, role: 'owner' as const },
    }
    expect(() => requireMcpRole(ownerActor, ['bsr'])).not.toThrow()
    expect(() => requireMcpRole(ownerActor, ['tr'])).not.toThrow()
    expect(() => requireMcpRole(ownerActor, ['operator'])).toThrow(/cannot call/)
  })

  it('never widens external tokens (seeker/consultant/registry) into functional sides', () => {
    for (const role of ['seeker', 'consultant', 'registry_peer', 'operator'] as const) {
      const actor = {
        teamId: 'team-a',
        actorId: 'user-1',
        role,
        scope: { teamId: 'team-a', userId: 'user-1', role: 'owner' as const },
      }
      expect(() => requireMcpRole(actor, ['bsr']), role).toThrow(/cannot call/)
      expect(() => requireMcpRole(actor, ['tr']), role).toThrow(/cannot call/)
    }
  })

  it('allows an employer token on both functional sides, and nowhere else', () => {
    const actor = {
      teamId: 'team-a',
      actorId: 'user-1',
      role: 'employer' as const,
      scope: { teamId: 'team-a', userId: 'user-1', role: 'member' as const },
    }
    expect(() => requireMcpRole(actor, ['bsr'])).not.toThrow()
    expect(() => requireMcpRole(actor, ['tr'])).not.toThrow()
    expect(() => requireMcpRole(actor, ['consultant'])).toThrow(/cannot call/)
    expect(() => requireMcpRole(actor, ['operator'])).toThrow(/cannot call/)
    expect(() => requireMcpRole(actor, ['seeker'])).toThrow(/cannot call/)
  })
})

describe('OAuth JWT resource-server path (OpenAI/Claude connectors)', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'test-key-1', alg: 'RS256', use: 'sig' }
  const issuer = 'https://idp.example.test'
  const audience = 'https://projects.example.test'

  function b64url(value: unknown): string {
    return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')
  }

  function makeJwt(overrides: Record<string, unknown> = {}, header: Record<string, unknown> = {}): string {
    const now = Math.floor(Date.now() / 1000)
    const head = b64url({ alg: 'RS256', typ: 'JWT', kid: 'test-key-1', ...header })
    const payload = b64url({
      iss: issuer,
      aud: audience,
      sub: 'user-jwt-1',
      team_id: 'team-a',
      mcp_role: 'tr',
      iat: now,
      exp: now + 600,
      ...overrides,
    })
    const signature = sign('RSA-SHA256', Buffer.from(head + '.' + payload), privateKey).toString('base64url')
    return head + '.' + payload + '.' + signature
  }

  function configureJwt() {
    process.env.MCP_JWT_ISSUER = issuer
    process.env.MCP_JWT_AUDIENCE = audience
    process.env.MCP_JWT_JWKS_URL = 'https://idp.example.test/.well-known/jwks.json'
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ keys: [jwk] }) })))
  }

  afterEach(() => {
    delete process.env.MCP_JWT_ISSUER
    delete process.env.MCP_JWT_AUDIENCE
    delete process.env.MCP_JWT_JWKS_URL
    delete process.env.MCP_JWT_REQUIRED_SCOPE
    vi.unstubAllGlobals()
  })

  it('rejects a JWT whose actor is not a member of the claimed team', async () => {
    configureJwt()
    const noMembership: McpTokenStore = {
      async findByTokenHash() {
        return null
      },
      async findMembership() {
        return null
      },
    }
    const error = await authError(resolveMcpActor(bearer(makeJwt()), noMembership))
    expect(error.code).toContain('invalid')
  })

  it('derives JWT company scope from the membership row, not the claim', async () => {
    configureJwt()
    const adminMembership: McpTokenStore = {
      async findByTokenHash() {
        return null
      },
      async findMembership() {
        return { role: 'admin' }
      },
    }
    const actor = await resolveMcpActor(bearer(makeJwt()), adminMembership)
    expect(actor.scope.role).toBe('admin')

    const ownerMembership: McpTokenStore = {
      async findByTokenHash() {
        return null
      },
      async findMembership() {
        return { role: 'owner' }
      },
    }
    const owner = await resolveMcpActor(bearer(makeJwt()), ownerMembership)
    expect(owner.scope.role).toBe('owner')
  })

  it('resolves team, actor and role from verified JWT claims', async () => {
    configureJwt()
    const actor = await resolveMcpActor(bearer(makeJwt()), storeWith())
    expect(actor.teamId).toBe('team-a')
    expect(actor.actorId).toBe('user-jwt-1')
    expect(actor.role).toBe('tr')
    expect(actor.scope).toEqual({ teamId: 'team-a', userId: 'user-jwt-1', role: 'member' })
  })

  it('leaves token expiry/last-used undefined for JWT actors (no invented values)', async () => {
    configureJwt()
    const actor = await resolveMcpActor(bearer(makeJwt()), storeWith())
    expect(actor.tokenExpiresAt).toBeUndefined()
    expect(actor.tokenLastUsedAt).toBeUndefined()
  })

  it('rejects an expired JWT', async () => {
    configureJwt()
    const now = Math.floor(Date.now() / 1000)
    const error = await authError(resolveMcpActor(bearer(makeJwt({ exp: now - 3600 })), storeWith()))
    expect(error.code).toBe('invalid')
  })

  it('rejects a JWT for another audience', async () => {
    configureJwt()
    const error = await authError(resolveMcpActor(bearer(makeJwt({ aud: 'https://someone-else.example.test' })), storeWith()))
    expect(error.code).toBe('invalid')
  })

  it('rejects a tampered JWT (role escalation without re-signing)', async () => {
    configureJwt()
    const parts = makeJwt().split('.')
    const payload = JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>
    payload.mcp_role = 'operator'
    const tampered = parts[0] + '.' + b64url(payload) + '.' + parts[2]
    const error = await authError(resolveMcpActor(bearer(tampered), storeWith()))
    expect(error.code).toBe('invalid')
  })

  it('rejects a JWT without a team claim', async () => {
    configureJwt()
    const error = await authError(resolveMcpActor(bearer(makeJwt({ team_id: undefined })), storeWith()))
    expect(error.code).toBe('invalid')
  })

  it('enforces the required scope when configured', async () => {
    configureJwt()
    process.env.MCP_JWT_REQUIRED_SCOPE = 'mcp'
    expect((await authError(resolveMcpActor(bearer(makeJwt()), storeWith()))).code).toBe('invalid')
    const actor = await resolveMcpActor(bearer(makeJwt({ scope: 'openid mcp' })), storeWith())
    expect(actor.role).toBe('tr')
  })

  it('still accepts a Project S hashed token when JWT is configured', async () => {
    configureJwt()
    const actor = await resolveMcpActor(bearer(rawToken), storeWith(row))
    expect(actor.teamId).toBe('team-a')
    expect(actor.role).toBe('bsr')
  })
})

describe('stdio token source', () => {
  it('reads a raw token or a full authorization header from the environment', () => {
    expect(tokenFromEnvironment({ MCP_AUTH_TOKEN: rawToken })).toBe(rawToken)
    expect(tokenFromEnvironment({ MCP_AUTHORIZATION: `Bearer ${rawToken}` })).toBe(rawToken)
    expect(tokenFromEnvironment({})).toBeUndefined()
  })

  it('builds a bearer header only when a token is present', async () => {
    const headers = bearerHeaders(rawToken)
    const actor = await resolveMcpActor(headers, storeWith(row))
    expect(actor.teamId).toBe('team-a')
    expect((await authError(resolveMcpActor(bearerHeaders(undefined), storeWith(row)))).code).toBe(
      'missing',
    )
  })
})

describe('public read API helpers', () => {
  it('validates and types filters, with safe defaults', () => {
    expect(parsePublicRequirementFilters({})).toEqual({
      q: '',
      state: '',
      city: '',
      skills: [],
      workMode: 'all',
      employmentType: 'all',
      location: '',
      company: '',
      posted: 'any',
      visa: '',
      experience: 'all',
      workType: 'any',
      jobType: 'all',
      education: 'all',
      compensation: 'all',
      securityClearance: 'all',
      category: '',
      experienceLevel: 'all',
      minRate: null,
      maxRate: null,
      limit: 20,
    })
    const parsed = parsePublicRequirementFilters({
      q: 'data engineer',
      skills: 'sql, python',
      workMode: 'remote',
      employmentType: 'c2c',
      minRate: '70',
      maxRate: '120',
      limit: '5',
    })
    expect(parsed.skills).toEqual(['sql', 'python'])
    expect(parsed.minRate).toBe(70)
    expect(parsed.limit).toBe(5)
    expect(() => parsePublicRequirementFilters({ limit: '500' })).toThrow()
  })

  it('limits requests per client and recovers after the window', () => {
    let now = 1_000
    const limiter = createRateLimiter({ limit: 2, windowMs: 1_000, now: () => now })
    expect(limiter.check('ip-1').allowed).toBe(true)
    expect(limiter.check('ip-1').allowed).toBe(true)
    const blocked = limiter.check('ip-1')
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterMs).toBeGreaterThan(0)
    expect(limiter.check('ip-2').allowed).toBe(true)
    now = 2_001
    expect(limiter.check('ip-1').allowed).toBe(true)
  })

  it('projects only public-safe requirement fields', () => {
    const projected = projectPublicRequirement({
      id: 'req-1',
      title: 'Data Engineer',
      skills: ['SQL'],
      workMode: 'remote',
      employmentType: 'c2c',
      rateUsd: 90,
      experienceMin: 5,
      experienceMax: 9,
      workAuthorization: 'USC only',
      description: 'Public JD',
      location: 'Remote',
      expiresAt: new Date('2026-12-31T00:00:00Z'),
      publishedAt: new Date('2026-12-01T00:00:00Z'),
      status: 'open',
      teamId: 'team-secret',
      createdById: 'user-secret',
      recruiterEmail: 'private@example.test',
      notes: 'private note',
      source: 'private source',
      slug: 'data-engineer',
    })
    const json = JSON.stringify(projected)
    for (const pii of ['team-secret', 'user-secret', 'private@example.test', 'private note', 'private source']) {
      expect(json).not.toContain(pii)
    }
    expect(projected).toMatchObject({ id: 'req-1', title: 'Data Engineer', rateUsd: 90 })
  })
})

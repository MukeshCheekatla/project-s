import { generateKeyPairSync, sign } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { db } from '../db'
import { team, teamMember, user } from '../db/schema'
import { McpAuthError, resolveMcpActor } from './auth'

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'test-key-1', alg: 'RS256', use: 'sig' }
const issuer = 'https://idp.example.test'
const audience = 'https://projects.example.test'

const teamA = crypto.randomUUID()
const teamB = crypto.randomUUID()
const memberId = crypto.randomUUID()
const adminMemberId = crypto.randomUUID()
const outsiderId = crypto.randomUUID()

function b64url(value: unknown): string {
  return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')
}

function makeJwt(overrides: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000)
  const head = b64url({ alg: 'RS256', typ: 'JWT', kid: 'test-key-1' })
  const payload = b64url({
    iss: issuer,
    aud: audience,
    sub: memberId,
    team_id: teamA,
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

function bearer(token: string): Headers {
  const headers = new Headers()
  headers.set('Authorization', 'Bearer ' + token)
  return headers
}

beforeAll(async () => {
  await db.insert(user).values([
    { id: memberId, name: 'Jwt Member', email: 'jwt-member-' + memberId + '@example.test' },
    { id: adminMemberId, name: 'Jwt Admin', email: 'jwt-admin-' + adminMemberId + '@example.test' },
    { id: outsiderId, name: 'Jwt Outsider', email: 'jwt-outsider-' + outsiderId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamA, name: 'JWT team A', createdById: memberId },
    { id: teamB, name: 'JWT team B', createdById: outsiderId },
  ])
  await db.insert(teamMember).values([
    { teamId: teamA, userId: memberId, role: 'member', isDefault: true },
    { teamId: teamA, userId: adminMemberId, role: 'admin', isDefault: false },
    { teamId: teamB, userId: outsiderId, role: 'admin', isDefault: true },
  ])
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, memberId))
  await db.delete(user).where(eq(user.id, adminMemberId))
  await db.delete(user).where(eq(user.id, outsiderId))
  await db.delete(team).where(eq(team.id, teamA))
  await db.delete(team).where(eq(team.id, teamB))
})

afterEach(() => {
  delete process.env.MCP_JWT_ISSUER
  delete process.env.MCP_JWT_AUDIENCE
  delete process.env.MCP_JWT_JWKS_URL
  vi.unstubAllGlobals()
})

describe('JWT membership against PostgreSQL', () => {
  it('resolves a verified JWT for an actual team member', async () => {
    configureJwt()
    const actor = await resolveMcpActor(bearer(makeJwt()))
    expect(actor.teamId).toBe(teamA)
    expect(actor.actorId).toBe(memberId)
    expect(actor.scope.role).toBe('member')
  })

  it('rejects a verified JWT naming a team the actor does not belong to', async () => {
    configureJwt()
    await expect(resolveMcpActor(bearer(makeJwt({ sub: outsiderId })))).rejects.toBeInstanceOf(McpAuthError)
  })

  it('carries admin scope only from an admin membership row', async () => {
    configureJwt()
    const actor = await resolveMcpActor(bearer(makeJwt({ sub: adminMemberId })))
    expect(actor.scope.role).toBe('admin')
  })
})

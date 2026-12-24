import { randomBytes } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { mcpToken, teamMember } from '@/db/schema'
import { hashToken } from '@/lib/token-hash'
import { appendActivity } from '@/features/activity/server'
import { appendEvent } from '@/features/provenance/server'
import { mcpTokenIssued, mcpTokenRevoked } from '@/features/provenance/server'
import { requireAdmin, type TeamRole, type TeamScope } from '@/features/teams/server'
import type { McpRole } from './roles'

/**
 * Thin adapter between the auth module and the canonical mcpToken table.
 * Only the hashed token is ever used as a lookup key; raw tokens are not stored.
 */

/** Only the fields auth needs. A revoked token never resolves an actor. */
export type McpTokenRecord = {
  id: string
  teamId: string
  userId: string
  tokenHash: string
  role: string
  revokedAt: Date | null
  /** Null/undefined = legacy token that never expires; a past date means expired. Optional so test doubles stay valid. */
  expiresAt?: Date | null
  /** Last successful resolution; null/undefined when never touched (or store does not report it). */
  lastUsedAt?: Date | null
  /** Company membership role ('owner' | 'admin' | 'member') for (teamId, userId), looked up server-side. Null when no membership row exists. */
  companyRole?: string | null
}

export interface McpTokenStore {
  findByTokenHash(tokenHash: string): Promise<McpTokenRecord | null>
  /** Membership lookup for the JWT path. Optional so lightweight test doubles stay valid; the production store always implements it. */
  findMembership?(teamId: string, userId: string): Promise<{ role: string } | null>
  /** Best-effort lastUsedAt stamp after a successful resolution. Optional so lightweight test doubles stay valid; the production store always implements it. */
  touchLastUsed?(tokenId: string, at: Date): Promise<void>
}

/** Lifetime of a newly issued opaque token: 90 days. Legacy rows with expiresAt null never expire. */
export const MCP_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000

/** Re-exported so auth adapters keep one import surface; the implementation is shared with invites. */
export { hashToken }

/** The only production lookup: hash in, token row out. No raw token is stored. */
export const drizzleMcpTokenStore: McpTokenStore = {
  async findByTokenHash(tokenHash) {
    const [row] = await db
      .select({
        id: mcpToken.id,
        teamId: mcpToken.teamId,
        userId: mcpToken.userId,
        tokenHash: mcpToken.tokenHash,
        role: mcpToken.role,
        revokedAt: mcpToken.revokedAt,
        expiresAt: mcpToken.expiresAt,
        lastUsedAt: mcpToken.lastUsedAt,
        companyRole: teamMember.role,
      })
      .from(mcpToken)
      .leftJoin(teamMember, and(eq(teamMember.teamId, mcpToken.teamId), eq(teamMember.userId, mcpToken.userId)))
      .where(eq(mcpToken.tokenHash, tokenHash))
      .limit(1)
    return row ?? null
  },
  async touchLastUsed(tokenId, at) {
    await db.update(mcpToken).set({ lastUsedAt: at }).where(eq(mcpToken.id, tokenId))
  },
  async findMembership(teamId, userId) {
    const [member] = await db
      .select({ role: teamMember.role })
      .from(teamMember)
      .where(and(eq(teamMember.teamId, teamId), eq(teamMember.userId, userId)))
      .limit(1)
    return member ?? null
  },
}

export type IssuedMcpToken = {
  id: string
  /** Returned once, at issue time. Only its hash is persisted. */
  token: string
  role: McpRole
  label: string | null
  createdAt: Date
  /** Expiry stamped at issuance (now + MCP_TOKEN_TTL_MS unless overridden). Optional so existing test doubles stay valid. */
  expiresAt?: Date | null
}

/** Membership roles are the only source of company powers; anything unknown is an ordinary member. */
export function teamRoleOf(value: string | null | undefined): TeamRole {
  return value === 'owner' || value === 'admin' ? value : 'member'
}

/**
 * Issue a per-actor bearer token. Owner/admin only (the web company-admin
 * permission): the caller must administer the target company, and the target
 * user must be a verified member of it. The role on the token is the MCP
 * allowlist role, so a token cannot widen its own access later.
 */
export async function issueMcpTokenRecord(
  scope: TeamScope,
  input: { role: McpRole; label?: string; userId?: string; teamId?: string; expiresAt?: Date },
): Promise<IssuedMcpToken> {
  requireAdmin(scope)
  let targetTeamId = scope.teamId
  if (input.teamId && input.teamId !== scope.teamId) {
    const [callerMember] = await db
      .select({ role: teamMember.role })
      .from(teamMember)
      .where(and(eq(teamMember.teamId, input.teamId), eq(teamMember.userId, scope.userId)))
      .limit(1)
    if (!callerMember || (callerMember.role !== 'owner' && callerMember.role !== 'admin')) {
      throw new Error('Only a company admin or the owner of that team can issue tokens for it')
    }
    targetTeamId = input.teamId
  }
  const targetUserId = input.userId ?? scope.userId
  const [targetMember] = await db
    .select({ role: teamMember.role })
    .from(teamMember)
    .where(and(eq(teamMember.teamId, targetTeamId), eq(teamMember.userId, targetUserId)))
    .limit(1)
  if (!targetMember) throw new Error('That person is not a member of that company')
  const targetScope: TeamScope = {
    teamId: targetTeamId,
    userId: targetUserId,
    role: teamRoleOf(targetMember.role),
  }
  const token = 'projects_' + randomBytes(32).toString('base64url')
  const expiresAt = input.expiresAt ?? new Date(Date.now() + MCP_TOKEN_TTL_MS)

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(mcpToken)
      .values({
        id: crypto.randomUUID(),
        teamId: targetTeamId,
        userId: targetUserId,
        tokenHash: hashToken(token),
        role: input.role,
        label: input.label?.trim() || null,
        expiresAt,
      })
      .returning({
        id: mcpToken.id,
        role: mcpToken.role,
        label: mcpToken.label,
        createdAt: mcpToken.createdAt,
        expiresAt: mcpToken.expiresAt,
      })

    await appendEvent(
      targetScope,
      mcpTokenIssued({ tokenId: row.id, role: input.role, label: row.label }),
      tx,
    )
    await appendActivity(
      scope,
      {
        kind: 'token.issued',
        summary: `Issued a ${input.role} MCP token${row.label ? ` (${row.label})` : ''}`,
        metadata: { tokenId: row.id, userId: targetUserId, role: input.role },
      },
      tx,
    )

    return {
      id: row.id,
      token,
      role: input.role,
      label: row.label,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    }
  })
}

/** Company admins can audit the company's credentials; hashes are never returned. */
export async function listMcpTokenRecords(scope: TeamScope) {
  requireAdmin(scope)
  return db
    .select({
      id: mcpToken.id,
      userId: mcpToken.userId,
      role: mcpToken.role,
      label: mcpToken.label,
      createdAt: mcpToken.createdAt,
      lastUsedAt: mcpToken.lastUsedAt,
      revokedAt: mcpToken.revokedAt,
    })
    .from(mcpToken)
    .where(eq(mcpToken.teamId, scope.teamId))
    .orderBy(desc(mcpToken.createdAt))
}

/** Revoke one token inside the caller's company. The row is kept for audit. */
export async function revokeMcpTokenRecord(scope: TeamScope, id: string) {
  requireAdmin(scope)

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(mcpToken)
      .set({ revokedAt: new Date() })
      .where(and(eq(mcpToken.id, id), eq(mcpToken.teamId, scope.teamId)))
      .returning({ id: mcpToken.id, revokedAt: mcpToken.revokedAt })
    if (!row) throw new Error('MCP token not found for this company')

    await appendEvent(
      scope,
      mcpTokenRevoked({ tokenId: row.id, revokedAt: row.revokedAt }),
      tx,
    )
    await appendActivity(
      scope,
      {
        kind: 'token.revoked',
        summary: 'Revoked an MCP token',
        metadata: { tokenId: row.id },
      },
      tx,
    )

    return row
  })
}

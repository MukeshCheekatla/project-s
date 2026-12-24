import { z } from 'zod'

import { McpAuthError, resolveMcpActor, tokenFromEnvironment, type McpRole } from '../auth'
import type { TeamScope } from '@/features/teams/server'

/**
 * Structural view of the SDK v2 handler context (ServerContext) that tool
 * callbacks receive: verified auth info and the original HTTP request live
 * under ctx.http, request _meta under ctx.mcpReq. Declared structurally so
 * tests can fake the context without the SDK types.
 */
export type McpToolExtra = {
  http?: {
    authInfo?: { token?: string }
    req?: Request
  }
  mcpReq?: { _meta?: Record<string, unknown> }
  [key: string]: unknown
}

/**
 * Structural shape the tools need from resolveMcpActor. The authoritative
 * definition lives in ../auth; this avoids a circular dependency and lets the
 * server adapt its actor type without the tools knowing about token storage.
 */
export type McpActorLike = {
  teamId: string
  actorId?: string
  userId?: string
  role: McpRole
  scope?: { teamId?: string; userId?: string; role?: string }
  /** OAuth scopes when the actor came from a verified JWT; absent for opaque tokens. */
  scopes?: string[]
  /** Opaque-token expiry/last-used ISO stamps (mirror of ../auth McpActor); absent for JWT actors. */
  tokenExpiresAt?: string | null
  tokenLastUsedAt?: string | null
}

export type McpResolveActor = (
  extra: McpToolExtra,
) => McpActorLike | null | Promise<McpActorLike | null>

/** Supplied by src/mcp/server.ts; the tools never resolve a token themselves. */
export type McpToolContext = { resolveMcpActor: McpResolveActor }

export const roleSets = {
  employer: ['employer'],
  bsr: ['bsr'],
  tr: ['tr'],
  consultant: ['consultant'],
  seeker: ['seeker'],
  registry_peer: ['registry_peer'],
  operator: ['operator'],
} as const satisfies Record<McpRole, readonly McpRole[]>

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The one tool-actor resolver. Token precedence: transport authInfo, then
 * _meta, then request headers, then the stdio environment token. Every
 * transport builds headers the same way here; an McpAuthError becomes null
 * so dispatch can answer with the unauthorized result shape.
 */
export async function resolveToolActor(ctx: McpToolExtra): Promise<McpActorLike | null> {
  const headers = new Headers(ctx.http?.req?.headers)
  const token = ctx.http?.authInfo?.token ?? tokenFromEnvironment()
  const metaToken = ctx.mcpReq?._meta?.['token'] ?? ctx.mcpReq?._meta?.['authorization']
  const bearer = token ?? (typeof metaToken === 'string' ? metaToken : undefined)
  if (bearer && !headers.has('authorization')) headers.set('authorization', 'Bearer ' + bearer)
  try {
    return await resolveMcpActor(headers)
  } catch (error) {
    if (error instanceof McpAuthError) return null
    throw error
  }
}

export const defaultContext: McpToolContext = { resolveMcpActor: resolveToolActor }

export function toTeamScope(actor: McpActorLike): TeamScope {
  const teamId = actor.teamId || actor.scope?.teamId
  const userId = actor.actorId || actor.userId || actor.scope?.userId
  if (!teamId || !userId) throw new Error('MCP token did not resolve a team and an actor')
  const teamRole = actor.scope?.role
  return {
    teamId,
    userId,
    role: teamRole === 'owner' || teamRole === 'admin' ? teamRole : 'member',
  }
}

// Strict objects are deliberate: teamId, ownerId and role are never tool inputs.
export const id = () => z.string().trim().min(1)
/**
 * Pagination for list/search tools. Declared on the tool schema so the SDK
 * validation admits it; tools/index.ts applies it centrally to array
 * results (default page 50, hard cap 200) and reports totalCount/hasMore.
 * Live-test finding (2026-12-12): list_consultants returned 120 rows/265 KB
 * unbounded; Zignal/MCP best practice is limit+offset with next cursor.
 */
export const pageLimit = () =>
  z.number().int().min(1).max(200).optional().describe('Max items to return (default 50, max 200)')
export const pageOffset = () =>
  z.number().int().min(0).optional().describe('Items to skip before returning the page (default 0)')
export const isoDate = () =>
  z.string().min(1).refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'Expected an ISO date string',
  })

export { availabilitySchema } from '@/contracts/availability'
export { consentScopeSchema } from '@/contracts/consent-scope'
export { submissionStatusSchema } from '@/contracts/submission-status'
export const channelSchema = z.enum(['email', 'whatsapp', 'telegram', 'group', 'manual'])
export const directionSchema = z.enum(['inbound', 'outbound'])

export type RunContext = { scope: TeamScope; actor: McpActorLike; tool: string }

export type ToolDefinition<S extends z.ZodType = z.ZodType> = {
  name: string
  description: string
  schema: S
  roles: readonly McpRole[]
  run: (context: RunContext, input: z.output<S>) => Promise<unknown> | unknown
}

export type AnyToolDefinition = {
  name: string
  description: string
  schema: z.ZodType
  roles: readonly McpRole[]
  run: (context: RunContext, input: never) => Promise<unknown> | unknown
}

export function defineTool<S extends z.ZodType>(definition: ToolDefinition<S>): AnyToolDefinition {
  return definition as unknown as AnyToolDefinition
}

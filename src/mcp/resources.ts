import type { McpServer, ReadResourceCallback } from "@modelcontextprotocol/server";
import { listAlertRecords, listNotificationRecords } from '@/features/alerts/server'
import { listBenchRecords } from '@/features/bench/server'
import { listCandidateRecords } from '@/features/candidates/server'
import { listRequirementRecords } from '@/features/requirements/server'
import { listSubmissionRecords } from '@/features/submissions/server'
import { getCompanyProfileForUser } from '@/features/tenancy/server'
import { resolveTeamScope } from '@/features/teams/server'
import {
  bearerHeaders,
  requireMcpRole,
  resolveMcpActor,
  tokenFromEnvironment,
  type McpTokenStore,
} from './auth'

export type ResourceKind = 'consultants' | 'requirements' | 'pending-approvals' | 'notifications' | 'benches' | 'alerts' | 'profile' | 'team'

const RESOURCE_DEFINITIONS: { kind: ResourceKind; uri: string; title: string; description: string }[] = [
  {
    kind: 'consultants',
    uri: 'projects://consultants',
    title: 'Team consultants',
    description: 'PII-safe consultant summaries from the token-resolved team.',
  },
  {
    kind: 'requirements',
    uri: 'projects://requirements',
    title: 'Open jobs',
    description: 'Open jobs from the token-resolved team.',
  },
  {
    kind: 'pending-approvals',
    uri: 'projects://pending-approvals',
    title: 'Pending approvals',
    description: 'Submissions awaiting a decision (submitted or reviewing) in this team.',
  },
  {
    kind: 'benches',
    uri: 'projects://benches',
    title: 'Bench tables',
    description: 'Bench tables of the token-resolved team (id, name and field schema), capped at 100.',
  },
  {
    kind: 'notifications',
    uri: 'projects://notifications',
    title: 'My notifications',
    description: 'The caller recent notifications (personal inbox, newest first) with a nextCursor for older pages via list_notifications.',
  },
  {
    kind: 'alerts',
    uri: 'projects://alerts',
    title: 'My alerts',
    description: 'The caller alerts (personal, with match stats), capped at 100.',
  },
  {
    kind: 'profile',
    uri: 'projects://profile',
    title: 'My profile',
    description: 'The caller profile (stable id plus display name, email and company when available), mirroring get_profile.',
  },
  {
    kind: 'team',
    uri: 'projects://team',
    title: 'My team',
    description: 'The caller team profile (name, domains, website/LinkedIn, completeness and caller membership role), mirroring get_team_profile.',
  },
]

/**
 * Read-only context. The token supplies the team and role; nothing from the URI
 * or the client can widen the scope. No resume text, contact details or notes.
 */
/** Resources have no paging params; cap payloads and say so when truncated. */
function capResource<T>(rows: T[]): T[] | { items: T[]; totalCount: number; truncated: true } {
  if (rows.length <= 100) return rows
  return { items: rows.slice(0, 100), totalCount: rows.length, truncated: true }
}

// Resources expose the same reads as the list tools, so they take the same
// role sets: bench and recruiter desks, plus the one-employer token which
// works both desks (company admins widen to both via requireMcpRole).
// Notifications and alerts are the exceptions: personal data (the caller
// inbox / the caller own alerts), so they take the personal tool set
// (consultant/operator included). Profile mirrors get_profile exactly:
// that tool takes MCP_ROLES (any connected credential labels its own
// account), so seeker/registry_peer are accepted here — the only kind.
// Every other kind refuses seeker and registry_peer tokens.
const RESOURCE_ROLES: Record<ResourceKind, readonly ('bsr' | 'tr' | 'employer' | 'consultant' | 'operator' | 'seeker' | 'registry_peer')[]> = {
  consultants: ['bsr', 'tr', 'employer'],
  requirements: ['bsr', 'tr', 'employer'],
  'pending-approvals': ['bsr', 'tr', 'employer'],
  notifications: ['bsr', 'tr', 'employer', 'consultant', 'operator'],
  benches: ['bsr', 'tr', 'employer'],
  alerts: ['bsr', 'tr', 'employer', 'consultant', 'operator'],
  // get_profile parity: MCP_ROLES verbatim (see comment above).
  profile: ['employer', 'bsr', 'tr', 'consultant', 'seeker', 'registry_peer', 'operator'],
  team: ['bsr', 'tr', 'employer', 'operator'],
}

export async function readTeamResource(
  kind: ResourceKind,
  headers: Headers,
  store?: McpTokenStore,
): Promise<unknown> {
  const actor = await resolveMcpActor(headers, store)
  requireMcpRole(actor, RESOURCE_ROLES[kind], { tool: 'projects://' + kind })

  switch (kind) {
    case 'consultants': {
      const rows = await listCandidateRecords(actor.scope, null, { q: '', availability: 'all' })
      return capResource(rows.map((row) => ({
        id: row.id,
        fullName: row.fullName,
        title: row.title,
        skills: row.skills,
        location: row.location,
        availability: row.availability,
        rateUsd: row.rateUsd,
        workMode: row.workMode,
        version: row.version,
      })))
    }
    case 'requirements': {
      const rows = await listRequirementRecords(actor.scope, { q: '', status: 'open' })
      return capResource(rows.map((row) => ({
        id: row.id,
        title: row.title,
        skills: row.skills,
        location: row.location,
        workMode: row.workMode,
        employmentType: row.employmentType,
        rateUsd: row.rateUsd,
        status: row.status,
        expiresAt: row.expiresAt?.toISOString() ?? null,
      })))
    }
    case 'pending-approvals': {
      const [submitted, reviewing] = await Promise.all([
        listSubmissionRecords(actor.scope, { q: '', status: 'submitted' }),
        listSubmissionRecords(actor.scope, { q: '', status: 'reviewing' }),
      ])
      return capResource([...submitted, ...reviewing].map((row) => ({
        id: row.id,
        candidateId: row.candidateId,
        requirementId: row.requirementId,
        recipient: row.recipient,
        rateUsd: row.rateUsd,
        status: row.status,
        submittedAt: row.submittedAt?.toISOString() ?? null,
      })))
    }
    case 'benches': {
      const rows = await listBenchRecords(actor.scope)
      const items = rows.slice(0, 100).map((row) => ({ id: row.id, name: row.name, fields: row.fields }))
      return rows.length > 100 ? { items, totalCount: rows.length, truncated: true } : { items }
    }
    case 'notifications': {
      const page = await listNotificationRecords(actor.scope, 25)
      return {
        items: page.items.map((row) => ({
          id: row.id,
          kind: row.kind,
          title: row.title,
          body: row.body,
          alertId: row.alertId,
          requirementId: row.requirementId,
          readAt: row.readAt?.toISOString() ?? null,
          createdAt: row.createdAt.toISOString(),
        })),
        nextCursor: page.nextCursor,
      }
    }
    case 'alerts': {
      const rows = await listAlertRecords(actor.scope)
      const items = rows.slice(0, 100).map((row) => ({
        id: row.id,
        name: row.name,
        query: row.query,
        filters: row.filters,
        active: row.active,
        matchCount: row.matchCount,
        lastNotifiedAt: row.lastNotifiedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }))
      return rows.length > 100 ? { items, totalCount: rows.length, truncated: true } : { items }
    }
    case 'profile': {
      // Same projection as the get_profile tool run() — do not add fields.
      const company = await getCompanyProfileForUser(actor.scope.userId)
      return {
        id: actor.scope.userId,
        ...(company?.name ? { name: company.name } : {}),
        ...(company?.email ? { email: company.email } : {}),
        ...(company?.companyName ? { nickname: company.companyName } : {}),
      }
    }
    case 'team': {
      // Same projection as the get_team_profile tool run() — no invented fields.
      const team = await resolveTeamScope(actor.scope.userId)
      return {
        teamId: team.teamId,
        userId: team.userId,
        role: team.role,
        teamName: team.teamName,
        domain: team.domain,
        ...(team.domains ? { domains: team.domains } : {}),
        websiteUrl: team.websiteUrl,
        linkedinUrl: team.linkedinUrl,
        profileComplete: team.profileComplete,
      }
    }
  }
}

function makeReadCallback(kind: ResourceKind, uri: string): ReadResourceCallback {
  return async (_uri, ctx) => {
    // An HTTP transport may supply authInfo; stdio supplies the token via env.
    const headers = bearerHeaders(ctx.http?.authInfo?.token ?? tokenFromEnvironment())
    const context = await readTeamResource(kind, headers)
    return {
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(context) }],
    }
  }
}

export function registerResources(server: McpServer): void {
  for (const definition of RESOURCE_DEFINITIONS) {
    server.registerResource(
      definition.kind,
      definition.uri,
      {
        title: definition.title,
        description: definition.description,
        mimeType: 'application/json',
      },
      makeReadCallback(definition.kind, definition.uri),
    )
  }
}

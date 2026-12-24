import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod'

import { appendActivity } from '@/features/activity/server'
import { assertTeamCanWrite } from '@/features/billing/server'
import { requireMcpRole } from '../auth'

import { activityTools } from './activity'
import { benchSalesTools } from './bench-sales'
import { alertTools } from './alerts'
import { bsrTools } from './bsr'
import { clientTools } from './clients'
import { companyTools } from './company'
import { consultantTools } from './consultant'
import { exportTools } from './exports'
import { importTools } from './imports'
import { interviewTools } from './interviews'
import { marketplaceTools } from './marketplace'
import { operatorTools } from './operator'
import { provenanceTools } from './provenance'
import { readTools } from './reads'
import { recruitingTools } from './recruiting'
import { registryTools } from './registry'
import { reportingTools } from './reporting'
import { seekerTools } from './seeker'
import {
  defaultContext,
  errorMessage,
  toTeamScope,
  type AnyToolDefinition,
  type McpToolContext,
} from './shared'
import { trTools } from './tr'

export type {
  McpActorLike,
  McpResolveActor,
  McpToolContext,
  McpToolExtra,
  RunContext,
} from './shared'

/**
 * The catalogue is composed per actor module. Wire-level concerns (titles,
 * annotations, structured results, role gates, activity logging) live here so
 * each module only declares what its tools do.
 */
export const TOOLS: readonly AnyToolDefinition[] = [
  ...benchSalesTools,
  ...recruitingTools,
  ...companyTools,
  ...clientTools,
  ...marketplaceTools,
  ...bsrTools,
  ...trTools,
  ...consultantTools,
  ...registryTools,
  ...interviewTools,
  ...alertTools,
  ...reportingTools,
  ...activityTools,
  ...operatorTools,
  ...provenanceTools,
  ...exportTools,
  ...importTools,
  ...readTools,
  ...seekerTools,
]

function humanTitle(name: string): string {
  const words = name.split('_')
  return words
    .map((word, index) =>
      index === 0 && word === 'mcp'
        ? 'MCP'
        : index === 0
          ? word.charAt(0).toUpperCase() + word.slice(1)
          : word,
    )
    .join(' ')
}

// Read-only = retrieval/computation/previews that cannot change state
// (OpenAI plugin guidelines §6.3). Prefixes list_/search_/get_/find_ are a
// safety net for future tools; every current read tool is listed explicitly.
// prepare_hotlist_email is deliberately NOT here: despite the name it
// inserts draft communicationMessage rows per contact (bench-sales
// prepareHotlistEmail), so it stays a billing-gated write.
const READ_ONLY_TOOLS = new Set([
  'get_profile',
  'check_submission_eligibility',
  'match_consultants_for_requirement',
  'match_consultants_for_job',
  'prepare_submission_package',
  'backup_manifest',
  'export_provenance',
  'request_resume',
  'find_requirements_for_consultant',
  'list_incoming_submissions',
  'get_submission_resume',
  'check_duplicate',
  'view_my_provenance',
  'query_conflicts',
  'health',
  'whoami',
  'list_access_tokens',
  'dashboard_summary',
  'submission_trend',
  'interview_funnel',
  'upcoming_interviews',
  'verify_chain_all',
  'verify_integrity',
  'retention_report',
  'export_team_bundle',
  'export_client_submissions',
  'preview_consultant_import',
  'preview_submissions_import',
  'preview_interviews_import',
  'suggest_rate',
  'calculate_c2c_rate',
  'calculate_w2_salary',
  'verify_provenance_bundle',
  'get_hotlist',
  'find_bench_opportunities',
  'list_vendor_contacts',
  'daily_bench_briefing',
])

// Destructive = deletion, overwriting, cancellation, revocation or
// irreversible sends/transactions (plugin guidelines §6.3). Read-only tools
// are never destructive; additive creates (create_*/record_*/post_*) stay
// false. update_requirement stays false: it writes a new immutable version
// and preserves history instead of overwriting. Undoability alone does not
// justify false for the overwrites listed here.
const DESTRUCTIVE_TOOLS = new Set([
  'withdraw_fingerprint',
  'revoke_authorization',
  'revoke_consent',
  'release_legal_hold',
  'delete_alert',
  'revoke_access_token',
  'revoke_invitation',
  'resend_invitation',
  'cancel_interview',
  'close_requirement',
  'close_job',
  'assign_consultant',
  'attach_resume',
  'update_consultant',
  'update_interview',
  'update_submission_status',
  'update_incoming_submission_status',
  'upsert_consultant',
  'upsert_vendor_contact',
  'update_alert',
  'set_alert_active',
  'set_client_export_template',
  'set_retention',
  'shortlist',
  'import_consultant_workbook',
  'import_submissions_workbook',
  'import_interviews_workbook',
  // Consequential writes: hosts such as Claude prompt for confirmation on
  // destructiveHint:true tools, which matches "ask before submitting".
  'create_submission',
  'submit_to_open_requirement',
  'submit_to_open_job',
])

/**
 * Every tool declares an output schema (OpenAI structured tools and the
 * FresherFlow/OpenSEO pattern). Adopted from OpenSEO output-schemas.ts:
 * paginated lists declare their shaped fields (items/totalCount/hasMore),
 * everything else passes through loose so service fields we do not model
 * are never rejected. Per-tool typed core fields remain a backlog item.
 */
const TOOL_OUTPUT_SCHEMA = z.looseObject({
  // Paginated list shape (paginateList): declared so hosts/scans see the
  // contract; looseObject passes through each tool's own fields.
  items: z.array(z.looseObject({})).optional(),
  totalCount: z.number().optional(),
  limit: z.number().optional(),
  offset: z.number().optional(),
  hasMore: z.boolean().optional(),
  nextOffset: z.number().optional(),
})

function toolAnnotations(name: string) {
  return {
    readOnlyHint:
      READ_ONLY_TOOLS.has(name) ||
      name.startsWith('list_') ||
      name.startsWith('search_') ||
      name.startsWith('get_') ||
      name.startsWith('find_'),
    destructiveHint: DESTRUCTIVE_TOOLS.has(name),
    openWorldHint: false,
  }
}

const DEFAULT_PAGE_LIMIT = 50

/**
 * Bounds array results from list/search tools (live-test finding: unbounded
 * lists returned 120 rows / 265 KB into model context). Tools declare
 * limit/offset via pageLimit()/pageOffset() in shared.ts; tools that page
 * inside their service already return objects and pass through untouched.
 * totalCount is the fetched length (services cap fetches at 200 rows).
 */
/**
 * Drops internal identifiers the model never needs (live-test finding:
 * consultant/requirement rows leaked teamId/createdById). Scope is already
 * guaranteed by the token; teamId is also forbidden as a tool argument.
 * Shallow-clones; service objects are never mutated.
 */
function trimInternalIds(data: unknown): unknown {
  const strip = (row: unknown): unknown => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return row
    const { teamId: _teamId, createdById: _createdById, ...rest } = row as Record<string, unknown>
    return rest
  }
  if (Array.isArray(data)) return data.map(strip)
  return strip(data)
}

function paginateList(data: unknown, input: unknown): unknown {
  data = trimInternalIds(data)
  if (!Array.isArray(data)) return data
  const args = (input ?? {}) as { limit?: unknown; offset?: unknown }
  const limit =
    typeof args.limit === 'number' && Number.isFinite(args.limit)
      ? Math.min(200, Math.max(1, Math.trunc(args.limit)))
      : DEFAULT_PAGE_LIMIT
  const offset =
    typeof args.offset === 'number' && Number.isFinite(args.offset)
      ? Math.max(0, Math.trunc(args.offset))
      : 0
  const items = data.slice(offset, offset + limit)
  const hasMore = offset + items.length < data.length
  return {
    items,
    totalCount: data.length,
    limit,
    offset,
    hasMore,
    ...(hasMore ? { nextOffset: offset + items.length } : {}),
  }
}

// v2 validates structuredContent against the declared outputSchema whenever
// one is present, so every successful result carries an object here.
function structuredContent(data: unknown): Record<string, unknown> {
  if (data === null || data === undefined) return { value: null }
  if (Array.isArray(data)) return { items: data }
  if (typeof data === 'object') return data as Record<string, unknown>
  return { value: data }
}

/**
 * Tools exempt from the billing write gate in dispatch below. create_team
 * bootstraps a brand-new team with a fresh trial, so gating on the caller's
 * current (possibly lapsed) team would block team creation over MCP. This
 * mirrors the web createTeam handler in teams/functions.ts, which is
 * deliberately ungated for the same reason.
 */
const BILLING_GATE_EXEMPT_TOOLS = new Set(['create_team'])

/** Register every MCP tool. server.ts supplies the token resolver via ctx. */
export function registerTools(server: McpServer, ctx: McpToolContext = defaultContext): void {
  const context = ctx ?? defaultContext

  for (const definition of TOOLS) {
    const annotations = toolAnnotations(definition.name)
    // definition.schema and TOOL_OUTPUT_SCHEMA are Zod object schemas (v2
    // Standard Schema input), verified by the codemod warning review.
    server.registerTool(
      definition.name,
      {
        title: humanTitle(definition.name),
        description: definition.description,
        inputSchema: definition.schema,
        outputSchema: TOOL_OUTPUT_SCHEMA,
        annotations,
        // Per-tool OAuth policy for OpenAI connectors: read tools ask for the
        // read scope, mutating tools for the write scope. Claude/Codex ignore
        // this metadata and still enforce the same token checks server-side.
        _meta: {
          securitySchemes: [
            {
              type: 'oauth2',
              scopes: annotations.readOnlyHint ? ['projects.read'] : ['projects.write'],
            },
          ],
          // Designates the multi-account profile tool for OpenAI runtimes.
          ...(definition.name === 'get_profile' ? { 'openai/profile': true } : {}),
        },
      },
      async (args, ctx) => {
        try {
          const actor = await context.resolveMcpActor(ctx)
          if (!actor) return errorResult('Missing or invalid MCP token', wwwAuthenticateMeta())
          requireMcpRole(actor, definition.roles, { tool: definition.name })
          // Enforce OAuth scopes on every call when the token carries the
          // Project S-managed scopes. Tokens with only provider scopes were
          // already checked against MCP_JWT_REQUIRED_SCOPE during JWT
          // verification; opaque Project S tokens carry no scopes and are
          // governed by role gates above.
          const requiredScope = annotations.readOnlyHint ? 'projects.read' : 'projects.write'
          const managedScopes = (actor.scopes ?? []).filter(
            (scope) => scope === 'projects.read' || scope === 'projects.write',
          )
          if (managedScopes.length > 0 && !(actor.scopes ?? []).includes(requiredScope)) {
            return errorResult(
              "OAuth scope '" + requiredScope + "' is required for tool " + definition.name,
              wwwAuthenticateMeta(),
            )
          }
          // Billing gate: a lapsed-trial team is read-only on the web and must
          // not bypass that over MCP. Writes only (readOnlyHint false), and
          // only when the actor carries an explicit team scope; scope-less
          // external actors (e.g. seeker) still rely on their service authz.
          // A rejection throws into the catch below, like McpAuthError does.
          // BILLING_GATE_EXEMPT_TOOLS (create_team bootstrap) skips the gate.
          if (
            !annotations.readOnlyHint &&
            !BILLING_GATE_EXEMPT_TOOLS.has(definition.name) &&
            actor.scope?.teamId &&
            actor.scope?.userId
          ) {
            await assertTeamCanWrite(toTeamScope(actor))
          }
          const input = definition.schema.parse(args)
          const scope = toTeamScope(actor)
          const rawData = await definition.run({ scope, actor, tool: definition.name }, input as never)
          const data = paginateList(rawData, input)
          const activity = await appendActivity(scope, {
            kind: 'mcp.tool',
            summary: 'MCP tool ' + definition.name + ' called by ' + actor.role,
            metadata: {
              actorType: 'agent',
              tool: definition.name,
              mcpRole: actor.role,
              actorId: scope.userId,
            },
          })
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(data ?? null) }],
            structuredContent: structuredContent(data),
            _meta: {
              tool: definition.name,
              ...(activity?.id ? { activityId: activity.id } : {}),
            },
          }
        } catch (error) {
          return errorResult(errorMessage(error))
        }
      },
    )
  }
}

/**
 * OpenAI linking UI trigger: auth errors carry the WWW-Authenticate value as
 * _meta so ChatGPT can start the OAuth flow for this tool. Only present when a
 * public base URL is configured (same condition as the HTTP 401 challenge).
 */
function wwwAuthenticateMeta(): Record<string, unknown> | undefined {
  const base = process.env.MCP_PUBLIC_BASE_URL?.replace(/\/+$/, '')
  if (!base) return undefined
  // RFC 6750 form as an array: hosts treat the value as an auth challenge only
  // when error/error_description are present (FresherFlow/OpenAI pattern).
  return {
    'mcp/www_authenticate': [
      'Bearer resource_metadata="' +
        base +
        '/.well-known/oauth-protected-resource", scope="projects.read projects.write", error="invalid_token", error_description="Missing or invalid MCP token"',
    ],
  }
}

function errorResult(text: string, meta?: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text }],
    isError: true as const,
    ...(meta ? { _meta: meta } : {}),
  }
}
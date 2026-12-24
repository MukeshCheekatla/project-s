/**
 * Inbound-email requirement intake (server-only).
 *
 * Each team owns a secret address, req-<token>@<inbound domain>: the raw token
 * is shown only to a team admin, and only its SHA-256 is stored on the team
 * row. Mail sent to that address (a client distribution list, a forward) is
 * POSTed here by the mail bridge and auto-creates a private requirement in
 * that team. The address is a capability: knowledge of it must never publish
 * anything publicly, so created requirements always start non-public.
 * Re-deliveries are idempotent on the dedup source keyed by message-id.
 */
import { timingSafeEqual } from 'node:crypto'

import { and, asc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../db'
import { client, requirement, team, teamMember } from '../../db/schema'
import { enforceRateLimitAsync, RATE_WINDOW } from '../../lib/rate-limit'
import { parseRequirementDraft } from '../ingest'
import { sha256Hex } from '../provenance'
import { dispatchAlertsForCreatedRequirement } from '../alerts/server'
import type { TeamScope } from '../teams/server'
import { createClientRecord, createRequirementRecord } from './service'

export type EmailIngestInput = {
  to: string
  from?: string
  subject?: string
  text: string
  html?: string
  messageId?: string
}

export type EmailIngestResult = {
  requirementId: string
  teamId: string
  duplicate: boolean
}

/** An intake failure carrying the HTTP status the webhook handler answers with. */
export class EmailIngestError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'EmailIngestError'
    this.status = status
  }
}

const FREE_MAIL_DOMAINS = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com'] as const

/** The bare address inside a "Name <addr>" header value, or the value itself. */
function addressOf(header: string): string {
  const match = /<([^>]+)>/.exec(header)
  return (match?.[1] ?? header).trim()
}

function extractInboundToken(to: string): string | null {
  const localpart = addressOf(to).split('@')[0] ?? ''
  const match = /^req-([A-Za-z0-9_-]{16,})$/i.exec(localpart.trim())
  // Tokens are issued lowercase-hex; normalize so routes that lowercase
  // the localpart still resolve to the same stored hash.
  return match?.[1]?.toLowerCase() ?? null
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 4 && current != null; depth += 1) {
    if ((current as { code?: unknown }).code === '23505') return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}

function senderDomain(from: string | undefined): string | null {
  if (!from) return null
  const address = addressOf(from)
  const at = address.lastIndexOf('@')
  if (at < 0) return null
  const domain = address.slice(at + 1).trim().toLowerCase().replace(/>.*$/, '').trim()
  return domain || null
}

function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL_DOMAINS.some((free) => domain === free || domain.endsWith('.' + free))
}

function domainClientName(domain: string): string {
  const host = domain.replace(/^(www|mail|email)\./, '')
  const label = (host.split('.')[0] ?? '').replace(/[^a-z0-9-]/gi, '')
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : 'Email intake'
}

function labelledClientName(text: string): string | null {
  const match = /^\s*client\s*[:=-]\s*(.+)$/im.exec(text)
  const name = match?.[1]?.trim().slice(0, 120)
  return name || null
}

/** A labelled client wins; then the sender's company domain; freemail has no useful domain. */
function resolveClientName(input: EmailIngestInput): string {
  const labelled = labelledClientName(input.text)
  if (labelled) return labelled
  const domain = senderDomain(input.from)
  if (domain && !isFreeMailDomain(domain)) return domainClientName(domain)
  return 'Email intake'
}

async function teamIdForTokenHash(tokenHash: string): Promise<string | null> {
  const [row] = await db
    .select({ id: team.id })
    .from(team)
    .where(eq(team.inboundEmailTokenHash, tokenHash))
    .limit(1)
  return row?.id ?? null
}

/** Inbound mail has no session: act as the owner, else the earliest admin, else the earliest member. */
async function resolveActingScope(teamId: string): Promise<TeamScope> {
  const members = await db
    .select({ userId: teamMember.userId, role: teamMember.role })
    .from(teamMember)
    .where(eq(teamMember.teamId, teamId))
    .orderBy(asc(teamMember.joinedAt))
  const actor =
    members.find((member) => member.role === 'owner') ??
    members.find((member) => member.role === 'admin') ??
    members[0]
  if (!actor) throw new EmailIngestError('unknown address', 404)
  return { teamId, userId: actor.userId, role: actor.role }
}

async function findClientId(scope: TeamScope, name: string): Promise<string> {
  const trimmed = name.trim().slice(0, 120)
  const byName = async () => {
    const [row] = await db
      .select({ id: client.id })
      .from(client)
      .where(
        and(
          eq(client.teamId, scope.teamId),
          sql`lower(trim(${client.name})) = ${trimmed.toLowerCase()}`,
        ),
      )
      .limit(1)
    return row?.id
  }

  const existing = await byName()
  if (existing) return existing

  const created = (await createClientRecord(scope, { name: trimmed, kind: 'client' })) as
    | { id: string }
    | undefined
  if (created?.id) return created.id

  // The insert lost the team+name unique race without returning a row.
  const raced = await byName()
  if (raced) return raced
  throw new Error('Could not resolve intake client')
}

/**
 * Turn one inbound email into a team requirement. The caller (mail bridge)
 * has already authenticated with the shared ingest secret; the per-team
 * token in "to" selects the tenant. Never creates a public requirement.
 */
export async function ingestRequirementFromEmail(input: EmailIngestInput): Promise<EmailIngestResult> {
  const token = extractInboundToken(input.to)
  if (!token) throw new EmailIngestError('invalid inbound address', 400)

  const teamId = await teamIdForTokenHash(await sha256Hex(token))
  if (!teamId) throw new EmailIngestError('unknown address', 404)

  try {
    await enforceRateLimitAsync(`email-ingest:team:${teamId}`, 60, RATE_WINDOW.hour)
  } catch (error) {
    throw new EmailIngestError(error instanceof Error ? error.message : 'Too many attempts', 429)
  }

  const scope = await resolveActingScope(teamId)

  // Idempotency key: the mail message-id when the bridge supplies one, else a
  // content fingerprint. Redelivery returns the original requirement.
  const normalizedMessageId = input.messageId?.trim().replace(/^<|>$/g, '')
  const dedupKey =
    normalizedMessageId ||
    `${(input.from ?? '').trim().toLowerCase()}|${(input.subject ?? '').trim()}|${input.text.trim().replace(/\s+/g, ' ')}`
  const source = 'email:' + (await sha256Hex(teamId + '|' + dedupKey))
  const [existing] = await db
    .select({ id: requirement.id })
    .from(requirement)
    .where(and(eq(requirement.teamId, teamId), eq(requirement.source, source)))
    .limit(1)
  if (existing) return { requirementId: existing.id, teamId, duplicate: true }

  const draft = parseRequirementDraft(input.text, input.subject)
  const clientId = await findClientId(scope, resolveClientName(input))

  const notes =
    `Auto-posted from email${input.from ? ` (${input.from})` : ''}${input.subject ? ` — ${input.subject}` : ''}`.slice(
      0,
      500,
    )
  let created: Awaited<ReturnType<typeof createRequirementRecord>>
  try {
    created = await createRequirementRecord(scope, {
      title: draft.title,
      clientId,
      source,
      skills: draft.skills,
      location: draft.location ?? undefined,
      workAuthorization: draft.workAuthorization ?? undefined,
      rateUsd: draft.rateUsd ?? undefined,
      workMode: draft.workMode ?? undefined,
      employmentType: draft.employmentType ?? undefined,
      description: draft.description,
      experienceMin: draft.experienceMin ?? undefined,
      experienceMax: draft.experienceMax ?? undefined,
      keyRequirements: draft.keyRequirements,
      notes,
      // Knowing the secret address must not publish anything: the team reviews
      // and publishes explicitly through the existing flow. recruiterEmail is
      // omitted, so it defaults to the acting owner's poster email.
      isPublic: false,
    })
  } catch (error) {
    // Concurrent redelivery raced the check above: the (teamId, source)
    // unique index rejected the second insert - answer as a duplicate.
    if (isUniqueViolation(error)) {
      const [raced] = await db
        .select({ id: requirement.id })
        .from(requirement)
        .where(and(eq(requirement.teamId, teamId), eq(requirement.source, source)))
        .limit(1)
      if (raced) return { requirementId: raced.id, teamId, duplicate: true }
    }
    throw error
  }

  // Fan out team alerts like the web/MCP create paths. A dispatch failure
  // must not fail the ingest: the requirement is already committed, and a
  // bridge retry dedupes instead of alerting twice.
  try {
    await dispatchAlertsForCreatedRequirement(scope, created.id)
  } catch (error) {
    console.warn(
      'email ingest alert dispatch failed',
      created.id,
      error instanceof Error ? error.name : 'unknown error',
    )
  }

  return { requirementId: created.id, teamId, duplicate: false }
}

const emailIngestBody = z.strictObject({
  to: z.string().trim().min(1).max(254),
  from: z.string().max(254).optional(),
  subject: z.string().max(500).optional(),
  text: z.string().max(200_000).optional(),
  html: z.string().max(200_000).optional(),
  messageId: z.string().max(500).optional(),
})

/** Minimal HTML-to-text derivation for HTML-only mail (no text part from the bridge). */
function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/** The bridge may present the shared secret as a Bearer token or a dedicated header. */
function secretAccepted(request: Request, expected: string): boolean {
  const candidates: string[] = []
  const authorization = request.headers.get('authorization')?.trim()
  const bearer = authorization ? /^Bearer\s+(.+)$/i.exec(authorization)?.[1]?.trim() : undefined
  if (bearer) candidates.push(bearer)
  const headerSecret = request.headers.get('x-email-ingest-secret')?.trim()
  if (headerSecret) candidates.push(headerSecret)
  return candidates.some((candidate) => secretMatches(candidate, expected))
}

/**
 * Mail-bridge webhook: POST {to, from?, subject?, text, messageId?} with the
 * shared secret (Authorization Bearer or x-email-ingest-secret header).
 * 201 on creation, 200 on a duplicate redelivery.
 */
export async function handleEmailIngestRequest(request: Request): Promise<Response> {
  const secret = process.env.EMAIL_INGEST_SECRET?.trim()
  if (!secret) return Response.json({ error: 'email ingest not configured' }, { status: 503 })
  if (!secretAccepted(request, secret)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 })
  }

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return Response.json({ error: 'invalid JSON body' }, { status: 400 })
  }
  const parsed = emailIngestBody.safeParse(raw)
  if (!parsed.success) {
    return Response.json({ error: 'invalid email payload' }, { status: 400 })
  }

  const text = parsed.data.text?.trim()
    ? parsed.data.text
    : parsed.data.html
      ? htmlToText(parsed.data.html)
      : ''
  try {
    const result = await ingestRequirementFromEmail({ ...parsed.data, text })
    return Response.json(
      { requirementId: result.requirementId, duplicate: result.duplicate },
      { status: result.duplicate ? 200 : 201 },
    )
  } catch (error) {
    if (error instanceof EmailIngestError) {
      return Response.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof Error && /raw JD text/.test(error.message)) {
      return Response.json({ error: error.message }, { status: 400 })
    }
    // Bodies/params can carry mail content; log the error class only.
    console.error('email ingest failed', error instanceof Error ? error.name : 'unknown error')
    return Response.json({ error: 'email ingest failed' }, { status: 500 })
  }
}
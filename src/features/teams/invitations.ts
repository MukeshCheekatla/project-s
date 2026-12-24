import { randomBytes } from 'node:crypto'

import { hashPassword } from 'better-auth/crypto'
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm'

import { db } from '../../db'
import { account, invitation, team, teamMember, user } from '../../db/schema'
import { appendActivity } from '../activity/server'
import { inviteAcceptUrl } from '../../lib/app-url'
import { sendEmail } from '../../lib/email'
import { getMailer, type MailDelivery, type Mailer } from '../../lib/mail'
import { enforceRateLimit, enforceRateLimitAsync, RATE_WINDOW } from '../../lib/rate-limit'
import { hashToken } from '../../lib/token-hash'
import { normalizeEmail } from '../tenancy'
import {
  INVITATION_MAX_RESENDS,
  INVITATION_TOKEN_PREFIX,
  INVITATION_TTL_HOURS,
  effectiveInvitationState,
  pendingInvitationState,
  type AcceptInvitationInput,
  type CreateInvitationInput,
  type InvitationPreviewState,
  type InvitationProductRole,
} from './invitation-contract'
import { renderInvitationEmail } from './invitation-email'
import { makeDefault, requireAdmin, type TeamRole, type TeamScope } from './service'

/**
 * Email-invitation lifecycle for a team. Every admin operation authorizes on
 * the session scope (`requireAdmin`) and filters by `scope.teamId`; accept and
 * join are public and copy teamId/persona/role from the invitation row, never
 * from the client. Only the SHA-256 of the token is stored.
 */

export type InvitationDeps = {
  /** Injected in tests; production uses the provider from MAIL_PROVIDER. */
  mailer?: Mailer
  /** Injected clock for lazy-expiry tests. */
  now?: () => Date
}

export type InvitationSummary = {
  id: string
  email: string
  productRole: InvitationProductRole
  role: TeamRole
  invitedByName: string
  lastSentAt: Date
  expiresAt: Date
  resendCount: number
  /** Effective state: a pending row past expiresAt is shown as expired. */
  state: 'pending' | 'expired'
}

export type InvitationPreview = {
  state: InvitationPreviewState
  email: string | null
  teamName: string | null
  productRole: InvitationProductRole | null
  expiresAt: Date | null
}

/**
 * One-time delivery result for the admin who just created/resent the invite.
 * `link` is the full accept URL (same construction the email uses), returned
 * once here so it can be shared directly. It is never persisted (only its
 * hash is) and must never be logged.
 */
export type InvitationDelivery = { id: string; email: string; delivery: MailDelivery; link: string }

const INVITATION_TTL_MS = INVITATION_TTL_HOURS * 60 * 60 * 1000

/** `projects_inv_` + 32 random bytes: 256 bits, unguessable. */
export function createInvitationToken(): string {
  return INVITATION_TOKEN_PREFIX + randomBytes(32).toString('base64url')
}

/** The stored lookup key; the raw token never reaches the database. */
export function invitationTokenHash(rawToken: string): string {
  return hashToken(rawToken.trim())
}

function nowOf(deps: InvitationDeps): Date {
  return deps.now ? deps.now() : new Date()
}

function expiryFrom(now: Date): Date {
  return new Date(now.getTime() + INVITATION_TTL_MS)
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505'
}

async function companyAndInviter(teamId: string, inviterId: string) {
  const [row] = await db
    .select({ teamName: team.name, inviterName: user.name })
    .from(team)
    .innerJoin(user, eq(user.id, inviterId))
    .where(eq(team.id, teamId))
    .limit(1)
  if (!row) throw new Error('Company not found')
  return row
}

/**
 * Default mailer: Resend via sendEmail when configured. When it is not, fall
 * back to the MAIL_PROVIDER adapter (console in dev) so a local invite still
 * logs its link; a provider rejection throws so the caller's existing
 * "saved, but the email could not be sent" handling applies.
 */
const defaultMailer: Mailer = {
  async send(message) {
    const result = await sendEmail(message)
    if (result.sent) return 'sent'
    if ('reason' in result) return getMailer().send(message)
    throw new Error('Mail provider rejected the message')
  },
}

async function sendInviteMail(
  input: {
    email: string
    teamName: string
    inviterName: string
    productRole: InvitationProductRole
    token: string
    expiresAt: Date
  },
  mailer: Mailer,
): Promise<MailDelivery> {
  const { subject, text, html } = renderInvitationEmail({
    teamName: input.teamName,
    inviterName: input.inviterName,
    productRole: input.productRole,
    acceptUrl: inviteAcceptUrl(input.token),
    expiresAt: input.expiresAt,
  })
  return mailer.send({ to: input.email, subject, text, html })
}

/** Classify why a token cannot be consumed; unknown tokens get one generic message. */
async function deadEndError(tokenHash: string, now: Date): Promise<Error> {
  const [row] = await db
    .select({ status: invitation.status, expiresAt: invitation.expiresAt })
    .from(invitation)
    .where(eq(invitation.tokenHash, tokenHash))
    .limit(1)
  if (!row) return new Error('This invite link is not valid.')
  const state = effectiveInvitationState(row, now)
  if (state === 'used') return new Error('This invite was already used.')
  if (state === 'revoked') return new Error('This invite was revoked. Ask your manager for a new one.')
  if (state === 'expired') return new Error('This invite expired. Ask your manager to resend it.')
  return new Error('This invite link is not valid.')
}

/**
 * Admin creates an invite. The row commits before the mail is attempted: if
 * sending fails the invite stays pending and can be resent, so no token is lost.
 */
export async function createInvitationRecord(
  scope: TeamScope,
  input: CreateInvitationInput,
  deps: InvitationDeps = {},
): Promise<InvitationDelivery> {
  requireAdmin(scope)
  enforceRateLimit(`invite:team:${scope.teamId}`, 20, RATE_WINDOW.hour)

  const email = normalizeEmail(input.email)

  const [existingMember] = await db
    .select({ userId: teamMember.userId })
    .from(teamMember)
    .innerJoin(user, eq(user.id, teamMember.userId))
    .where(and(eq(teamMember.teamId, scope.teamId), eq(user.email, email)))
    .limit(1)
  if (existingMember) throw new Error('That person is already a member of this company')

  const [pending] = await db
    .select({ id: invitation.id })
    .from(invitation)
    .where(
      and(
        eq(invitation.teamId, scope.teamId),
        eq(invitation.email, email),
        eq(invitation.status, 'pending'),
      ),
    )
    .limit(1)
  if (pending) throw new Error('An invite for this email is already pending. Resend it instead.')

  const { teamName, inviterName } = await companyAndInviter(scope.teamId, scope.userId)
  const token = createInvitationToken()
  const now = nowOf(deps)
  const expiresAt = expiryFrom(now)

  let id: string
  try {
    const [row] = await db
      .insert(invitation)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        email,
        productRole: input.productRole,
        role: 'member',
        tokenHash: invitationTokenHash(token),
        invitedById: scope.userId,
        expiresAt,
        lastSentAt: now,
      })
      .returning({ id: invitation.id })
    id = row.id
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new Error('An invite for this email is already pending. Resend it instead.')
    }
    throw error
  }

  let delivery: MailDelivery
  try {
    delivery = await sendInviteMail(
      { email, teamName, inviterName, productRole: input.productRole, token, expiresAt },
      deps.mailer ?? defaultMailer,
    )
  } catch {
    throw new Error('Invite saved, but the email could not be sent. Use Resend.')
  }
  return { id, email, delivery, link: inviteAcceptUrl(token) }
}

/** Pending and expired invites for the admin's team. Ordinary members see nothing. */
export async function listInvitationsRecord(
  scope: TeamScope,
  deps: InvitationDeps = {},
): Promise<InvitationSummary[]> {
  if (scope.role !== 'owner' && scope.role !== 'admin') return []

  const rows = await db
    .select({
      id: invitation.id,
      email: invitation.email,
      productRole: invitation.productRole,
      role: invitation.role,
      invitedByName: user.name,
      lastSentAt: invitation.lastSentAt,
      expiresAt: invitation.expiresAt,
      resendCount: invitation.resendCount,
    })
    .from(invitation)
    .innerJoin(user, eq(user.id, invitation.invitedById))
    .where(
      and(eq(invitation.teamId, scope.teamId), inArray(invitation.status, ['pending', 'expired'])),
    )
    .orderBy(asc(invitation.expiresAt))

  const now = nowOf(deps)
  return rows.map((row) => ({ ...row, state: pendingInvitationState(row, now) }))
}

/** Rotate the token (the old link dies), refresh expiry, and mail the new link. */
export async function resendInvitationRecord(
  scope: TeamScope,
  input: { id: string },
  deps: InvitationDeps = {},
): Promise<InvitationDelivery> {
  requireAdmin(scope)

  const [row] = await db
    .select({
      id: invitation.id,
      email: invitation.email,
      productRole: invitation.productRole,
      status: invitation.status,
      resendCount: invitation.resendCount,
      teamName: team.name,
    })
    .from(invitation)
    .innerJoin(team, eq(team.id, invitation.teamId))
    .where(and(eq(invitation.id, input.id), eq(invitation.teamId, scope.teamId)))
    .limit(1)
  if (!row) throw new Error('Invitation not found for this company')
  if (row.status === 'accepted' || row.status === 'revoked') {
    throw new Error('This invite can no longer be resent')
  }
  if (row.resendCount >= INVITATION_MAX_RESENDS) {
    throw new Error('This invite reached its resend limit. Revoke it and send a new one.')
  }

  const { inviterName } = await companyAndInviter(scope.teamId, scope.userId)
  const token = createInvitationToken()
  const now = nowOf(deps)
  const expiresAt = expiryFrom(now)

  const [updated] = await db
    .update(invitation)
    .set({
      tokenHash: invitationTokenHash(token),
      expiresAt,
      status: 'pending',
      resendCount: sql`${invitation.resendCount} + 1`,
      lastSentAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(invitation.id, row.id),
        eq(invitation.teamId, scope.teamId),
        eq(invitation.status, 'pending'),
        sql`${invitation.resendCount} < ${INVITATION_MAX_RESENDS}`,
      ),
    )
    .returning({ id: invitation.id })
  if (!updated) throw new Error('This invite can no longer be resent')

  let delivery: MailDelivery
  try {
    delivery = await sendInviteMail(
      {
        email: row.email,
        teamName: row.teamName,
        inviterName,
        productRole: row.productRole,
        token,
        expiresAt,
      },
      deps.mailer ?? defaultMailer,
    )
  } catch {
    throw new Error('The invite email could not be sent. Try Resend again.')
  }
  return { id: row.id, email: row.email, delivery, link: inviteAcceptUrl(token) }
}

/** Revoke a live invite. Scoped by teamId so a guessed id updates 0 rows. */
export async function revokeInvitationRecord(scope: TeamScope, input: { id: string }) {
  requireAdmin(scope)

  const [row] = await db
    .update(invitation)
    .set({ status: 'revoked', revokedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(invitation.id, input.id),
        eq(invitation.teamId, scope.teamId),
        inArray(invitation.status, ['pending', 'expired']),
      ),
    )
    .returning({ id: invitation.id })
  if (!row) throw new Error('Invitation not found for this company')
  return { id: row.id, revoked: true }
}

/** Public preview: what the accept page may show for a token. */
export async function getInvitationPreviewRecord(
  rawToken: string,
  deps: InvitationDeps = {},
): Promise<InvitationPreview> {
  const [row] = await db
    .select({
      email: invitation.email,
      productRole: invitation.productRole,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      teamName: team.name,
    })
    .from(invitation)
    .innerJoin(team, eq(team.id, invitation.teamId))
    .where(eq(invitation.tokenHash, invitationTokenHash(rawToken)))
    .limit(1)

  if (!row) {
    return { state: 'invalid', email: null, teamName: null, productRole: null, expiresAt: null }
  }
  const state = effectiveInvitationState(row, nowOf(deps))
  if (state === 'valid' || state === 'expired') {
    return {
      state,
      email: row.email,
      teamName: row.teamName,
      productRole: row.productRole,
      expiresAt: row.expiresAt,
    }
  }
  return { state, email: null, teamName: null, productRole: null, expiresAt: null }
}

export type AcceptedInvitation = {
  userId: string
  email: string
  name: string
  productRole: InvitationProductRole
  teamId: string
  teamName: string
}

/**
 * Consume an invite and create the invitee's account atomically. The
 * conditional UPDATE claims the row (single use under concurrency); user,
 * credential account and membership are inserted in the same transaction, so
 * a later failure rolls the claim back and the token is never burned.
 */
export async function acceptInvitationRecord(
  input: AcceptInvitationInput,
  deps: InvitationDeps = {},
): Promise<AcceptedInvitation> {
  const tokenHash = invitationTokenHash(input.token)
  await enforceRateLimitAsync(`accept:token:${tokenHash}`, 5, RATE_WINDOW.tenMinutes, 'token-accept:')
  const now = nowOf(deps)

  const [target] = await db
    .select({ email: invitation.email, teamName: team.name })
    .from(invitation)
    .innerJoin(team, eq(team.id, invitation.teamId))
    .where(eq(invitation.tokenHash, tokenHash))
    .limit(1)
  if (!target) throw new Error('This invite link is not valid.')

  const [existingAccount] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, target.email))
    .limit(1)
  if (existingAccount) {
    throw new Error(`You already have an account with this email. Log in to join ${target.teamName}.`)
  }

  const userId = crypto.randomUUID()
  const name = `${input.firstName} ${input.lastName}`.trim()
  const passwordHash = await hashPassword(input.password)

  let accepted: { teamId: string; email: string; productRole: InvitationProductRole } | null = null
  try {
    accepted = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(invitation)
        .set({ status: 'accepted', acceptedAt: now, updatedAt: now })
        .where(
          and(
            eq(invitation.tokenHash, tokenHash),
            eq(invitation.status, 'pending'),
            gt(invitation.expiresAt, now),
          ),
        )
        .returning({
          id: invitation.id,
          teamId: invitation.teamId,
          email: invitation.email,
          productRole: invitation.productRole,
          role: invitation.role,
        })
      if (!claimed) return null

      await tx.insert(user).values({
        id: userId,
        name,
        email: claimed.email,
        emailVerified: true,
        productRole: claimed.productRole,
        linkedin: input.linkedin,
      })
      await tx.insert(account).values({
        id: crypto.randomUUID(),
        accountId: userId,
        providerId: 'credential',
        userId,
        password: passwordHash,
      })
      await tx.insert(teamMember).values({
        teamId: claimed.teamId,
        userId,
        role: claimed.role,
        isDefault: true,
      })
      // Set after the user exists: the FK is checked immediately.
      await tx.update(invitation).set({ acceptedById: userId }).where(eq(invitation.id, claimed.id))
      await appendActivity(
        { teamId: claimed.teamId, userId },
        {
          kind: 'membership.joined',
          summary: 'Joined the company through an invitation',
          metadata: { invitationId: claimed.id, role: claimed.role },
        },
        tx,
      )

      return { teamId: claimed.teamId, email: claimed.email, productRole: claimed.productRole }
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new Error(`You already have an account with this email. Log in to join ${target.teamName}.`)
    }
    throw error
  }

  if (!accepted) throw await deadEndError(tokenHash, now)
  return { userId, name, teamName: target.teamName, ...accepted }
}

/**
 * Signed-in invitee with the invited email joins the inviter's team: the same
 * atomic claim, then a membership row and that team becomes active. No
 * second account is created.
 */
export async function joinInvitationRecord(
  viewer: { id: string; email: string },
  input: { token: string },
  deps: InvitationDeps = {},
): Promise<{ teamId: string; teamName: string }> {
  const tokenHash = invitationTokenHash(input.token)
  await enforceRateLimitAsync(`accept:token:${tokenHash}`, 5, RATE_WINDOW.tenMinutes, 'token-accept:')
  const now = nowOf(deps)

  const [target] = await db
    .select({ email: invitation.email, teamName: team.name })
    .from(invitation)
    .innerJoin(team, eq(team.id, invitation.teamId))
    .where(eq(invitation.tokenHash, tokenHash))
    .limit(1)
  if (!target) throw new Error('This invite link is not valid.')
  if (normalizeEmail(target.email) !== normalizeEmail(viewer.email)) {
    throw new Error(
      `This invite was sent to ${target.email}. Sign out and sign in with that email to join ${target.teamName}.`,
    )
  }

  const claimed = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(invitation)
      .set({ status: 'accepted', acceptedAt: now, acceptedById: viewer.id, updatedAt: now })
      .where(
        and(
          eq(invitation.tokenHash, tokenHash),
          eq(invitation.status, 'pending'),
          gt(invitation.expiresAt, now),
        ),
      )
      .returning({ id: invitation.id, teamId: invitation.teamId, role: invitation.role })
    if (!row) return null
    await tx
      .insert(teamMember)
      .values({ teamId: row.teamId, userId: viewer.id, role: row.role, isDefault: false })
      .onConflictDoNothing()
    await appendActivity(
      { teamId: row.teamId, userId: viewer.id },
      {
        kind: 'membership.joined',
        summary: 'Joined the company through an invitation',
        metadata: { invitationId: row.id, role: row.role },
      },
      tx,
    )
    return row
  })

  if (!claimed) throw await deadEndError(tokenHash, now)
  await makeDefault(viewer.id, claimed.teamId)
  return { teamId: claimed.teamId, teamName: target.teamName }
}

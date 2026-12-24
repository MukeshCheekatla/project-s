import { z } from 'zod'

import { passwordSchema } from '@/contracts/password'
import { normalizeEmail } from '../tenancy'

/**
 * Invitation constants and boundary schemas. Pure: no database, no session,
 * so routes can import the same password bounds the server enforces.
 */

/** Lifetime of an invite link. Expiry is lazy (checked on read), no cron. */
export const INVITATION_TTL_HOURS = 72
/** After this many resends the admin must revoke and invite again. */
export const INVITATION_MAX_RESENDS = 5
/** Raw tokens are `projects_inv_` + 32 random bytes (base64url). */
export const INVITATION_TOKEN_PREFIX = 'projects_inv_'

/** Must match Better Auth's configured emailAndPassword bounds in src/lib/auth.ts. */
export const INVITATION_PASSWORD_MIN_LENGTH = 8
export const INVITATION_PASSWORD_MAX_LENGTH = 128

export const INVITATION_PRODUCT_ROLES = ['bsr', 'tr'] as const
export type InvitationProductRole = (typeof INVITATION_PRODUCT_ROLES)[number]

/** Human labels for the DESK captured on an invitation (inside the one employer). */
export const PRODUCT_ROLE_LABELS: Record<InvitationProductRole, string> = {
  bsr: 'Bench Sales desk',
  tr: 'Technical Recruiting desk',
}

export const invitationTokenSchema = z.string().trim().min(1).max(200)

export const invitationIdSchema = z.string().trim().min(1).max(64)

export const invitationEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320, 'Email must be 320 characters or fewer')
  .email('Enter a valid email address')
  .transform(normalizeEmail)

/** Optional LinkedIn profile URL: blank means "not provided" and stores null. */
export const linkedinUrlSchema = z
  .preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .max(200, 'LinkedIn URL must be 200 characters or fewer')
      .url('Enter a full URL, like https://www.linkedin.com/in/you')
      .optional(),
  )
  .transform((value) => value ?? null)

export const createInvitationInputSchema = z.object({
  email: invitationEmailSchema,
  productRole: z.enum(INVITATION_PRODUCT_ROLES),
})
export type CreateInvitationInput = z.infer<typeof createInvitationInputSchema>

export const acceptInvitationInputSchema = z.object({
  token: invitationTokenSchema,
  firstName: z.string().trim().min(1, 'First name is required').max(80),
  lastName: z.string().trim().min(1, 'Last name is required').max(80),
  password: passwordSchema,
  linkedin: linkedinUrlSchema,
})
export type AcceptInvitationInput = z.infer<typeof acceptInvitationInputSchema>

export const INVITATION_STATUSES = ['pending', 'accepted', 'revoked', 'expired'] as const
export type InvitationStatus = (typeof INVITATION_STATUSES)[number]

export const INVITATION_PREVIEW_STATES = ['valid', 'expired', 'revoked', 'used', 'invalid'] as const
export type InvitationPreviewState = (typeof INVITATION_PREVIEW_STATES)[number]

/**
 * Expiry is lazy: a row may still say `pending` in the database while
 * `expiresAt` is in the past; every read treats it as expired.
 */
export function effectiveInvitationState(
  row: { status: InvitationStatus; expiresAt: Date },
  now: Date = new Date(),
): InvitationPreviewState {
  if (row.status === 'accepted') return 'used'
  if (row.status === 'revoked') return 'revoked'
  if (row.status === 'expired' || row.expiresAt.getTime() <= now.getTime()) return 'expired'
  return 'valid'
}

/** State shown in the admin pending list: only live-by-time rows are "pending". */
export function pendingInvitationState(
  row: { expiresAt: Date },
  now: Date = new Date(),
): 'pending' | 'expired' {
  return row.expiresAt.getTime() <= now.getTime() ? 'expired' : 'pending'
}

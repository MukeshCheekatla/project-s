import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { z } from 'zod'

import { assertTeamCanWrite } from '@/features/billing/server'
import { requireTeamContext } from '@/features/teams/context'
import { ensureSession } from '@/lib/auth.functions'
import { clientIpFromHeaders, enforceRateLimitAsync, RATE_WINDOW } from '@/lib/rate-limit'
import { companyProfileInputSchema } from './company-profile'
import {
  acceptInvitationInputSchema,
  createInvitationInputSchema,
  invitationIdSchema,
  invitationTokenSchema,
} from './invitation-contract'
import {
  acceptInvitationRecord,
  createInvitationRecord,
  getInvitationPreviewRecord,
  joinInvitationRecord,
  listInvitationsRecord,
  resendInvitationRecord,
  revokeInvitationRecord,
} from './invitations'
import {
  addCompanyDomainRecord,
  createTeamRecord,
  getInboundEmailRecord,
  leaveTeamRecord,
  listTeamMembers as listTeamMembersRecord,
  listTeamsForUser,
  removeCompanyDomainRecord,
  removeTeamMemberRecord,
  renameTeamRecord,
  rotateInboundEmailRecord,
  saveCompanyProfileRecord,
  switchTeamRecord,
  transferOwnershipRecord,
  updateMemberDeskRecord,
  updateMemberRoleRecord,
} from './service'

/**
 * Restored 2026-12-06 so the frozen web UI (web-ui/) can run again for review.
 * The MCP pivot deleted this file; the team operations live in ./service.
 */
const empty = z.object({}).default({})

/** Coarse per-client key for the public invite endpoints; per-token limits live in the service. */
function clientRateLimitKey(action: string): string {
  const ip = clientIpFromHeaders(getRequestHeaders())
  return `${action}:ip:${ip}`
}

export const getTeamContext = createServerFn({ method: 'GET' })
  .validator((input: unknown) => empty.parse(input ?? {}))
  .handler(async () => requireTeamContext())

export const listMyTeams = createServerFn({ method: 'GET' })
  .validator((input: unknown) => empty.parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    return listTeamsForUser(context.userId)
  })

export const listTeamMembers = createServerFn({ method: 'GET' })
  .validator((input: unknown) => empty.parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    return listTeamMembersRecord(context)
  })

export const createTeam = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ name: z.string().trim().min(1).max(80) }).parse(input))
  .handler(async ({ data }) => createTeamRecord((await requireTeamContext()).userId, data))

export const renameTeam = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ name: z.string().trim().min(1).max(80) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return renameTeamRecord(context, data)
  })

export const addCompanyDomain = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ domain: z.string().trim().min(1).max(255) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return addCompanyDomainRecord(context, data)
  })

export const removeCompanyDomain = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ domain: z.string().trim().min(1).max(255) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return removeCompanyDomainRecord(context, data)
  })

export const updateCompanyProfile = createServerFn({ method: 'POST' })
  .validator((input: unknown) => companyProfileInputSchema.parse(input))
  .handler(async ({ data }) => saveCompanyProfileRecord(await requireTeamContext(), data))

export const getInboundEmail = createServerFn({ method: 'GET' })
  .validator((input: unknown) => empty.parse(input ?? {}))
  .handler(async () => getInboundEmailRecord(await requireTeamContext()))

export const rotateInboundEmail = createServerFn({ method: 'POST' })
  .validator((input: unknown) => empty.parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return rotateInboundEmailRecord(context)
  })

export const switchTeam = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ teamId: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => switchTeamRecord((await requireTeamContext()).userId, data))

export const updateMemberRole = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ userId: z.string().min(1), role: z.enum(['admin', 'member']) }).parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return updateMemberRoleRecord(context, data)
  })

export const updateMemberDesk = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.strictObject({ userId: z.string().min(1), desk: z.enum(['bsr', 'tr', 'employer']) }).parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return updateMemberDeskRecord(context, {
      userId: data.userId,
      desk: data.desk === 'employer' ? null : data.desk,
    })
  })

export const removeTeamMember = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ userId: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return removeTeamMemberRecord(context, data)
  })

export const transferOwnership = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ userId: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return transferOwnershipRecord(context, data)
  })

/** Any member can leave; the last owner must transfer ownership first (enforced server-side). */
export const leaveTeam = createServerFn({ method: 'POST' })
  .validator((input: unknown) => empty.parse(input ?? {}))
  .handler(async () => leaveTeamRecord(await requireTeamContext()))

/* -------------------------------------------------------------------------- */
/* Email invitations                                                           */
/* -------------------------------------------------------------------------- */

export const createInvitation = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createInvitationInputSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return createInvitationRecord(context, data)
  })

export const listInvitations = createServerFn({ method: 'GET' })
  .validator((input: unknown) => empty.parse(input ?? {}))
  .handler(async () => listInvitationsRecord(await requireTeamContext()))

export const resendInvitation = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ id: invitationIdSchema }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return resendInvitationRecord(context, data)
  })

export const revokeInvitation = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ id: invitationIdSchema }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return revokeInvitationRecord(context, data)
  })

/** Public: the accept page reads this from its loader. */
export const getInvitationPreview = createServerFn({ method: 'GET' })
  .validator((input: unknown) => z.object({ token: invitationTokenSchema }).parse(input))
  .handler(async ({ data }) => {
    await enforceRateLimitAsync(clientRateLimitKey('preview'), 30, RATE_WINDOW.tenMinutes, 'invite-preview:')
    return getInvitationPreviewRecord(data.token)
  })

/** Public: create the account from an invitation. Team and email come from the token row. */
export const acceptInvitation = createServerFn({ method: 'POST' })
  .validator((input: unknown) => acceptInvitationInputSchema.parse(input))
  .handler(async ({ data }) => {
    await enforceRateLimitAsync(clientRateLimitKey('accept'), 10, RATE_WINDOW.tenMinutes, 'invite-accept:')
    return acceptInvitationRecord(data)
  })

/** Signed-in invitee joins with the invited email; no second account is created. */
export const joinInvitation = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ token: invitationTokenSchema }).parse(input))
  .handler(async ({ data }) => {
    await enforceRateLimitAsync(clientRateLimitKey('accept'), 10, RATE_WINDOW.tenMinutes, 'join-invite:')
    const session = await ensureSession()
    return joinInvitationRecord({ id: session.user.id, email: session.user.email }, data)
  })

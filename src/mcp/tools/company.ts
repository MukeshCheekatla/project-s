import { randomBytes } from 'node:crypto'

import { z } from 'zod'

import { invitationEmailSchema } from '@/features/teams'
import { getCompanyProfileForUser } from '@/features/tenancy/server'
import {
  createCompanyMemberRecord,
  createInvitationRecord,
  createTeamRecord,
  listInvitationsRecord,
  listTeamMembers,
  listTeamsForUser,
  resolveTeamScope,
  resendInvitationRecord,
  revokeInvitationRecord,
} from '@/features/teams/server'
import { MCP_ROLES } from '../roles'
import { issueMcpTokenRecord, listMcpTokenRecords, revokeMcpTokenRecord } from '../token-store'

import { defineTool, id } from './shared'

const emptySchema = z.strictObject({})
const issueTokenSchema = z.strictObject({
  role: z.enum(MCP_ROLES),
  label: z.string().trim().max(120).optional(),
  // Optional verified targets: another member of a company the caller admins.
  userId: id().optional(),
  teamId: id().optional(),
})
const createMemberSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().min(1).max(320),
  productRole: z.enum(['bsr', 'tr']).optional(),
  password: z.string().min(8).max(200).optional(),
})
const createTeamSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
})
const revokeTokenSchema = z.strictObject({ tokenId: id() })
const createInvitationSchema = z.strictObject({
  email: invitationEmailSchema,
  desk: z.enum(['bsr', 'tr']),
})
const revokeInvitationSchema = z.strictObject({ id: id() })

export const companyTools = [
  defineTool({
    name: 'whoami',
    description:
      'Identify the caller, their company, company membership role and MCP role. For opaque Project S tokens it also reports tokenExpiresAt and tokenLastUsedAt when known. Company membership comes only from company-email signup.',
    schema: emptySchema,
    roles: MCP_ROLES,
    run: async ({ scope, actor }) => {
      const company = await getCompanyProfileForUser(scope.userId)
      if (!company) throw new Error('No company membership found for this account')

      return {
        userId: scope.userId,
        actorId: actor.actorId ?? scope.userId,
        companyId: company.companyId,
        companyName: company.companyName,
        companyRole: company.role,
        productRole: company.productRole,
        mcpRole: actor.role,
        ...(actor.tokenExpiresAt !== undefined ? { tokenExpiresAt: actor.tokenExpiresAt } : {}),
        ...(actor.tokenLastUsedAt !== undefined ? { tokenLastUsedAt: actor.tokenLastUsedAt } : {}),
      }
    },
  }),
  // Designated profile tool (_meta["openai/profile"] in tools/index.ts): OpenAI
  // calls it with the connection's credentials to label connected accounts.
  // The id is the immutable user id — stable across token refresh/reconnect and
  // never reassigned. Name/email/company are display metadata only, and a
  // missing membership row (external-JWT-only actors) still returns a valid id.
  defineTool({
    name: 'get_profile',
    description:
      'Return the connected profile for the caller credentials: stable profile id plus display name, email and company when available. Use this to tell connected accounts apart; it changes nothing.',
    schema: emptySchema,
    roles: MCP_ROLES,
    run: async ({ scope }) => {
      const company = await getCompanyProfileForUser(scope.userId)
      return {
        id: scope.userId,
        ...(company?.name ? { name: company.name } : {}),
        ...(company?.email ? { email: company.email } : {}),
        ...(company?.companyName ? { nickname: company.companyName } : {}),
      }
    },
  }),
  defineTool({
    name: 'list_company_members',
    description:
      'List this company’s members with their role, assigned consultants and open submissions. The team-named twin is list_team_members (same roster service).',
    schema: emptySchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }) => listTeamMembers(scope),
  }),
  defineTool({
    name: 'list_team_members',
    description:
      'List the members of the caller team with role, joined date, assigned-consultant counts and open-submission counts. Same roster service as list_company_members — prefer that name for company rosters; use this when the user asks for the team roster by that name.',
    schema: emptySchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }) => listTeamMembers(scope),
  }),
  defineTool({
    name: 'get_team_profile',
    description:
      'Read the caller team/company profile: team name, domains, website/LinkedIn URLs, profile completeness and the caller membership role (same resolution as the web team context). Use this for team settings or domain questions; use whoami for caller identity plus MCP role, get_profile only to label connected accounts, and list_my_teams for every team the caller belongs to.',
    schema: emptySchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }) => resolveTeamScope(scope.userId),
  }),
  defineTool({
    name: 'issue_access_token',
    description:
      'Issue a new MCP token with a functional role. Company admin only (the web admin permission). Optionally target another member (userId) or another team you admin (teamId) — membership is verified server-side. The raw token is returned once.',
    schema: issueTokenSchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }, input) =>
      issueMcpTokenRecord(scope, {
        role: input.role,
        label: input.label,
        userId: input.userId,
        teamId: input.teamId,
      }),
  }),
  defineTool({
    name: 'list_access_tokens',
    description:
      'List this company’s MCP tokens with role, label and last use. Hashes are never returned.',
    schema: emptySchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }) => listMcpTokenRecords(scope),
  }),
  defineTool({
    name: 'revoke_access_token',
    description: 'Revoke one MCP token for this company. The audit row is kept. Company admin only.',
    schema: revokeTokenSchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }, input) => revokeMcpTokenRecord(scope, input.tokenId),
  }),
  defineTool({
    name: 'create_member',
    description:
      'Create a real login account for a person in the caller company. Company admin only (the web admin permission); the email must belong to the company domain. productRole labels the member desk (bsr = Bench Sales, tr = Technical Recruiting) only — omit it for a full-access employer member (stored null; their first MCP token is an employer token covering both desks). Returns a temporary password and the member first MCP token once — share both securely; the person signs in on the web with the password and can rotate it.',
    schema: createMemberSchema,
    roles: ['bsr', 'tr', 'operator'],
    run: async ({ scope }, input) => {
      const password = input.password ?? 'Tmp-' + randomBytes(12).toString('base64url')
      const member = await createCompanyMemberRecord(scope, {
        name: input.name,
        email: input.email,
        password,
        productRole: input.productRole,
      })
      // The caller's owner/admin scope authorizes the issue; the new member is the target.
      const issued = await issueMcpTokenRecord(scope, {
        role: input.productRole ?? 'employer',
        label: member.name + ' - first',
        userId: member.userId,
      })
      return { member, temporaryPassword: password, firstMcpToken: issued.token }
    },
  }),
  defineTool({
    name: 'create_team',
    description:
      'Create a new team/company with the caller as its owner. The new team becomes the caller default team on the web.',
    schema: createTeamSchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }, input) => createTeamRecord(scope.userId, { name: input.name }),
  }),
  defineTool({
    name: 'list_my_teams',
    description: 'List the teams/companies the caller belongs to, with their role in each.',
    schema: emptySchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }) => listTeamsForUser(scope.userId),
  }),
  defineTool({
    name: 'list_invitations',
    description:
      'List this company pending and expired email invitations (email, desk, expiry, resend count) so you can see who has not joined yet. Company admin only in the service: ordinary members get an empty list. For accepted teammates use list_company_members; for MCP credentials use list_access_tokens.',
    schema: emptySchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }) => listInvitationsRecord(scope),
  }),
  defineTool({
    name: 'create_invitation',
    description:
      'Invite a person to this company by email. Company admin only (enforced in the service); sends the same invitation email as the web UI, and if sending fails the invite stays pending for resend. desk is what this person works on inside the one employer (bsr = Bench Sales, tr = Technical Recruiting desk) — a desk, not an account type: every member gets full workspace access regardless of desk, and the membership role (owner/admin/member) still decides company powers. For creating an immediate login account instead use create_member.',
    schema: createInvitationSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) =>
      createInvitationRecord(scope, { email: input.email, productRole: input.desk }),
  }),
  defineTool({
    name: 'revoke_invitation',
    description:
      'Revoke one pending or expired email invitation by id (company admin only); the invite link dies immediately and accepted members are unaffected. List ids with list_invitations first. For MCP credentials use revoke_access_token instead.',
    schema: revokeInvitationSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => revokeInvitationRecord(scope, { id: input.id }),
  }),
  defineTool({
    name: 'resend_invitation',
    description:
      'Resend one pending or expired email invitation by id (company admin only): rotates the invite token and re-emails the new link, so the old link stops working. Use when the invitee lost the original email; list ids with list_invitations first. To kill an invite instead use revoke_invitation.',
    schema: revokeInvitationSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => resendInvitationRecord(scope, { id: input.id }),
  }),
]

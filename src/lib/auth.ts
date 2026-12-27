import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { tanstackStartCookies } from 'better-auth/tanstack-start'

import { db } from '@/db'
import * as schema from '@/db/schema'
import {
  assertCompanySignupAllowed,
  parseSignupProductRole,
  ensureFirstCompanyMembership,
  getCompanyProfileForUser,
  joinExistingCompanyOnEmailVerified,
  skipEmailVerification,
} from '@/features/tenancy/server'
import { sendEmail } from '@/lib/email'
import { passwordError } from '@/contracts/password'
import { issueFirstCompanyToken } from '@/mcp/signup-token'

type SignupResponse = {
  user?: { id?: string }
  [key: string]: unknown
}

const LOCALHOST_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000']

function isAbsoluteUrl(value: string): boolean {
  try {
    return new URL(value).host.length > 0
  } catch {
    return false
  }
}

/**
 * Trusted origins for Better Auth. Localhost entries only in local-shaped
 * envs (unset BETTER_AUTH_URL or a localhost host — Workers never sets
 * NODE_ENV, so the env URL is the reliable signal). Candidates that are
 * not parseable absolute URLs are dropped so a malformed BETTER_AUTH_URL
 * cannot poison Better Auth's origin validation; if that leaves the list
 * empty it is a config error Better Auth itself will surface — do not
 * crash at import time here.
 */
export function buildTrustedOrigins(envValue: string | undefined): string[] {
  const configured = envValue?.trim() || undefined
  let allowLocalhost = true
  if (configured) {
    try {
      const hostname = new URL(configured).hostname
      allowLocalhost = hostname === 'localhost' || hostname === '127.0.0.1'
    } catch {
      allowLocalhost = false
    }
  }
  return [...new Set([configured, ...(allowLocalhost ? LOCALHOST_ORIGINS : [])])]
    .filter((v): v is string => Boolean(v))
    .filter(isAbsoluteUrl)
}

/**
 * Session cookie attributes, kept explicit rather than relying on
 * Better Auth defaults (httpOnly/sameSite lax/path / today, but secure
 * is derived from baseURL https-ness or an isProduction fallback —
 * version- and env-dependent; production here is https-only Workers).
 * Explicit attributes are spread last by BA, so these win. Secure is
 * true except for an explicit localhost http origin (local login) and
 * except unset/blank env (local dev shape); malformed values fail safe
 * to secure and BA surfaces the config error itself.
 */
export function sessionCookieAttributes(envValue: string | undefined): {
  httpOnly: true
  sameSite: 'lax'
  secure: boolean
  path: '/'
} {
  const configured = envValue?.trim()
  let secure: boolean
  if (!configured) {
    secure = false
  } else {
    try {
      const url = new URL(configured)
      const isLocalhostHttp =
        url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
      secure = !isLocalhostHttp
    } catch {
      secure = true
    }
  }
  return { httpOnly: true, sameSite: 'lax', secure, path: '/' }
}

export const auth = betterAuth({
  advanced: {
    cookies: {
      session_token: {
        attributes: sessionCookieAttributes(process.env.BETTER_AUTH_URL),
      },
    },
  },
  trustedOrigins: buildTrustedOrigins(process.env.BETTER_AUTH_URL),
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema,
  }),
  emailAndPassword: {
    enabled: true,
    // sendEmail never throws (unconfigured/provider-down only logs), so a
    // mail outage cannot fail the reset request. The url already carries
    // the token and callback; use it verbatim and never log it here.
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: 'Reset your Project S password',
        text: [
          'Hi,',
          '',
          'Reset your Project S password:',
          url,
          '',
          'If you did not ask for this, you can ignore this email.',
        ].join('\n'),
      })
    },
    // The source of truth for the invite accept form and its Zod schema too.
    minPasswordLength: 8,
    maxPasswordLength: 128,
  },
  emailVerification: {
    // Sent on self-signup (sendOnSignUp) but NOT required to sign in:
    // requireEmailVerification stays off so first-signup owners keep the
    // existing bootstrap flow. The verification result instead gates
    // auto-join: afterEmailVerification inserts the member membership for a
    // pending signup at a completed-profile company (joinExisting... re-runs
    // every check). Invite-created accounts are inserted server-side with
    // emailVerified=true and never pass through this endpoint.
    // Testing mode: no verification mail/link at all — signup + login are
    // plain email+password (membership lands immediately, see the
    // user.create.after hook below). Company-email rule still applies.
    sendOnSignUp: !skipEmailVerification(),
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: 'Verify your Project S email',
        text: [
          'Hi,',
          '',
          'Confirm your email address for Project S:',
          url,
          '',
          'If you did not ask for this, you can ignore this email.',
        ].join('\n'),
      })
    },
    afterEmailVerification: async (verifiedUser) => {
      await joinExistingCompanyOnEmailVerified({
        id: verifiedUser.id,
        email: verifiedUser.email,
      })
    },
  },
  user: {
    additionalFields: {
      // Legacy desk label (bsr/tr) or null for a one-employer account.
      // Optional at signup: absence means every desk, not a product choice.
      productRole: { type: 'string', required: false, input: true },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // BSRs and TRs sign up only with a company mailbox. A new domain
        // bootstraps its workspace (owner); a domain whose workspace profile
        // is complete may sign up and joins as a member once the mailbox is
        // verified. A personal address never creates an account.
        before: async (user) => {
          const { email } = await assertCompanySignupAllowed(user.email)
          const productRole = parseSignupProductRole(user.productRole)
          return {
            data: { ...user, email, productRole },
          }
        },
        after: async (user) => {
          await ensureFirstCompanyMembership({
            id: user.id,
            email: user.email,
            // Testing mode: treat the mailbox as verified so the owner/member
            // membership is created now instead of after a verification click.
            emailVerified: skipEmailVerification() ? true : user.emailVerified,
          })
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Every endpoint that sets a password uses the same rule as the forms.
      const next =
        ctx.path === '/sign-up/email'
          ? (ctx.body as { password?: unknown } | undefined)?.password
          : ctx.path === '/reset-password'
            ? (ctx.body as { newPassword?: unknown } | undefined)?.newPassword
            : undefined
      if (typeof next !== 'string') return
      const problem = passwordError(next)
      if (problem) throw new APIError('BAD_REQUEST', { message: problem })
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-up/email') return

      const returned = ctx.context.returned
      if (!returned || typeof returned !== 'object' || returned instanceof Response) return

      const body = returned as SignupResponse
      const userId = body.user?.id ?? ctx.context.newSession?.user.id
      if (!userId) return

      // A pending auto-join signup has an account but no membership until
      // the verification click lands it in the existing company, so there
      // is no company to scope a first token to yet.
      const company = await getCompanyProfileForUser(userId)
      if (!company) return

      const token = await issueFirstCompanyToken(userId)

      // Returned once, in the same response as the account creation. Only the
      // token hash is persisted; later tokens come from issue_access_token.
      ctx.context.returned = { ...body, firstMcpToken: token }
    }),
  },
  plugins: [tanstackStartCookies()],
})

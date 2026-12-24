import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { getSession } from '@/lib/auth.functions'
import { getPendingCompanyForUser, type PendingCompanyJoin } from './server'

export type PendingJoinState = {
  pending: PendingCompanyJoin | null
}

const empty = z.object({}).default({})

/**
 * Pending auto-join state for the signed-in user, for the app-shell gate in
 * routes/_app.tsx. Team context cannot be used here (it throws without a
 * membership, which is exactly the pending state), so the session is read
 * directly the way teams/context.ts does via lib/auth.functions: an
 * unauthenticated request simply gets { pending: null }.
 */
export const getPendingJoinState = createServerFn({ method: 'GET' })
  .validator((input: unknown) => empty.parse(input ?? {}))
  .handler(async (): Promise<PendingJoinState> => {
    const session = await getSession().catch(() => null)
    if (!session?.user) return { pending: null }
    return { pending: await getPendingCompanyForUser(session.user.id) }
  })
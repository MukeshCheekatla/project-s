import { ensureSession } from '@/lib/auth.functions'
import { resolveTeamScope, type ResolvedTeamScope } from '@/features/teams/server'

export type TeamContext = ResolvedTeamScope & {
  user: { id: string; name: string; email: string }
}

/**
 * Server-side entry point for every company-scoped operation. The company id and
 * actor id come from the session and the company membership, never from the client.
 */
export async function requireTeamContext(): Promise<TeamContext> {
  const session = await ensureSession()
  const resolved = await resolveTeamScope(session.user.id)

  return {
    ...resolved,
    user: { id: session.user.id, name: session.user.name ?? '', email: session.user.email },
  }
}

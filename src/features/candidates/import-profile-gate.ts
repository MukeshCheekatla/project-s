import { assertTeamCanWrite } from '@/features/billing/server'
import { resolveTeamScope } from '@/features/teams/server'

/**
 * Server-only write gate for personal import profiles (see
 * saveImportProfile in ./functions). Lives outside ./functions because it
 * resolves team scope + billing writability directly: as plain non-serverfn
 * helpers inside ./functions they kept those server imports alive in the
 * client bundle (db/dotenv leak), so they belong in a server-only module.
 */
const NO_TEAM_MEMBERSHIP_MESSAGE = 'No company membership found. Sign up again with your company email.'

async function optionalTeamScope(userId: string) {
  try {
    return await resolveTeamScope(userId)
  } catch (error) {
    if (error instanceof Error && error.message === NO_TEAM_MEMBERSHIP_MESSAGE) return null
    throw error
  }
}

/**
 * The import profile is personal (per-user column mappings), not team data,
 * so it normally needs only a session. But when the user does belong to a
 * team, a lapsed/read-only workspace must not write through other writes'
 * gate either: resolve the team if there is one and hold it to
 * assertTeamCanWrite. Only the resolver's exact no-membership error means
 * "no team" (pending signup keeps working); every other failure propagates.
 * Exported for tests — server fns cannot be invoked outside the Start runtime.
 */
export async function assertImportProfileWritable(userId: string): Promise<void> {
  const scope = await optionalTeamScope(userId)
  if (scope) await assertTeamCanWrite(scope)
}

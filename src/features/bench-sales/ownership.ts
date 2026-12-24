import { and, eq, inArray } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, company, companyContact, requirement } from '../../db/schema'
import type { TeamScope } from '../teams/server'

/** Shared ownership helpers for bench-sales services (active + deferred). */
export async function ownIds(scope: TeamScope, table: 'contact' | 'consultant' | 'requirement' | 'company', ids: string[]) {
  if (ids.length === 0) return new Set<string>()
  const source =
    table === 'contact' ? companyContact :
    table === 'consultant' ? candidate :
    table === 'requirement' ? requirement : company
  const rows = await db
    .select({ id: source.id })
    .from(source)
    .where(and(eq(source.teamId, scope.teamId), inArray(source.id, ids)))
  return new Set(rows.map((row) => row.id))
}

export function requireOwn(ids: string[], own: Set<string>, label: string) {
  const missing = ids.filter((value) => !own.has(value))
  if (missing.length) throw new Error(`Unknown or foreign ${label}: ${missing.join(', ')}`)
}

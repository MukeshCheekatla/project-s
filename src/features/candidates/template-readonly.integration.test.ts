import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, team, teamMember, user } from '../../db/schema'
import { assertTeamCanWrite } from '../billing/server'
import type { TeamScope } from '../teams/server'
import { getBenchFields } from '../bench/server'
import { templateWorkbook } from './import'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
// A lapsed team is only read-only once it outgrows the free tier: billing's
// own suite pins "writable up to 5 members, locks at 6". Six members total.
const extraMemberIds = Array.from({ length: 5 }, () => crypto.randomUUID())

// Why records, not the server fn: TanStack server functions cannot execute
// under vitest (no Start AsyncLocalStorage context), which is why every
// suite in this repo tests service records with a fabricated scope. This
// covers the two halves of the getTemplate handler for a trial-expired team:
// the read path (getBenchFields -> templateWorkbook) succeeds, and the
// billing gate that used to (wrongly) wrap it in the handler rejects writes.
beforeAll(async () => {
  await db.insert(user).values({ id: ownerId, name: 'Template Owner', email: 'template-' + ownerId + '@example.test' })
  await db.insert(team).values({
    id: teamId,
    name: 'Aged template team',
    createdById: ownerId,
    createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
  })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'admin', isDefault: true })
  for (const [index, memberId] of extraMemberIds.entries()) {
    await db.insert(user).values({ id: memberId, name: 'Template Member ' + index, email: 'template-' + memberId + '@example.test' })
    await db.insert(teamMember).values({ teamId, userId: memberId, role: 'member', isDefault: false })
  }
  await db.insert(bench).values({ id: benchId, teamId, createdById: ownerId, name: 'Template bench' })
})

afterAll(async () => {
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(inArray(user.id, [ownerId, ...extraMemberIds]))
})

describe('import template for a trial-expired (read-only) team', () => {
  it('still builds the template workbook from the bench fields', async () => {
    const fields = await getBenchFields(scope, benchId)
    const workbook = templateWorkbook(fields)
    expect(workbook.filename).toBe('consultant-import-template.xlsx')
    expect(workbook.base64.length).toBeGreaterThan(0)
  })

  it('rejects writes for the same scope via the billing gate', async () => {
    await expect(assertTeamCanWrite(scope)).rejects.toThrow(/read-only/)
  })
})

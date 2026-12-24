import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { client, team, teamMember, user } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import {
  createRequirementRecord,
  slugifyJobTitle,
  updateRequirementRecord,
  type RequirementInput,
} from './service'

const ownerId = crypto.randomUUID()
const outsiderId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const clientAId = crypto.randomUUID()
const clientBId = crypto.randomUUID()
const scopeA: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const scopeB: TeamScope = { teamId: otherTeamId, userId: outsiderId, role: 'admin' }
const token = crypto.randomUUID().slice(0, 8)

const inputFor = (title: string, clientId: string): RequirementInput => ({
  title,
  clientId,
  source: 'https://example.test/jds/slug-' + token,
})

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Slug Owner', email: 'slug-owner-' + ownerId + '@example.test' },
    { id: outsiderId, name: 'Slug Outsider', email: 'slug-out-' + outsiderId + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Slug team', createdById: ownerId },
    { id: otherTeamId, name: 'Other slug team', createdById: outsiderId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId: otherTeamId, userId: outsiderId, role: 'admin', isDefault: true },
  ])
  await db.insert(client).values([
    { id: clientAId, teamId, createdById: ownerId, name: 'Slug Client A', kind: 'client' },
    { id: clientBId, teamId: otherTeamId, createdById: outsiderId, name: 'Slug Client B', kind: 'client' },
  ])
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, outsiderId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(team).where(eq(team.id, otherTeamId))
})

describe('requirement job slugs against PostgreSQL', () => {
  it('assigns a slug from the title on create', async () => {
    const title = 'Slug Alpha Role ' + token
    const created = await createRequirementRecord(scopeA, inputFor(title, clientAId))
    expect(created.slug).toBe(slugifyJobTitle(title))
    expect(created.slug).toMatch(/^[a-z0-9][a-z0-9-]*$/)
  })

  it('suffixes -2 for the same title created by another team', async () => {
    const title = 'Slug Dup Role ' + token
    const first = await createRequirementRecord(scopeA, inputFor(title, clientAId))
    const second = await createRequirementRecord(scopeB, inputFor(title, clientBId))
    expect(first.slug).toBe('slug-dup-role-' + token)
    expect(second.slug).toBe('slug-dup-role-' + token + '-2')
  })

  it('normalizes an explicit input slug', async () => {
    const created = await createRequirementRecord(scopeA, {
      ...inputFor('Slug Explicit Role ' + token, clientAId),
      slug: 'Custom Slug ' + token + '!!',
    })
    expect(created.slug).toBe('custom-slug-' + token)
  })

  it('regenerates the slug when a private requirement title changes', async () => {
    const created = await createRequirementRecord(
      scopeA,
      inputFor('Slug Private Role ' + token, clientAId),
    )
    const updated = await updateRequirementRecord(scopeA, created.id, {
      title: 'Slug Private Renamed ' + token,
    })
    expect(updated.requirement.slug).toBe('slug-private-renamed-' + token)
    expect(updated.requirement.slug).not.toBe(created.slug)
  })

  it('keeps the slug when a public requirement title changes', async () => {
    const created = await createRequirementRecord(scopeA, {
      ...inputFor('Slug Public Role ' + token, clientAId),
      isPublic: true,
    })
    const updated = await updateRequirementRecord(scopeA, created.id, {
      title: 'Slug Public Renamed ' + token,
    })
    expect(updated.requirement.slug).toBe(created.slug)
  })

  it('honours an explicit slug patch even on a public requirement', async () => {
    const created = await createRequirementRecord(scopeA, {
      ...inputFor('Slug Patch Role ' + token, clientAId),
      isPublic: true,
    })
    const updated = await updateRequirementRecord(scopeA, created.id, {
      slug: 'Explicit New ' + token,
    })
    expect(updated.requirement.slug).toBe('explicit-new-' + token)
  })
})

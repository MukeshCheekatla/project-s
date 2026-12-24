import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, client, requirement, team, teamMember, user } from '../../db/schema'
import { recordAuthorizationRecord } from '../authorization/server'
import { createConsentProofRecord } from '../provenance/server'
import type { TeamScope } from '../teams/server'
import { findRequirementsForConsultant, submitToOpenRequirement } from './service'

const tag = crypto.randomUUID().slice(0, 8)
const userA = crypto.randomUUID()
const userB = crypto.randomUUID()
const teamA = crypto.randomUUID()
const teamB = crypto.randomUUID()
const benchA = crypto.randomUUID()
const benchB = crypto.randomUUID()
const clientA = crypto.randomUUID()
const clientB = crypto.randomUUID()
const clientAName = 'Acme Client ' + tag

const scopeB: TeamScope = { teamId: teamB, userId: userB, role: 'admin' }

const ids = {
  reqOpen: crypto.randomUUID(),
  reqOwn: crypto.randomUUID(),
  reqPrivate: crypto.randomUUID(),
  reqClosed: crypto.randomUUID(),
  reqExpired: crypto.randomUUID(),
  reqNoRate: crypto.randomUUID(),
  consultantSubmit: crypto.randomUUID(),
  consultantNoConsent: crypto.randomUUID(),
  consultantFromA: crypto.randomUUID(),
  consultantOwn: crypto.randomUUID(),
  consultantUnavailable: crypto.randomUUID(),
  consultantNoRate: crypto.randomUUID(),
}

const day = 86_400_000

beforeAll(async () => {
  await db.insert(user).values([
    { id: userA, name: 'Market A', email: 'market-a-' + userA + '@example.test' },
    { id: userB, name: 'Market B', email: 'market-b-' + userB + '@example.test' },
  ])
  await db.insert(team).values([
    { id: teamA, name: 'Market team A', createdById: userA },
    { id: teamB, name: 'Market team B', createdById: userB },
  ])
  await db.insert(teamMember).values([
    { teamId: teamA, userId: userA, role: 'admin', isDefault: true },
    { teamId: teamB, userId: userB, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values([
    { id: benchA, teamId: teamA, createdById: userA, name: 'Bench A', fields: [] },
    { id: benchB, teamId: teamB, createdById: userB, name: 'Bench B', fields: [] },
  ])
  await db.insert(client).values([
    { id: clientA, teamId: teamA, createdById: userA, name: clientAName, kind: 'client' },
    { id: clientB, teamId: teamB, createdById: userB, name: 'Own Client ' + tag, kind: 'client' },
  ])

  const job = (id: string, overrides: Record<string, unknown>) => ({
    id,
    teamId: teamA,
    createdById: userA,
    clientId: clientA,
    title: 'Market Role ' + id.slice(0, 6),
    source: 'integration',
    skills: ['Java'],
    ...overrides,
  })
  await db.insert(requirement).values([
    job(ids.reqOpen, {
      isPublic: true,
      status: 'open',
      rateUsd: 95,
      expiresAt: new Date(Date.now() + day),
      publishedAt: new Date(),
    }),
    job(ids.reqOwn, {
      teamId: teamB,
      createdById: userB,
      clientId: clientB,
      isPublic: true,
      status: 'open',
      rateUsd: 90,
    }),
    job(ids.reqPrivate, { isPublic: false, status: 'open', rateUsd: 95 }),
    job(ids.reqClosed, { isPublic: true, status: 'closed', rateUsd: 95 }),
    job(ids.reqExpired, {
      isPublic: true,
      status: 'open',
      rateUsd: 95,
      expiresAt: new Date(Date.now() - day),
    }),
    job(ids.reqNoRate, { isPublic: true, status: 'open', rateUsd: null, expiresAt: null }),
  ])

  await db.insert(candidate).values([
    {
      id: ids.consultantSubmit,
      teamId: teamB,
      benchId: benchB,
      createdById: userB,
      fullName: 'Submit Consultant',
      title: 'Java Developer',
      skills: ['Java'],
      identityKey: 'identity-' + tag,
    },
    {
      id: ids.consultantNoConsent,
      teamId: teamB,
      benchId: benchB,
      createdById: userB,
      fullName: 'No Consent Consultant',
      title: 'Java Developer',
      skills: ['Java'],
    },
    {
      id: ids.consultantFromA,
      teamId: teamA,
      benchId: benchA,
      createdById: userA,
      fullName: 'Team A Consultant',
      title: 'Java Developer',
      skills: ['Java'],
    },
    {
      id: ids.consultantOwn,
      teamId: teamB,
      benchId: benchB,
      createdById: userB,
      fullName: 'Own Team Consultant',
      title: 'Java Developer',
      skills: ['Java'],
    },
    {
      id: ids.consultantUnavailable,
      teamId: teamB,
      benchId: benchB,
      createdById: userB,
      fullName: 'Unavailable Consultant',
      title: 'Java Developer',
      skills: ['Java'],
    },
    {
      id: ids.consultantNoRate,
      teamId: teamB,
      benchId: benchB,
      createdById: userB,
      fullName: 'No Rate Consultant',
      title: 'Java Developer',
      skills: ['Java'],
    },
  ])

  await recordAuthorizationRecord(scopeB, {
    candidateId: ids.consultantSubmit,
    clientName: clientAName,
    rateUsd: 95,
    scope: 'submission',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, userA))
  await db.delete(user).where(eq(user.id, userB))
  await db.delete(team).where(eq(team.id, teamA))
  await db.delete(team).where(eq(team.id, teamB))
})

describe('cross-company marketplace against PostgreSQL', () => {
  it('ranks only open, public, non-expired requirements from other teams', async () => {
    const rows = await findRequirementsForConsultant(scopeB, {
      candidateId: ids.consultantSubmit,
      limit: 50,
    })
    const found = rows.map((row) => row.id)
    expect(found).toContain(ids.reqOpen)
    expect(found).not.toContain(ids.reqOwn)
    expect(found).not.toContain(ids.reqPrivate)
    expect(found).not.toContain(ids.reqClosed)
    expect(found).not.toContain(ids.reqExpired)
  })

  it('submits a consultant to another team\'s open requirement', async () => {
    const created = await submitToOpenRequirement(scopeB, {
      candidateId: ids.consultantSubmit,
      requirementId: ids.reqOpen,
    })
    expect(created.recipient).toBe(clientAName)
    expect(created.candidateId).toBe(ids.consultantSubmit)
  })

  it('refuses a consultant with no recorded consent', async () => {
    await expect(
      submitToOpenRequirement(scopeB, {
        candidateId: ids.consultantNoConsent,
        requirementId: ids.reqOpen,
        rateUsd: 95,
      }),
    ).rejects.toMatchObject({ code: 'authorization_missing' })
  })

  it('refuses a consultant from another team', async () => {
    await expect(
      submitToOpenRequirement(scopeB, {
        candidateId: ids.consultantFromA,
        requirementId: ids.reqOpen,
      }),
    ).rejects.toMatchObject({ code: 'consultant_not_found' })
  })

  it('refuses the caller\'s own requirement', async () => {
    await expect(
      submitToOpenRequirement(scopeB, {
        candidateId: ids.consultantOwn,
        requirementId: ids.reqOwn,
      }),
    ).rejects.toMatchObject({ code: 'own_requirement' })
  })

  it('hides private, closed and expired requirements', async () => {
    for (const requirementId of [ids.reqPrivate, ids.reqClosed, ids.reqExpired]) {
      await expect(
        submitToOpenRequirement(scopeB, {
          candidateId: ids.consultantUnavailable,
          requirementId,
        }),
        requirementId,
      ).rejects.toMatchObject({ code: 'requirement_unavailable' })
    }
  })

  it('requires a positive rate when neither the request nor the job has one', async () => {
    await expect(
      submitToOpenRequirement(scopeB, {
        candidateId: ids.consultantNoRate,
        requirementId: ids.reqNoRate,
      }),
    ).rejects.toMatchObject({ code: 'rate_required' })
  })

  it('enforces the 90-day hold and accepts an explicit override', async () => {
    await createConsentProofRecord(scopeB, {
      candidateId: ids.consultantSubmit,
      clientName: clientAName,
      rateUsd: 95,
      scope: 'submission',
      validFrom: new Date(),
      sourceLabel: 'integration test',
    })

    await expect(
      submitToOpenRequirement(scopeB, {
        candidateId: ids.consultantSubmit,
        requirementId: ids.reqOpen,
      }),
    ).rejects.toMatchObject({ code: 'hold' })

    const overridden = await submitToOpenRequirement(scopeB, {
      candidateId: ids.consultantSubmit,
      requirementId: ids.reqOpen,
      holdOverrideReason: 'Client asked for a fresh submission',
    })
    expect(overridden.note).toContain('Hold override')
  })
})

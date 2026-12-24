import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { bench, candidate, team, teamMember, user } from '../../db/schema'
import { setCandidateIdentityRecord } from '../provenance/server'
import type { TeamScope } from '../teams/server'
import {
  createCandidateRecord,
  listConsultantVersionRecords,
  resolveConsultantIdentityRecord,
  updateCandidateRecord,
  upsertVersionedConsultantRecord,
} from './service'

const ownerId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()
const scope: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const otherScope: TeamScope = { teamId: otherTeamId, userId: ownerId, role: 'admin' }

const baseInput = {
  benchId,
  fullName: 'Ada Lovelace',
  title: 'Java Developer',
  source: 'resume-v1.txt',
  skills: ['Java', 'Spring'],
  location: 'Dallas, TX',
  workAuthorization: 'H1B',
  experience: 8,
  rate: 90,
  resumeText: 'Ada Lovelace - Java - Spring - v1',
}

beforeAll(async () => {
  await db.insert(user).values({ id: ownerId, name: 'Identity Owner', email: 'identity-' + ownerId + '@example.test' })
  await db.insert(team).values({ id: teamId, name: 'Identity team', createdById: ownerId })
  await db.insert(teamMember).values({ teamId, userId: ownerId, role: 'admin', isDefault: true })
  await db.insert(bench).values({ id: benchId, teamId, createdById: ownerId, name: 'Bench', fields: [] })
})

afterAll(async () => {
  await db.delete(candidate).where(eq(candidate.teamId, teamId))
  await db.delete(bench).where(eq(bench.id, benchId))
  await db.delete(teamMember).where(eq(teamMember.teamId, teamId))
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, ownerId))
})

describe('consultant identity resolution against PostgreSQL', () => {
  let candidateId = ''

  it('creates once, then recognizes the same resume as already current', async () => {
    const first = await upsertVersionedConsultantRecord(scope, baseInput)
    expect(first.created).toBe(true)
    expect(first.version).toBe(1)
    candidateId = first.candidate.id

    const again = await upsertVersionedConsultantRecord(scope, baseInput)
    expect(again.created).toBe(false)
    expect(again.alreadyCurrent).toBe(true)
    expect(again.candidate.id).toBe(candidateId)
    expect(again.matchedBy).toContain('resume')

    const versions = await listConsultantVersionRecords(scope, candidateId)
    expect(versions).toHaveLength(1)
  })

  it('appends a new version when the email identity matches a changed resume', async () => {
    await setCandidateIdentityRecord(scope, candidateId, { email: 'Ada@Example.com' })
    const updated = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      email: 'ada@example.com',
      source: 'resume-v2.txt',
      rate: 95,
      resumeText: 'Ada Lovelace - Java - Spring - v2',
    })
    expect(updated.created).toBe(false)
    expect(updated.candidate.id).toBe(candidateId)
    expect(updated.version).toBe(2)
    expect(updated.matchedBy).toContain('email')
    expect(updated.candidate.rateUsd).toBe(95)

    const versions = await listConsultantVersionRecords(scope, candidateId)
    expect(versions.map((row) => row.version)).toEqual([2, 1])
  })

  it('refuses ambiguous identity keys instead of guessing', async () => {
    const other = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Grace Hopper',
      source: 'resume-grace.txt',
      resumeText: 'Grace Hopper - Java - v1',
    })
    await setCandidateIdentityRecord(scope, other.candidate.id, { email: 'grace@example.com' })

    await expect(
      upsertVersionedConsultantRecord(scope, {
        ...baseInput,
        email: 'grace@example.com',
        resumeText: baseInput.resumeText,
      }),
    ).rejects.toThrow(/Ambiguous consultant identity/)
  })

  it('never resolves another team profile', async () => {
    const resolution = await resolveConsultantIdentityRecord(otherScope, { resumeText: baseInput.resumeText })
    expect(resolution.matched).toBe(false)
    expect(resolution.matches).toEqual([])

    await expect(
      upsertVersionedConsultantRecord(otherScope, baseInput),
    ).rejects.toThrow()
  })

  it('matches by LinkedIn with a changed resume and appends a version', async () => {
    // Seed LinkedIn onto Ada via the still-current v2 resume (fill path),
    // then a changed resume can only match by LinkedIn.
    const seeded = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      linkedinUrl: 'https://www.linkedin.com/in/ada-lovelace',
      source: 'resume-v2.txt',
      resumeText: 'Ada Lovelace - Java - Spring - v2',
    })
    expect(seeded.candidate.id).toBe(candidateId)
    expect(seeded.alreadyCurrent).toBe(true)
    expect(seeded.candidate.linkedinUrl).toBe('https://www.linkedin.com/in/ada-lovelace')

    const updated = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      linkedinUrl: 'https://m.linkedin.com/in/Ada-Lovelace/?utm=test',
      source: 'resume-v3.txt',
      resumeText: 'Ada Lovelace - Java - Spring - v3',
    })
    expect(updated.created).toBe(false)
    expect(updated.candidate.id).toBe(candidateId)
    expect(updated.version).toBe(3)
    expect(updated.matchedBy).toContain('linkedin')
    expect(updated.candidate.linkedinUrl).toBe('https://www.linkedin.com/in/ada-lovelace')

    const versions = await listConsultantVersionRecords(scope, candidateId)
    expect(versions.map((row) => row.version)).toEqual([3, 2, 1])
  })

  it('fills LinkedIn only when empty and never overwrites a different one', async () => {
    const fill = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Fill Person',
      source: 'fill-v1.txt',
      resumeText: 'Fill Person - Go - v1',
    })
    expect(fill.candidate.linkedinUrl).toBeNull()

    const filled = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Fill Person',
      source: 'fill-v1.txt',
      resumeText: 'Fill Person - Go - v1',
      linkedinUrl: 'linkedin.com/in/fill-person',
    })
    expect(filled.candidate.id).toBe(fill.candidate.id)
    expect(filled.alreadyCurrent).toBe(true)
    expect(filled.candidate.linkedinUrl).toBe('https://www.linkedin.com/in/fill-person')

    const kept = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Fill Person',
      source: 'fill-v1.txt',
      resumeText: 'Fill Person - Go - v1',
      linkedinUrl: 'https://www.linkedin.com/in/someone-else',
    })
    expect(kept.candidate.id).toBe(fill.candidate.id)
    expect(kept.candidate.linkedinUrl).toBe('https://www.linkedin.com/in/fill-person')

    // A changed resume now matches by the stored LinkedIn alone.
    const appended = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Fill Person',
      source: 'fill-v2.txt',
      resumeText: 'Fill Person - Go - v2',
      linkedinUrl: 'https://in.linkedin.com/in/Fill-Person/',
    })
    expect(appended.candidate.id).toBe(fill.candidate.id)
    expect(appended.version).toBe(2)
    expect(appended.matchedBy).toContain('linkedin')
  })

  it('refuses ambiguous LinkedIn-versus-resume identity', async () => {
    await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Grace LinkedIn',
      source: 'grace-li.txt',
      resumeText: 'Grace LinkedIn - Go - v1',
      linkedinUrl: 'https://www.linkedin.com/in/grace-hopper-dev',
    })

    await expect(
      upsertVersionedConsultantRecord(scope, {
        ...baseInput,
        source: 'ambiguous.txt',
        resumeText: baseInput.resumeText,
        linkedinUrl: 'https://in.linkedin.com/in/grace-hopper-dev/',
      }),
    ).rejects.toThrow(/Ambiguous consultant identity/)
  })

  it('rejects an invalid LinkedIn URL before writing', async () => {
    await expect(
      upsertVersionedConsultantRecord(scope, {
        ...baseInput,
        fullName: 'Bad LinkedIn',
        source: 'bad.txt',
        resumeText: 'Bad LinkedIn - v1',
        linkedinUrl: 'https://www.linkedin.com/company/acme',
      }),
    ).rejects.toThrow(/Invalid LinkedIn URL/)
  })

  it('plain createCandidateRecord returns the existing profile on LinkedIn match', async () => {
    const before = await db
      .select({ id: candidate.id })
      .from(candidate)
      .where(eq(candidate.teamId, teamId))
    const existing = await createCandidateRecord(scope, benchId, {
      fullName: 'Ada Duplicate',
      title: 'Java Developer',
      skills: ['Java'],
      linkedinUrl: 'https://www.linkedin.com/in/ADA-Lovelace',
    })
    expect(existing.id).toBe(candidateId)

    const after = await db
      .select({ id: candidate.id })
      .from(candidate)
      .where(eq(candidate.teamId, teamId))
    expect(after).toHaveLength(before.length)
    const named = await db
      .select({ id: candidate.id })
      .from(candidate)
      .where(eq(candidate.fullName, 'Ada Duplicate'))
    expect(named).toHaveLength(0)
  })

  it('plain createCandidateRecord rejects invalid LinkedIn and ambiguous keys', async () => {
    await expect(
      createCandidateRecord(scope, benchId, {
        fullName: 'Bad LinkedIn',
        title: 'Dev',
        skills: [],
        linkedinUrl: 'https://example.com/in/bad',
      }),
    ).rejects.toThrow(/Invalid LinkedIn URL/)

    await expect(
      createCandidateRecord(scope, benchId, {
        fullName: 'Ambiguous Person',
        title: 'Dev',
        skills: [],
        email: 'ada@example.com',
        linkedinUrl: 'https://www.linkedin.com/in/grace-hopper-dev',
      }),
    ).rejects.toThrow(/Ambiguous consultant identity/)
  })

  it('persists normalized email/phone on create, resolves by them, and update overwrites/clears', async () => {
    const created = await createCandidateRecord(scope, benchId, {
      fullName: 'Contact Person',
      title: 'Dev',
      skills: [],
      email: ' Contact@Example.com ',
      phone: '+1 (555) 010-2030',
    })
    expect(created.email).toBe('contact@example.com')
    expect(created.phone).toBe('5550102030')

    const byEmail = await resolveConsultantIdentityRecord(scope, { email: 'CONTACT@example.com' })
    expect(byEmail.matches.map((match) => match.candidateId)).toContain(created.id)
    const byPhone = await resolveConsultantIdentityRecord(scope, { phone: '+1 555-010-2030' })
    expect(byPhone.matches.map((match) => match.candidateId)).toContain(created.id)

    const overwritten = await updateCandidateRecord(scope, created.id, {
      email: 'New@Example.com',
      phone: null,
    })
    expect(overwritten?.email).toBe('new@example.com')
    expect(overwritten?.phone).toBeNull()

    // undefined is a no-op: an unrelated edit leaves the stored email alone.
    const untouched = await updateCandidateRecord(scope, created.id, { title: 'Senior Dev' })
    expect(untouched?.email).toBe('new@example.com')

    const cleared = await updateCandidateRecord(scope, created.id, { email: '' })
    expect(cleared?.email).toBeNull()
  })

  it('versioned upsert persists email/phone on create and fills only when empty', async () => {
    const created = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Version Contact',
      source: 'version-contact-v1.txt',
      resumeText: 'Version Contact - Rust - v1',
      email: 'Version@Example.com',
      phone: '(555) 010-9999',
    })
    expect(created.created).toBe(true)
    expect(created.candidate.email).toBe('version@example.com')
    expect(created.candidate.phone).toBe('5550109999')

    // Same resume, different contact facts: fill-if-empty never overwrites.
    const kept = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Version Contact',
      source: 'version-contact-v1.txt',
      resumeText: 'Version Contact - Rust - v1',
      email: 'other@example.com',
      phone: '(555) 010-1111',
    })
    expect(kept.candidate.id).toBe(created.candidate.id)
    expect(kept.alreadyCurrent).toBe(true)
    expect(kept.candidate.email).toBe('version@example.com')
    expect(kept.candidate.phone).toBe('5550109999')

    // Missing-then-filled: a profile created without contact facts gains them
    // on the already-current path, then resists overwrite on append.
    const bare = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Fill Contact',
      source: 'fill-contact-v1.txt',
      resumeText: 'Fill Contact - Rust - v1',
    })
    expect(bare.candidate.email).toBeNull()
    const filled = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Fill Contact',
      source: 'fill-contact-v1.txt',
      resumeText: 'Fill Contact - Rust - v1',
      email: 'fill@example.com',
    })
    expect(filled.alreadyCurrent).toBe(true)
    expect(filled.candidate.email).toBe('fill@example.com')

    // Changed resume matches by the stored email column; the append path
    // keeps that email (never overwrites) but fills the still-empty phone.
    const appended = await upsertVersionedConsultantRecord(scope, {
      ...baseInput,
      fullName: 'Fill Contact',
      source: 'fill-contact-v2.txt',
      resumeText: 'Fill Contact - Rust - v2',
      email: 'fill@example.com',
      phone: '(555) 010-7777',
    })
    expect(appended.candidate.id).toBe(bare.candidate.id)
    expect(appended.version).toBe(2)
    expect(appended.matchedBy).toContain('email')
    expect(appended.candidate.email).toBe('fill@example.com')
    expect(appended.candidate.phone).toBe('5550107777')
  })
})
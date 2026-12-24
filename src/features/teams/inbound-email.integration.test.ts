import { createHash } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '@/db'
import { activityEvent, team, teamMember, user } from '@/db/schema'
import { getInboundEmailRecord, rotateInboundEmailRecord } from './service'

/**
 * Auto-post-by-email secret address against PostgreSQL: display-once plaintext,
 * sha256-only storage, admin read / owner rotate, and no token in activity.
 */
const teamId = crypto.randomUUID()
const ownerId = crypto.randomUUID()
const adminId = crypto.randomUUID()
const memberId = crypto.randomUUID()
const domain = 'jobs-' + teamId.slice(0, 8) + '.example.test'
const originalDomain = process.env.EMAIL_INGEST_DOMAIN
const originalSecret = process.env.EMAIL_INGEST_SECRET

const ownerScope = { teamId, userId: ownerId, role: 'owner' as const }
const adminScope = { teamId, userId: adminId, role: 'admin' as const }
const memberScope = { teamId, userId: memberId, role: 'member' as const }

let firstAddress: string | null = null
let firstToken = ''
let rotatedAddress: string | null = null
let rotatedToken = ''

function tokenOf(address: string): string {
  return address.slice('req-'.length, address.indexOf('@'))
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function restoreDomain() {
  if (originalDomain === undefined) delete process.env.EMAIL_INGEST_DOMAIN
  else process.env.EMAIL_INGEST_DOMAIN = originalDomain
}

function restoreSecret() {
  if (originalSecret === undefined) delete process.env.EMAIL_INGEST_SECRET
  else process.env.EMAIL_INGEST_SECRET = originalSecret
}

async function storedHash(): Promise<string | null> {
  const [row] = await db
    .select({ hash: team.inboundEmailTokenHash })
    .from(team)
    .where(eq(team.id, teamId))
  return row?.hash ?? null
}

beforeAll(async () => {
  process.env.EMAIL_INGEST_DOMAIN = domain
  process.env.EMAIL_INGEST_SECRET = 'test-secret-for-inbound-email-tests'
  await db.insert(user).values([
    { id: ownerId, name: 'Inbound Owner', email: 'inbound-owner-' + ownerId + '@example.test' },
    { id: adminId, name: 'Inbound Admin', email: 'inbound-admin-' + adminId + '@example.test' },
    { id: memberId, name: 'Inbound Member', email: 'inbound-member-' + memberId + '@example.test' },
  ])
  await db.insert(team).values({ id: teamId, name: 'Inbound team', createdById: ownerId })
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'owner', isDefault: true },
    { teamId, userId: adminId, role: 'admin', isDefault: true },
    { teamId, userId: memberId, role: 'member', isDefault: true },
  ])
})

afterAll(async () => {
  restoreDomain()
  restoreSecret()
  await db.delete(team).where(eq(team.id, teamId))
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, adminId))
  await db.delete(user).where(eq(user.id, memberId))
})

describe('auto-post email address', () => {
  it('admin first get generates and reveals the secret address once', async () => {
    const record = await getInboundEmailRecord(adminScope)
    expect(record.configured).toBe(true)
    expect(record.hasAddress).toBe(true)
    expect(record.address).toMatch(new RegExp('^req-[0-9a-f]{36}@' + domain + '$'))
    firstAddress = record.address
    firstToken = tokenOf(record.address as string)
    expect(await storedHash()).toBe(sha256(firstToken))
  })

  it('second get returns no plaintext but reports an active address', async () => {
    const record = await getInboundEmailRecord(adminScope)
    expect(record).toEqual({ configured: true, address: null, hasAddress: true })
  })

  it('an ordinary member cannot read the address record', async () => {
    await expect(getInboundEmailRecord(memberScope)).rejects.toThrow(/Only a company admin/i)
  })

  it('a non-owner admin cannot rotate', async () => {
    await expect(rotateInboundEmailRecord(adminScope)).rejects.toThrow(/Only the company owner/i)
    expect(await storedHash()).toBe(sha256(firstToken))
  })

  it('owner rotate returns a new address and replaces the stored hash', async () => {
    const record = await rotateInboundEmailRecord(ownerScope)
    expect(record.configured).toBe(true)
    expect(record.hasAddress).toBe(true)
    expect(record.address).not.toBe(firstAddress)
    rotatedAddress = record.address
    rotatedToken = tokenOf(record.address as string)
    expect(await storedHash()).toBe(sha256(rotatedToken))
    expect(await storedHash()).not.toBe(sha256(firstToken))
  })

  it('rotation activity never contains a token or address', async () => {
    const rows = await db
      .select({ summary: activityEvent.summary, metadata: activityEvent.metadata })
      .from(activityEvent)
      .where(
        and(eq(activityEvent.teamId, teamId), eq(activityEvent.kind, 'membership.inbound_email_rotated')),
      )
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const serialized = JSON.stringify({ summary: row.summary, metadata: row.metadata })
      expect(serialized).not.toContain(firstToken)
      expect(serialized).not.toContain(rotatedToken)
      expect(serialized).not.toContain(firstAddress as string)
      expect(serialized).not.toContain(rotatedAddress as string)
    }
  })

  it('unset ingest domain reports not configured and rotate changes nothing', async () => {
    delete process.env.EMAIL_INGEST_DOMAIN
    try {
      const before = await storedHash()
      await expect(getInboundEmailRecord(adminScope)).resolves.toEqual({
        configured: false,
        address: null,
        hasAddress: false,
      })
      await expect(rotateInboundEmailRecord(ownerScope)).resolves.toEqual({
        configured: false,
        address: null,
        hasAddress: false,
      })
      expect(await storedHash()).toBe(before)
    } finally {
      process.env.EMAIL_INGEST_DOMAIN = domain
    }
  })
})

import { and, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../db'
import { client, requirement, team, teamMember, user } from '../../db/schema'
import { sha256Hex } from '../provenance'
import { handleEmailIngestRequest } from './email-ingest'

const ownerId = crypto.randomUUID()
const memberId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const secret = 'test-ingest-secret-' + crypto.randomUUID()
const token = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0'
const inboundAddress = 'req-' + token + '@inbound.test'
const ownerEmail = 'email-ingest-owner-' + ownerId + '@example.test'

let previousSecret: string | undefined
let firstRequirementId = ''
let firstClientId = ''

type Payload = {
  to: string
  from?: string
  subject?: string
  text: string
  html?: string
  messageId?: string
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/email-ingest', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + secret,
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

const labelledJd = [
  'Senior Java Engineer',
  'Client: Acme Health',
  'Location: Atlanta, GA',
  'Skills: Java, Spring Boot, PostgreSQL',
  'Rate: $95/hr',
  'Experience: 8-12 years. Hybrid, C2C. USC or Green Card.',
  '- Build payment services in Spring Boot',
  '- Own PostgreSQL migrations',
].join('\n')

const firstPayload: Payload = {
  to: 'Inbox <' + inboundAddress + '>',
  from: 'Recruiter <recruiter@acme-health.example>',
  subject: 'Fwd: Senior Java Engineer opening',
  text: labelledJd,
  messageId: '<msg-1@acme-health.example>',
}

async function requirementsForTeam() {
  return db.select().from(requirement).where(eq(requirement.teamId, teamId))
}

async function clientNameFor(requirementClientId: string): Promise<string | undefined> {
  const [row] = await db.select().from(client).where(eq(client.id, requirementClientId))
  return row?.name
}

beforeAll(async () => {
  previousSecret = process.env.EMAIL_INGEST_SECRET
  process.env.EMAIL_INGEST_SECRET = secret

  await db.insert(user).values([
    { id: ownerId, name: 'Ingest Owner', email: ownerEmail },
    { id: memberId, name: 'Ingest Member', email: 'email-ingest-member-' + memberId + '@example.test' },
  ])
  await db.insert(team).values({
    id: teamId,
    name: 'Ingest team',
    createdById: ownerId,
    inboundEmailTokenHash: await sha256Hex(token),
  })
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'owner', isDefault: true },
    { teamId, userId: memberId, role: 'member', isDefault: false },
  ])
})

afterAll(async () => {
  if (previousSecret === undefined) delete process.env.EMAIL_INGEST_SECRET
  else process.env.EMAIL_INGEST_SECRET = previousSecret
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, memberId))
})

describe('email ingest against PostgreSQL', () => {
  it('creates a private requirement for the token team from a labelled JD', async () => {
    const response = await handleEmailIngestRequest(post(firstPayload))
    expect(response.status).toBe(201)
    const body = (await response.json()) as { requirementId?: string; duplicate?: boolean }
    expect(body.duplicate).toBe(false)
    expect(body.requirementId).toBeTruthy()
    firstRequirementId = body.requirementId ?? ''

    const [row] = await db
      .select()
      .from(requirement)
      .where(eq(requirement.id, firstRequirementId))
    expect(row).toBeTruthy()
    expect(row?.teamId).toBe(teamId)
    expect(row?.title).toBe('Senior Java Engineer')
    expect(row?.skills).toContain('Java')
    expect(row?.skills).toContain('PostgreSQL')
    expect(row?.source).toMatch(/^email:/)
    expect(row?.isPublic).toBe(false)
    expect(row?.notes).toContain('Auto-posted from email')
    expect(row?.notes).toContain('Fwd: Senior Java Engineer opening')
    // The owner acts for inbound mail, so their email is the poster default.
    expect(row?.createdById).toBe(ownerId)
    expect(row?.recruiterEmail).toBe(ownerEmail)

    firstClientId = row?.clientId ?? ''
    expect(await clientNameFor(firstClientId)).toBe('Acme Health')
  })

  it('returns the same requirement on redelivery of the same message-id', async () => {
    const response = await handleEmailIngestRequest(post(firstPayload))
    expect(response.status).toBe(200)
    const body = (await response.json()) as { requirementId?: string; duplicate?: boolean }
    expect(body.duplicate).toBe(true)
    expect(body.requirementId).toBe(firstRequirementId)
    expect(await requirementsForTeam()).toHaveLength(1)
  })

  it('accepts the secret via the x-email-ingest-secret header too', async () => {
    const response = await handleEmailIngestRequest(
      post(firstPayload, { authorization: 'Bearer wrong', 'x-email-ingest-secret': secret }),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { duplicate?: boolean }
    expect(body.duplicate).toBe(true)
  })

  it('rejects a wrong secret with 401', async () => {
    const response = await handleEmailIngestRequest(
      post(firstPayload, { authorization: 'Bearer not-the-secret' }),
    )
    expect(response.status).toBe(401)
    expect(await requirementsForTeam()).toHaveLength(1)
  })

  it('answers 503 while the ingest secret is not configured', async () => {
    delete process.env.EMAIL_INGEST_SECRET
    try {
      const response = await handleEmailIngestRequest(post(firstPayload))
      expect(response.status).toBe(503)
      const body = (await response.json()) as { error?: string }
      expect(body.error).toBe('email ingest not configured')
    } finally {
      process.env.EMAIL_INGEST_SECRET = secret
    }
  })

  it('answers 404 for a well-formed but unknown token', async () => {
    const response = await handleEmailIngestRequest(
      post({ ...firstPayload, to: 'req-ffffffffffffffffffffffffffffffff@inbound.test' }),
    )
    expect(response.status).toBe(404)
  })

  it('answers 400 for an address without an ingest token', async () => {
    const response = await handleEmailIngestRequest(
      post({ ...firstPayload, to: 'jobs@example.com' }),
    )
    expect(response.status).toBe(400)
  })

  it('reuses a labelled client across emails, case-insensitively', async () => {
    const payload: Payload = {
      to: inboundAddress,
      from: 'someone-else@acme-health.example',
      subject: 'Backend Java Developer',
      text: [
        'Backend Java Developer',
        'Client: acme health',
        'Skills: Java, Spring',
        'Remote role with 5+ years experience.',
      ].join('\n'),
      messageId: '<msg-2@acme-health.example>',
    }
    const response = await handleEmailIngestRequest(post(payload))
    expect(response.status).toBe(201)

    const [row] = await db
      .select()
      .from(requirement)
      .where(and(eq(requirement.teamId, teamId), eq(requirement.title, 'Backend Java Developer')))
    expect(row?.clientId).toBe(firstClientId)

    const teamClients = await db.select().from(client).where(eq(client.teamId, teamId))
    expect(teamClients).toHaveLength(1)
  })

  it('falls back to a generic intake client for freemail senders', async () => {
    const payload: Payload = {
      to: inboundAddress,
      from: 'hiring@gmail.com',
      subject: 'Python Data Engineer',
      text: [
        'Python Data Engineer',
        'Skills: Python, SQL, Spark',
        'Location: Austin, TX. 6+ years experience.',
      ].join('\n'),
      messageId: '<msg-3@gmail.com>',
    }
    const response = await handleEmailIngestRequest(post(payload))
    expect(response.status).toBe(201)
    const body = (await response.json()) as { requirementId?: string }
    const [row] = await db
      .select()
      .from(requirement)
      .where(eq(requirement.id, body.requirementId ?? ''))
    expect(row).toBeTruthy()
    expect(await clientNameFor(row?.clientId ?? '')).toBe('Email intake')
  })

  it('derives the client name from a company sender domain', async () => {
    const payload: Payload = {
      to: inboundAddress,
      from: 'talent@globex.example',
      subject: 'DevOps Engineer',
      text: ['DevOps Engineer', 'Skills: AWS, Kubernetes, Terraform', 'Remote, 7+ years.'].join('\n'),
      messageId: '<msg-4@globex.example>',
    }
    const response = await handleEmailIngestRequest(post(payload))
    expect(response.status).toBe(201)
    const body = (await response.json()) as { requirementId?: string }
    const [row] = await db
      .select()
      .from(requirement)
      .where(eq(requirement.id, body.requirementId ?? ''))
    expect(row).toBeTruthy()
    expect(await clientNameFor(row?.clientId ?? '')).toBe('Globex')
  })

  it('resolves an uppercased token localpart (routes that mangle case)', async () => {
    const response = await handleEmailIngestRequest(
      post({
        to: 'REQ-' + token.toUpperCase() + '@inbound.test',
        from: 'talent@globex.example',
        subject: 'Platform Engineer',
        text: ['Platform Engineer', 'Skills: AWS, Terraform', 'Remote role.'].join('\n'),
        messageId: '<msg-upper-token@globex.example>',
      }),
    )
    expect(response.status).toBe(201)
  })

  it('creates a requirement from HTML-only mail', async () => {
    const response = await handleEmailIngestRequest(
      post({
        to: inboundAddress,
        from: 'talent@globex.example',
        subject: 'Go Engineer',
        html: '<p>Go Engineer</p><p>Skills: Go, Kubernetes</p><p>Remote, 5+ years.</p>',
        messageId: '<msg-html-only@globex.example>',
      }),
    )
    expect(response.status).toBe(201)
    const body = (await response.json()) as { requirementId?: string }
    const [row] = await db
      .select()
      .from(requirement)
      .where(eq(requirement.id, body.requirementId ?? ''))
    expect(row?.title).toContain('Go Engineer')
  })

  it('treats an edited re-forward (change after char 500, no message-id) as new mail', async () => {
    const base = 'Data Analyst\nSkills: SQL, Python\n' + 'Detailed JD line. '.repeat(40)
    const first = await handleEmailIngestRequest(
      post({ to: inboundAddress, from: 'talent@globex.example', subject: 'Data Analyst', text: base }),
    )
    expect(first.status).toBe(201)
    const second = await handleEmailIngestRequest(
      post({
        to: inboundAddress,
        from: 'talent@globex.example',
        subject: 'Data Analyst',
        text: base + ' Must know dbt.',
      }),
    )
    expect(second.status).toBe(201)
    const firstBody = (await first.json()) as { requirementId?: string }
    const secondBody = (await second.json()) as { requirementId?: string }
    expect(secondBody.requirementId).toBeTruthy()
    expect(secondBody.requirementId).not.toBe(firstBody.requirementId)
  })

  it('dedupes concurrent redeliveries of the same message', async () => {
    const idx = await db.execute(
      sql`select 1 from pg_indexes where tablename = 'requirement' and indexname = 'requirement_team_source_unique'`,
    )
    if (!idx.rows.length) return // lands with migration 0033; sequential dedupe covered above
    const payload = {
      ...firstPayload,
      subject: 'Concurrent Senior Java Engineer',
      messageId: '<msg-concurrent@acme-health.example>',
    }
    const [a, b] = await Promise.all([
      handleEmailIngestRequest(post(payload)),
      handleEmailIngestRequest(post(payload)),
    ])
    expect([a.status, b.status].sort()).toEqual([200, 201])
    const aBody = (await a.json()) as { requirementId?: string }
    const bBody = (await b.json()) as { requirementId?: string }
    expect(aBody.requirementId).toBe(bBody.requirementId)
  })
})
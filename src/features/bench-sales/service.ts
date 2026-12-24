import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../db'
import {
  candidate,
  companyContact,
  communicationMessage,
  requirement,
  supplyAuthorization,
} from '../../db/schema'
import { escapeLike } from '../../lib/like'
import { appendActivity } from '../activity/server'
import { listCandidateRecords } from '../candidates/server'
import type { TeamScope } from '../teams/server'

import { buildHotlistEmail, isMarketable, scoreOpportunity } from './domain'
import { ownIds, requireOwn } from './ownership'

const text = (max: number) => z.string().trim().min(1).max(max)
const id = () => z.string().trim().min(1)

export const upsertVendorContactSchema = z.strictObject({
  companyId: id().nullable().optional(),
  firstName: text(120),
  lastName: text(120).nullable().optional(),
  email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
  phone: text(60).nullable().optional(),
  jobTitle: text(160).nullable().optional(),
  contactType: text(80).nullable().optional(),
  notes: text(4_000).nullable().optional(),
})

export const listVendorContactsSchema = z.strictObject({
  q: z.string().trim().max(120).optional().default(''),
  companyId: id().optional(),
})

export const hotlistSchema = z.strictObject({
  q: z.string().trim().max(120).optional().default(''),
  skill: z.string().trim().max(80).optional(),
})

export const opportunitySchema = z.strictObject({ consultantId: id() })


export const dailyBriefingSchema = z.strictObject({
  date: z.string().datetime().optional(),
})

export const prepareHotlistEmailSchema = z.strictObject({
  q: z.string().trim().max(120).optional().default(''),
  skill: z.string().trim().max(80).optional(),
  contactIds: z.array(id()).max(500).optional(),
})

export type UpsertVendorContactInput = z.infer<typeof upsertVendorContactSchema>

export async function upsertVendorContactRecord(scope: TeamScope, input: UpsertVendorContactInput) {
  const parsed = upsertVendorContactSchema.parse(input)
  if (parsed.companyId) {
    const own = await ownIds(scope, 'company', [parsed.companyId])
    requireOwn([parsed.companyId], own, 'company')
  }

  return db.transaction(async (tx) => {
    let row
    if (parsed.email) {
      const [existing] = await tx
        .select()
        .from(companyContact)
        .where(and(eq(companyContact.teamId, scope.teamId), eq(companyContact.email, parsed.email)))
        .limit(1)
      if (existing) {
        ;[row] = await tx
          .update(companyContact)
          .set({
            firstName: parsed.firstName,
            lastName: parsed.lastName ?? null,
            companyId: parsed.companyId ?? existing.companyId,
            phone: parsed.phone ?? null,
            jobTitle: parsed.jobTitle ?? null,
            contactType: parsed.contactType ?? null,
            notes: parsed.notes ?? null,
            updatedAt: new Date(),
          })
          .where(eq(companyContact.id, existing.id))
          .returning()
      }
    }
    if (!row) {
      ;[row] = await tx
        .insert(companyContact)
        .values({
          id: crypto.randomUUID(),
          teamId: scope.teamId,
          createdById: scope.userId,
          companyId: parsed.companyId ?? null,
          firstName: parsed.firstName,
          lastName: parsed.lastName ?? null,
          email: parsed.email ?? null,
          phone: parsed.phone ?? null,
          jobTitle: parsed.jobTitle ?? null,
          contactType: parsed.contactType ?? null,
          status: 'active',
          notes: parsed.notes ?? null,
        })
        .returning()
    }

    await appendActivity(scope, {
      kind: 'vendor_contact.upserted',
      summary: `Vendor contact ${row.firstName} saved`,
      metadata: { contactId: row.id, companyId: row.companyId },
    }, tx)
    return row
  })
}

export async function listVendorContactRecords(scope: TeamScope, input: unknown = {}) {
  const filters = listVendorContactsSchema.parse(input)
  const conditions = [eq(companyContact.teamId, scope.teamId)]
  if (filters.companyId) conditions.push(eq(companyContact.companyId, filters.companyId))
  if (filters.q) {
    const term = '%' + escapeLike(filters.q) + '%'
    const match = or(
      ilike(companyContact.firstName, term),
      ilike(companyContact.lastName, term),
      ilike(companyContact.email, term),
    )
    if (match) conditions.push(match)
  }
  return db
    .select()
    .from(companyContact)
    .where(and(...conditions))
    .orderBy(desc(companyContact.createdAt))
    .limit(200)
}


/** Only marketable consultants appear: partner supply needs an active authorization. */
export async function getHotlist(scope: TeamScope, input: unknown = {}) {
  const filters = hotlistSchema.parse(input)
  const rows = await listCandidateRecords(scope, null, { q: filters.q, availability: 'available' })
  const eligible = filters.skill
    ? rows.filter((row) => row.skills.some((skill) => skill.toLowerCase().includes(filters.skill!.toLowerCase())))
    : rows
  if (!eligible.length) return []
  const ids = eligible.map((row) => row.id)
  const authorizations = await db
    .select()
    .from(supplyAuthorization)
    .where(and(eq(supplyAuthorization.teamId, scope.teamId), inArray(supplyAuthorization.consultantId, ids)))
  const byConsultant = new Map<string, typeof authorizations[number]>()
  for (const row of authorizations) if (!byConsultant.has(row.consultantId)) byConsultant.set(row.consultantId, row)
  const now = new Date()

  return eligible.flatMap((row) => {
    const decision = isMarketable({ supplyAuthorization: byConsultant.get(row.id) ?? null, now })
    if (!decision.marketable) return []
    return [{
      consultantId: row.id,
      fullName: row.fullName,
      title: row.title,
      skills: row.skills,
      location: row.location,
      rateUsd: row.rateUsd,
      availability: row.availability,
      marketableVia: decision.reason,
    }]
  })
}

export async function findBenchOpportunities(scope: TeamScope, input: unknown) {
  const { consultantId } = opportunitySchema.parse(input)
  const [consultant] = await db
    .select()
    .from(candidate)
    .where(and(eq(candidate.id, consultantId), eq(candidate.teamId, scope.teamId)))
    .limit(1)
  if (!consultant) throw new Error('Consultant not found for this team')

  const jobs = await db
    .select()
    .from(requirement)
    .where(and(eq(requirement.teamId, scope.teamId), eq(requirement.status, 'open')))
    .limit(200)

  return jobs
    .map((job) => {
      const scored = scoreOpportunity({
        consultant: {
          skills: consultant.skills,
          location: consultant.location,
          rateUsd: consultant.rateUsd,
          workAuthorization: consultant.workAuthorization,
        },
        requirement: {
          title: job.title,
          skills: job.skills,
          location: job.location,
          rateUsd: job.rateUsd,
          workAuthorization: job.workAuthorization,
        },
      })
      return {
        requirementId: job.id,
        title: job.title,
        ...scored,
      }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 20)
}


/**
 * Prepare the daily hotlist email: ONE message listing every available,
 * marketable consultant, recorded as a draft per vendor contact.
 * This does not send mail — the caller's mail client sends it, then the
 * draft rows are the record of what was prepared. (Ceipal/Bullhorn hotlist flow.)
 */
export async function prepareHotlistEmail(scope: TeamScope, input: unknown = {}) {
  const parsed = prepareHotlistEmailSchema.parse(input)
  const hotlist = await getHotlist(scope, { q: parsed.q, skill: parsed.skill })
  if (!hotlist.length) throw new Error('Hotlist is empty — no available, marketable consultants')

  let contacts = await listVendorContactRecords(scope, {})
  contacts = contacts.filter((row) => row.email)
  if (parsed.contactIds?.length) {
    const own = await ownIds(scope, 'contact', parsed.contactIds)
    requireOwn(parsed.contactIds, own, 'vendor contact')
    contacts = contacts.filter((row) => parsed.contactIds!.includes(row.id))
  }
  if (!contacts.length) throw new Error('No vendor contacts with an email address')

  const email = buildHotlistEmail({ consultants: hotlist })
  return db.transaction(async (tx) => {
    for (const contact of contacts) {
      await tx.insert(communicationMessage).values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        channel: 'email',
        direction: 'outbound',
        contactId: contact.id,
        subject: email.subject,
        body: email.body,
        status: 'draft',
      })
    }
    await appendActivity(scope, {
      kind: 'hotlist_email.prepared',
      summary: `Hotlist email prepared for ${contacts.length} vendor contacts (${hotlist.length} consultants)`,
      metadata: { contacts: contacts.length, consultants: hotlist.length },
    }, tx)
    return {
      subject: email.subject,
      body: email.body,
      consultants: hotlist.length,
      recipients: contacts.map((row) => ({ contactId: row.id, email: row.email })),
    }
  })
}

/** Daily bench briefing for the C2C owner. Counts, never invented opportunities. */
export async function getDailyBenchBriefing(scope: TeamScope, _input: unknown = {}) {
  dailyBriefingSchema.parse(_input)
  const [consultants, jobs, contacts] = await Promise.all([
    getHotlist(scope, {}),
    db.select({ id: requirement.id }).from(requirement).where(and(eq(requirement.teamId, scope.teamId), eq(requirement.status, 'open'))),
    listVendorContactRecords(scope, {})
  ])
  return {
    availableConsultants: consultants.length,
    openRequirements: jobs.length,
    vendorContacts: contacts.length,
  }
}

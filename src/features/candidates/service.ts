import { randomBytes } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { and, asc, desc, eq, getTableColumns, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import { db } from '../../db'
import {
  account,
  availabilityEnum,
  bench,
  candidate,
  consultantVersion,
  type ConsultantVersionPayload,
  user,
} from '../../db/schema'
import { escapeLike } from '../../lib/like'
import { passwordError } from '../../contracts/password'
import { appendActivity } from '../activity/server'
import {
  identityKeys,
  normalizeEmail,
  normalizeLinkedinUrl,
  normalizePhone,
  primaryIdentityKey,
  sha256Hex,
} from '../provenance'
import { appendEvent } from '../provenance/server'
import {
  benchReordered,
  consultantAssigned,
  consultantCreated,
  consultantDeleted,
  consultantRecordCreated,
  consultantUpdated,
  consultantVersioned,
} from '../provenance'
import { requireAdmin, requireMember, type TeamScope } from '../teams/server'
import { buildCandidateKeywordText, countKeywords, type KeywordCount } from './keyword-count'
import { joinName, splitFullName } from './profile'

type Availability = (typeof availabilityEnum.enumValues)[number]

export type CandidateFilters = {
  q: string
  availability: Availability | 'all'
  /** 'all' | 'me' | 'unassigned' | a teammate's user id. */
  assignedTo?: string
}

export type CandidateInput = {
  fullName: string
  firstName?: string
  lastName?: string
  title: string
  skills: string[]
  location?: string
  workAuthorization?: string
  experienceYears?: number | null
  rateUsd?: number | null
  availability?: Availability
  companyName?: string
  workMode?: 'onsite' | 'remote' | 'hybrid'
  notes?: string
  customFields?: Record<string, string>
  assignedToId?: string | null
  /** Private identity signal only: validated/normalized server-side, never published. */
  linkedinUrl?: string | null
  /** Contact facts: resolve an existing team profile before insert, then persisted normalized. */
  email?: string | null
  phone?: string | null
}

export type CandidateRow = typeof candidate.$inferSelect

/** Input for a versioned consultant. Ownership and team always come from the session. */
export type ConsultantVersionInput = {
  benchId: string
  fullName: string
  firstName?: string
  lastName?: string
  title: string
  source: string
  skills?: string[]
  location?: string
  workAuthorization?: string
  /** Years of experience; mapped to the candidate's experienceYears column. */
  experience?: number | null
  availability?: Availability
  /** Hourly rate in USD; mapped to the candidate's rateUsd column. */
  rate?: number | null
  relocateTo?: string[]
  anywhereUs?: boolean
  remoteOnly?: boolean
  interviewRemoteOk?: boolean | null
  interviewOnsiteOk?: boolean | null
  resumeText: string
  /** Private identity signals; matched team-wide before a new profile is created. */
  linkedinUrl?: string | null
  email?: string | null
  phone?: string | null
}

export type CandidateListItem = CandidateRow & {
  assigneeName: string | null
  assigneeEmail: string | null
}

const listColumns = {
  ...getTableColumns(candidate),
  assigneeName: user.name,
  assigneeEmail: user.email,
}

/** Lowercased/trimmed contact email, or null when absent/blank (blank clears on update). */
function normalizeEmailOrNull(value: string | null | undefined): string | null {
  return normalizeEmail(value) || null
}

/** Digits-normalized phone; falls back to the raw trimmed value when it has no digits. Blank = null. */
function normalizePhoneOrNull(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') return null
  return normalizePhone(value) || value.trim()
}

/** Canonical LinkedIn URL or null; a non-empty value that is not a LinkedIn profile URL is rejected. */
function normalizeLinkedinOrThrow(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') return null
  const normalized = normalizeLinkedinUrl(value)
  if (!normalized) {
    throw new Error(
      'Invalid LinkedIn URL: expected a LinkedIn profile URL like https://www.linkedin.com/in/<slug>',
    )
  }
  return normalized
}

function ambiguousIdentityError(distinctIds: string[]): Error {
  return new Error(
    'Ambiguous consultant identity: keys match multiple profiles (' +
      distinctIds.join(', ') +
      '). Resolve manually before importing.',
  )
}

/** Stored first/last name columns stay in sync with fullName on every write. */
function nameColumns(input: {
  fullName?: string | null
  firstName?: string | null
  lastName?: string | null
}): { fullName: string; firstName: string; lastName: string } {
  const fallback = splitFullName(input.fullName ?? '')
  const firstName = (input.firstName ?? fallback.firstName).trim()
  const lastName = (input.lastName ?? fallback.lastName).trim()
  return { fullName: joinName({ firstName, lastName }) || (input.fullName ?? '').trim(), firstName, lastName }
}

function candidateListConditions(scope: TeamScope, benchId: string | null, filters: CandidateFilters) {
  const conditions = [eq(candidate.teamId, scope.teamId)]
  // Pickers outside the bench view (submissions, activity) span every table.
  if (benchId) conditions.push(eq(candidate.benchId, benchId))

  if (filters.q) {
    const term = '%' + escapeLike(filters.q) + '%'
    const match = or(ilike(candidate.fullName, term), ilike(candidate.title, term))
    if (match) conditions.push(match)
  }

  if (filters.availability !== 'all') {
    conditions.push(eq(candidate.availability, filters.availability))
  }

  const assignedTo = filters.assignedTo ?? 'all'
  if (assignedTo === 'me') conditions.push(eq(candidate.assignedToId, scope.userId))
  else if (assignedTo === 'unassigned') conditions.push(isNull(candidate.assignedToId))
  else if (assignedTo !== 'all') conditions.push(eq(candidate.assignedToId, assignedTo))

  return conditions
}

export async function listCandidateRecords(
  scope: TeamScope,
  benchId: string | null,
  filters: CandidateFilters,
): Promise<CandidateListItem[]> {
  return db
    .select(listColumns)
    .from(candidate)
    .leftJoin(user, eq(user.id, candidate.assignedToId))
    .where(and(...candidateListConditions(scope, benchId, filters)))
    .orderBy(asc(candidate.position), desc(candidate.createdAt))
    .limit(200)
}

export type CandidateRecordSort = {
  field: 'fullName' | 'experienceYears' | 'rateUsd' | 'updatedAt'
  direction: 'asc' | 'desc'
}

export async function listCandidateRecordsPage(
  scope: TeamScope,
  benchId: string | null,
  filters: CandidateFilters,
  page: number,
  pageSize: number,
  sort?: CandidateRecordSort | null,
) {
  const conditions = candidateListConditions(scope, benchId, filters)
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(candidate)
    .where(and(...conditions))
  const total = Number(countRow?.value ?? 0)
  const orderBy = sort
    ? sort.direction === 'asc'
      ? [
          asc(
            {
              fullName: candidate.fullName,
              experienceYears: candidate.experienceYears,
              rateUsd: candidate.rateUsd,
              updatedAt: candidate.updatedAt,
            }[sort.field],
          ),
          asc(candidate.id),
        ]
      : [
          desc(
            {
              fullName: candidate.fullName,
              experienceYears: candidate.experienceYears,
              rateUsd: candidate.rateUsd,
              updatedAt: candidate.updatedAt,
            }[sort.field],
          ),
          desc(candidate.id),
        ]
    : [asc(candidate.position), desc(candidate.createdAt)]
  const items = await db
    .select(listColumns)
    .from(candidate)
    .leftJoin(user, eq(user.id, candidate.assignedToId))
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(pageSize)
    .offset((page - 1) * pageSize)
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) }
}

export async function getCandidateRecord(
  scope: TeamScope,
  id: string,
): Promise<CandidateListItem | null> {
  const [row] = await db
    .select(listColumns)
    .from(candidate)
    .leftJoin(user, eq(user.id, candidate.assignedToId))
    .where(and(eq(candidate.id, id), eq(candidate.teamId, scope.teamId)))
  return row ?? null
}

export async function createCandidateRecord(
  scope: TeamScope,
  benchId: string,
  input: CandidateInput,
) {
  const [benchRow] = await db
    .select({ id: bench.id })
    .from(bench)
    .where(and(eq(bench.id, benchId), eq(bench.teamId, scope.teamId)))

  if (!benchRow) throw new Error('Table not found for this team')

  const assignedToId = input.assignedToId ?? scope.userId
  await requireMember(scope, assignedToId)

  const { email, phone, linkedinUrl: rawLinkedinUrl, ...candidateInput } = input
  const linkedinUrl = normalizeLinkedinOrThrow(rawLinkedinUrl)
  const normalizedEmail = normalizeEmailOrNull(email)
  const normalizedPhone = normalizePhoneOrNull(phone)

  // Strong identity keys resolve team-wide before insert: a LinkedIn/email/phone
  // match returns the existing profile instead of creating a second copy on
  // another bench. Name alone never matches here, and no created event fires.
  const resolution = await resolveConsultantIdentityRecord(scope, {
    linkedin: linkedinUrl,
    email,
    phone,
  })
  if (resolution.matched) {
    const distinctIds = [...new Set(resolution.matches.map((match) => match.candidateId))]
    if (distinctIds.length > 1) throw ambiguousIdentityError(distinctIds)
    const [existing] = await db
      .select()
      .from(candidate)
      .where(and(eq(candidate.id, distinctIds[0] as string), eq(candidate.teamId, scope.teamId)))
      .limit(1)
    if (existing) {
      // Fill-if-empty only: a matched create never overwrites stored contact facts.
      const fill: Partial<typeof candidate.$inferInsert> = {}
      if (!existing.email && normalizedEmail) fill.email = normalizedEmail
      if (!existing.phone && normalizedPhone) fill.phone = normalizedPhone
      if (Object.keys(fill).length === 0) return existing
      const [filled] = await db
        .update(candidate)
        .set({ ...fill, updatedAt: new Date() })
        .where(and(eq(candidate.id, existing.id), eq(candidate.teamId, scope.teamId)))
        .returning()
      return filled ?? existing
    }
  }

  // New candidates are appended at the bottom of the manually ordered table.
  const [highest] = await db
    .select({ position: sql<number | null>`max(${candidate.position})` })
    .from(candidate)
    .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.benchId, benchId)))

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(candidate)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        benchId,
        createdById: scope.userId,
        assignedToId,
        ...candidateInput,
        ...nameColumns(input),
        linkedinUrl,
        email: normalizedEmail,
        phone: normalizedPhone,
        identityKey: primaryIdentityKey({ linkedin: linkedinUrl, email, phone }),
        position: (highest?.position ?? -1) + 1,
        location: input.location || null,
        workAuthorization: input.workAuthorization || null,
        notes: input.notes || null,
      })
      .returning()

    await appendActivity(
      scope,
      {
        candidateId: row.id,
        kind: 'candidate',
        summary: `Consultant ${row.fullName} added to the bench`,
        metadata: { candidateId: row.id, assignedToId },
      },
      tx,
    )

    await appendEvent(
      scope,
      consultantRecordCreated({ candidateId: row.id, benchId, assignedToId }),
      tx,
    )

    return row
  })
}

/** Persist the manual order of the whole visible table. */
export async function reorderCandidateRecords(
  scope: TeamScope,
  benchId: string,
  orderedIds: string[],
) {
  await db.transaction(async (tx) => {
    for (const [index, id] of orderedIds.entries()) {
      await tx
        .update(candidate)
        .set({ position: index, updatedAt: new Date() })
        .where(
          and(
            eq(candidate.id, id),
            eq(candidate.teamId, scope.teamId),
            eq(candidate.benchId, benchId),
          ),
        )
    }

    await appendEvent(
      scope,
      benchReordered({ benchId, orderedIds }),
      tx,
    )
  })

  return { updated: orderedIds.length }
}

export async function updateCandidateRecord(
  scope: TeamScope,
  id: string,
  input: Partial<CandidateInput>,
) {
  const { customFields, assignedToId, email: rawEmail, phone: rawPhone, linkedinUrl: rawLinkedinUrl, ...rest } = input
  const linkedinUrl = rawLinkedinUrl === undefined ? undefined : normalizeLinkedinOrThrow(rawLinkedinUrl)
  // Explicit contact edits: undefined = no-op, null/'' = clear, value = set normalized.
  const email = rawEmail === undefined ? undefined : normalizeEmailOrNull(rawEmail)
  const phone = rawPhone === undefined ? undefined : normalizePhoneOrNull(rawPhone)
  if (assignedToId) await requireMember(scope, assignedToId)
  // Editing a commercial fact is also confirming it: bump its freshness clock.
  const now = new Date()

  return db.transaction(async (tx) => {
    // Name edits resolve against the stored split so a one-sided edit keeps the other part.
    let namePatch: ReturnType<typeof nameColumns> | undefined
    if (rest.fullName !== undefined || rest.firstName !== undefined || rest.lastName !== undefined) {
      const [current] = await tx
        .select({
          fullName: candidate.fullName,
          firstName: candidate.firstName,
          lastName: candidate.lastName,
        })
        .from(candidate)
        .where(and(eq(candidate.id, id), eq(candidate.teamId, scope.teamId)))
      const baseName = current ?? { fullName: rest.fullName ?? '', firstName: '', lastName: '' }
      namePatch = nameColumns({
        fullName: rest.fullName ?? baseName.fullName,
        firstName: rest.firstName ?? (rest.fullName !== undefined ? undefined : baseName.firstName),
        lastName: rest.lastName ?? (rest.fullName !== undefined ? undefined : baseName.lastName),
      })
    }

    const [row] = await tx
      .update(candidate)
      .set({
        ...rest,
        ...(namePatch ? { fullName: namePatch.fullName, firstName: namePatch.firstName, lastName: namePatch.lastName } : {}),
        ...(rest.availability === undefined ? {} : { availabilityConfirmedAt: now }),
        ...(rest.rateUsd == null ? {} : { rateConfirmedAt: now }),
        ...(rest.workAuthorization == null || rest.workAuthorization === ''
          ? {}
          : { workAuthorizationConfirmedAt: now }),
        ...(assignedToId === undefined ? {} : { assignedToId }),
        ...(linkedinUrl === undefined ? {} : { linkedinUrl }),
        ...(email === undefined ? {} : { email }),
        ...(phone === undefined ? {} : { phone }),
        location: rest.location === undefined ? undefined : rest.location || null,
        workAuthorization:
          rest.workAuthorization === undefined ? undefined : rest.workAuthorization || null,
        companyName: rest.companyName === undefined ? undefined : rest.companyName || null,
        notes: rest.notes === undefined ? undefined : rest.notes || null,
        // Custom cells are edited one at a time. Merge them into the stored object so
        // saving one column never drops the values in the others.
        ...(customFields === undefined
          ? {}
          : {
              customFields: sql`${candidate.customFields} || ${JSON.stringify(customFields)}::jsonb`,
            }),
        updatedAt: now,
      })
      .where(and(eq(candidate.id, id), eq(candidate.teamId, scope.teamId)))
      .returning()

    if (!row) return null

    await appendEvent(
      scope,
      consultantUpdated({ candidateId: row.id, values: rest, customFields, assignedToId }),
      tx,
    )

    if (assignedToId === undefined) return row

    await appendActivity(
      scope,
      {
        candidateId: row.id,
        kind: 'assignment',
        summary: assignedToId
          ? `Consultant ${row.fullName} assigned to a teammate`
          : `Consultant ${row.fullName} unassigned`,
        metadata: { candidateId: row.id, assignedToId: assignedToId ?? null },
      },
      tx,
    )

    return row
  })
}

export type ConsultantFact = 'availability' | 'rate' | 'work_authorization'

/**
 * Record that a commercial fact was just confirmed, without changing its value.
 * confirm_rate uses this so a sourced rate also refreshes the consultant's clock.
 */
export async function confirmCandidateFactRecord(
  scope: TeamScope,
  candidateId: string,
  facts: ConsultantFact[],
) {
  if (facts.length === 0) return null
  const now = new Date()
  const [row] = await db
    .update(candidate)
    .set({
      ...(facts.includes('availability') ? { availabilityConfirmedAt: now } : {}),
      ...(facts.includes('rate') ? { rateConfirmedAt: now } : {}),
      ...(facts.includes('work_authorization') ? { workAuthorizationConfirmedAt: now } : {}),
      updatedAt: now,
    })
    .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
    .returning()
  if (!row) throw new Error('Consultant not found for this team')
  return row
}

/** Hand a consultant to a teammate; this is the "who owns this profile" action. */
export async function assignCandidateRecord(
  scope: TeamScope,
  candidateId: string,
  assigneeId: string | null,
) {
  if (assigneeId) await requireMember(scope, assigneeId)

  const [assignee] = assigneeId
    ? await db.select({ name: user.name }).from(user).where(eq(user.id, assigneeId))
    : []

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(candidate)
      .set({ assignedToId: assigneeId, updatedAt: new Date() })
      .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
      .returning()
    if (!row) throw new Error('Consultant not found for this team')

    await appendActivity(
      scope,
      {
        candidateId: row.id,
        kind: 'assignment',
        summary: assignee
          ? `Consultant ${row.fullName} assigned to ${assignee.name}`
          : `Consultant ${row.fullName} unassigned`,
        metadata: { candidateId: row.id, assignedToId: assigneeId },
      },
      tx,
    )

    await appendEvent(
      scope,
      consultantAssigned({ candidateId: row.id, assignedToId: assigneeId }),
      tx,
    )

    return row
  })
}

/**
 * Publish (or unpublish) a consultant profile to the public marketplace.
 * Opt-in: creating a profile never sets publicVisibleAt. Owner/admin only,
 * in both directions — the assignee or creator alone cannot publish a
 * profile (name, visa, rate and recruiter contact go public). Lookup is
 * team-scoped like every other record.
 */
export async function setConsultantPublicVisibilityRecord(
  scope: TeamScope,
  input: { candidateId: string; visible: boolean },
) {
  try {
    requireAdmin(scope)
  } catch {
    throw new Error('Only a company admin or owner can publish a consultant publicly')
  }
  const now = new Date()
  const publicVisibleAt = input.visible ? now : null
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        id: candidate.id,
        fullName: candidate.fullName,
      })
      .from(candidate)
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
    if (!current) throw new Error('Consultant not found for this team')

    const [row] = await tx
      .update(candidate)
      .set({ publicVisibleAt, updatedAt: now })
      .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
      .returning({ id: candidate.id, publicVisibleAt: candidate.publicVisibleAt })
    if (!row) throw new Error('Consultant not found for this team')

    await appendActivity(
      scope,
      {
        candidateId: row.id,
        kind: 'consultant.public_visibility',
        summary: input.visible
          ? `Consultant ${current.fullName} published to the public marketplace`
          : `Consultant ${current.fullName} unpublished from the public marketplace`,
        metadata: { visible: input.visible },
      },
      tx,
    )

    await appendEvent(
      scope,
      consultantUpdated({
        candidateId: row.id,
        values: { publicVisibleAt: publicVisibleAt?.toISOString() ?? null },
      }),
      tx,
    )

    return row
  })
}

export const CLAIM_LINK_TTL_MS = 72 * 60 * 60 * 1000

const CLAIM_TOKEN_BYTES = 24
const INVALID_CLAIM_ERROR = 'Invalid or expired claim link'

export type ConsultantClaimLink = {
  token: string
  expiresAt: Date
  email: string
}

/**
 * Mint (or rotate) a single-use claim link for one consultant. Only the
 * SHA-256 of the token is stored; rotating overwrites the previous hash,
 * which kills earlier links. Authorized: company owner/admin, or the
 * recruiter assigned to this consultant (mirrors public-visibility rule).
 */
export async function createConsultantClaimLinkRecord(
  scope: TeamScope,
  input: { candidateId: string },
): Promise<ConsultantClaimLink> {
  const [current] = await db
    .select({
      id: candidate.id,
      fullName: candidate.fullName,
      assignedToId: candidate.assignedToId,
      email: candidate.email,
      claimedById: candidate.claimedById,
    })
    .from(candidate)
    .where(and(eq(candidate.id, input.candidateId), eq(candidate.teamId, scope.teamId)))
    .limit(1)
  if (!current) throw new Error('Consultant not found for this team')

  const isManager = scope.role === 'owner' || scope.role === 'admin'
  if (!isManager && current.assignedToId !== scope.userId) {
    throw new Error('Only a company admin, the owner, or the assigned recruiter can create a claim link')
  }
  const email = normalizeEmailOrNull(current.email)
  if (!email) throw new Error('Add the consultant email before creating a claim link')
  if (current.claimedById) throw new Error('This consultant profile has already been claimed')

  const token = randomBytes(CLAIM_TOKEN_BYTES).toString('base64url')
  const claimTokenHash = await sha256Hex(token)
  const expiresAt = new Date(Date.now() + CLAIM_LINK_TTL_MS)
  const now = new Date()

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(candidate)
      .set({ claimTokenHash, claimTokenExpiresAt: expiresAt, updatedAt: now })
      .where(and(eq(candidate.id, current.id), eq(candidate.teamId, scope.teamId)))
      .returning({ id: candidate.id })
    if (!row) throw new Error('Consultant not found for this team')

    await appendActivity(
      scope,
      {
        candidateId: current.id,
        kind: 'consultant.claim_link_created',
        summary: 'Claim link created for ' + current.fullName,
        metadata: {},
      },
      tx,
    )

    return { token, expiresAt, email }
  })
}

/**
 * Consume a claim link: prove mailbox control by matching the emailed
 * address, then create the consultant's own login (no team membership).
 * Unknown/expired/claimed/wrong-email all raise one generic error so the
 * endpoint is not an oracle for which check failed. The candidate claim
 * update is conditional on still being unclaimed AND still holding this
 * token hash, inside the same transaction as user+account creation, so a
 * double-spend rolls the whole thing back.
 */
export async function verifyConsultantClaimRecord(input: {
  token: string
  email: string
  password: string
}): Promise<{ userId: string; candidateId: string }> {
  const weak = passwordError(input.password ?? '')
  if (weak) throw new Error(weak)
  const token = (input.token ?? '').trim()
  if (!token) throw new Error(INVALID_CLAIM_ERROR)
  const claimTokenHash = await sha256Hex(token)

  const [current] = await db
    .select({
      id: candidate.id,
      fullName: candidate.fullName,
      firstName: candidate.firstName,
      lastName: candidate.lastName,
      email: candidate.email,
      claimedById: candidate.claimedById,
      claimTokenExpiresAt: candidate.claimTokenExpiresAt,
    })
    .from(candidate)
    .where(eq(candidate.claimTokenHash, claimTokenHash))
    .limit(1)
  const now = new Date()
  if (
    !current ||
    current.claimedById ||
    !current.claimTokenExpiresAt ||
    current.claimTokenExpiresAt.getTime() <= now.getTime()
  ) {
    throw new Error(INVALID_CLAIM_ERROR)
  }
  const email = normalizeEmailOrNull(current.email)
  if (!email || normalizeEmail(input.email) !== email) throw new Error(INVALID_CLAIM_ERROR)

  const passwordHash = await hashPassword(input.password)
  const userId = crypto.randomUUID()
  const displayName =
    joinName({ firstName: current.firstName, lastName: current.lastName }) || current.fullName

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email))
      .limit(1)
    if (existing) throw new Error('An account with this email already exists')

    // User first: claimedById is an FK to user.id, checked immediately.
    // The conditional claim update below is the double-spend guard; when
    // it matches 0 rows the throw rolls the user+account inserts back.
    await tx.insert(user).values({
      id: userId,
      name: displayName,
      email,
      emailVerified: true,
      productRole: null,
    })
    await tx.insert(account).values({
      id: crypto.randomUUID(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: passwordHash,
    })

    const [claimed] = await tx
      .update(candidate)
      .set({ claimedById: userId, claimTokenHash: null, claimTokenExpiresAt: null, updatedAt: now })
      .where(
        and(
          eq(candidate.id, current.id),
          isNull(candidate.claimedById),
          eq(candidate.claimTokenHash, claimTokenHash),
        ),
      )
      .returning({ id: candidate.id })
    if (!claimed) throw new Error(INVALID_CLAIM_ERROR)

    return { userId, candidateId: current.id }
  })
}

/** The claimed consultant's own view of their profile. Contact facts are
 * included because they are the claimant's own data; bench/team internals
 * (notes, custom fields, ids of tenancy) never leave. */
export type ClaimedConsultantProfile = {
  id: string
  fullName: string
  title: string
  skills: string[]
  location: string | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: string
  workMode: string | null
  email: string | null
  phone: string | null
  linkedinUrl: string | null
  relocateTo: string[]
  anywhereUs: boolean
  remoteOnly: boolean
  updatedAt: string
}

/** Read the profile claimed by this login; null when the user claimed nothing. */
export async function getClaimedConsultantProfileRecord(
  userId: string,
): Promise<ClaimedConsultantProfile | null> {
  const [row] = await db
    .select({
      id: candidate.id,
      fullName: candidate.fullName,
      title: candidate.title,
      skills: candidate.skills,
      location: candidate.location,
      workAuthorization: candidate.workAuthorization,
      experienceYears: candidate.experienceYears,
      rateUsd: candidate.rateUsd,
      availability: candidate.availability,
      workMode: candidate.workMode,
      email: candidate.email,
      phone: candidate.phone,
      linkedinUrl: candidate.linkedinUrl,
      relocateTo: candidate.relocateTo,
      anywhereUs: candidate.anywhereUs,
      remoteOnly: candidate.remoteOnly,
      updatedAt: candidate.updatedAt,
    })
    .from(candidate)
    .where(eq(candidate.claimedById, userId))
    .limit(1)
  if (!row) return null
  return { ...row, updatedAt: row.updatedAt.toISOString() }
}

/** What a claimed consultant may change on their own profile. */
export type ClaimedProfileInput = {
  title: string
  skills: string[]
  location: string | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: Availability
  workMode: 'onsite' | 'remote' | 'hybrid' | null
  phone: string | null
  linkedinUrl: string | null
}

/**
 * Update the candidate row claimed by this login. Authorized only by the
 * claimedById link (no team membership by design); the caller's profile
 * record decides whether the account is claimed. Returns false when no
 * candidate is claimed by this user.
 */
export async function updateClaimedConsultantProfileRecord(
  userId: string,
  input: ClaimedProfileInput,
): Promise<boolean> {
  const now = new Date()
  const [row] = await db
    .update(candidate)
    .set({
      title: input.title,
      skills: input.skills,
      location: input.location,
      workAuthorization: input.workAuthorization,
      workAuthorizationConfirmedAt: now,
      experienceYears: input.experienceYears,
      rateUsd: input.rateUsd,
      rateConfirmedAt: now,
      availability: input.availability,
      availabilityConfirmedAt: now,
      workMode: input.workMode,
      phone: input.phone,
      linkedinUrl: input.linkedinUrl,
      updatedAt: now,
    })
    .where(eq(candidate.claimedById, userId))
    .returning({ id: candidate.id })
  return Boolean(row)
}

export async function deleteCandidateRecord(scope: TeamScope, id: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .delete(candidate)
      .where(and(eq(candidate.id, id), eq(candidate.teamId, scope.teamId)))
      .returning({ id: candidate.id })
    if (!row) return null

    await appendEvent(
      scope,
      consultantDeleted({ candidateId: row.id }),
      tx,
    )

    return row
  })
}

/** The seven stable payload keys for an immutable consultantVersion row. */
export function buildConsultantVersionPayload(
  input: ConsultantVersionInput,
): ConsultantVersionPayload {
  return {
    skills: input.skills ?? [],
    location: input.location || null,
    workAuthorization: input.workAuthorization || null,
    experience: input.experience ?? null,
    availability: input.availability ?? 'available',
    rate: input.rate ?? null,
    resumeText: input.resumeText,
  }
}

/**
 * Create the identity row, version 1 and its activity event atomically. If any insert
 * fails, none of them survive. Every id and owner comes from the server-side scope.
 */
export async function createVersionedConsultantRecord(
  scope: TeamScope,
  input: ConsultantVersionInput,
) {
  if (!input.source?.trim()) throw new Error('Consultant source is required')
  if (!input.resumeText) throw new Error('Resume text is required')
  const linkedinUrl = normalizeLinkedinOrThrow(input.linkedinUrl)
  // Dedup-safe create: an existing team profile matched by resume/linkedin/
  // email/phone gets a new version appended instead of a second identity row.
  const resolution = await resolveConsultantIdentityRecord(scope, {
    linkedin: linkedinUrl,
    email: input.email,
    phone: input.phone,
    resumeText: input.resumeText,
  })
  if (!resolution.matched) return insertVersionedConsultantRecord(scope, input)
  const distinctIds = [...new Set(resolution.matches.map((match) => match.candidateId))]
  if (distinctIds.length > 1) throw ambiguousIdentityError(distinctIds)
  const result = await upsertVersionedConsultantRecord(scope, input)
  return result.candidate
}

async function insertVersionedConsultantRecord(
  scope: TeamScope,
  input: ConsultantVersionInput,
) {
  const linkedinUrl = normalizeLinkedinOrThrow(input.linkedinUrl)
  return db.transaction(async (tx) => {
    const [benchRow] = await tx
      .select({ id: bench.id })
      .from(bench)
      .where(and(eq(bench.id, input.benchId), eq(bench.teamId, scope.teamId)))
    if (!benchRow) throw new Error('Table not found for this team')

    const resumeSha256 = await sha256Hex(input.resumeText)
    const identityKey = primaryIdentityKey({
      resumeSha256,
      linkedin: linkedinUrl,
      email: input.email,
      phone: input.phone,
    })
    const id = crypto.randomUUID()

    const [row] = await tx
      .insert(candidate)
      .values({
        id,
        teamId: scope.teamId,
        benchId: input.benchId,
        createdById: scope.userId,
        assignedToId: scope.userId,
        ...nameColumns(input),
        title: input.title,
        skills: input.skills ?? [],
        location: input.location || null,
        workAuthorization: input.workAuthorization || null,
        relocateTo: input.relocateTo ?? [],
        anywhereUs: input.anywhereUs ?? false,
        remoteOnly: input.remoteOnly ?? false,
        interviewRemoteOk: input.interviewRemoteOk ?? null,
        interviewOnsiteOk: input.interviewOnsiteOk ?? null,
        experienceYears: input.experience ?? null,
        rateUsd: input.rate ?? null,
        availability: input.availability ?? 'available',
        identityKey,
        linkedinUrl,
        email: normalizeEmailOrNull(input.email),
        phone: normalizePhoneOrNull(input.phone),
        source: input.source,
        version: 1,
      })
      .returning()

    await tx.insert(consultantVersion).values({
      id: crypto.randomUUID(),
      candidateId: id,
      version: 1,
      source: input.source,
      payload: buildConsultantVersionPayload(input),
      resumeSha256,
      createdById: scope.userId,
      teamId: scope.teamId,
    })

    await appendEvent(
      scope,
      consultantCreated({ candidateId: id, fullName: input.fullName, source: input.source, resumeSha256 }),
      tx,
    )

    await appendActivity(
      scope,
      {
        candidateId: id,
        kind: 'consultant.created',
        summary: `Created consultant ${input.fullName}`,
        metadata: { version: 1, source: input.source },
      },
      tx,
    )

    return row
  })
}

/** Read one consultant only when it belongs to the caller's team. */
export async function getVersionedConsultantRecord(scope: TeamScope, id: string) {
  const [row] = await db
    .select()
    .from(candidate)
    .where(and(eq(candidate.id, id), eq(candidate.teamId, scope.teamId)))
    .limit(1)
  if (!row) throw new Error('Consultant not found for this team')
  return row
}

/** Immutable snapshots, newest first. The team check happens on the identity row. */
export async function listConsultantVersionRecords(scope: TeamScope, candidateId: string) {
  await getVersionedConsultantRecord(scope, candidateId)
  return db
    .select()
    .from(consultantVersion)
    .where(
      and(
        eq(consultantVersion.candidateId, candidateId),
        eq(consultantVersion.teamId, scope.teamId),
      ),
    )
    .orderBy(desc(consultantVersion.version))
}

/**
 * Weak duplicate warning across the whole team (profile identity is per-team,
 * not per-bench, so the benchId argument is kept only for caller compatibility).
 * Matches are by name, or by canonical LinkedIn URL when one is supplied; a
 * match here is a warning to look closer, never proof of identity.
 */
export async function findCandidateDuplicates(
  scope: TeamScope,
  _benchId: string,
  fullName: string,
  linkedinUrl?: string | null,
) {
  const name = fullName.trim().toLowerCase()
  const linkedin = linkedinUrl === undefined ? null : normalizeLinkedinOrThrow(linkedinUrl)
  if (!name && !linkedin) return []

  const identityMatch = or(
    name ? sql`lower(trim(${candidate.fullName})) = ${name}` : undefined,
    linkedin ? eq(candidate.linkedinUrl, linkedin) : undefined,
  )

  return db
    .select({
      id: candidate.id,
      benchId: candidate.benchId,
      fullName: candidate.fullName,
      title: candidate.title,
      location: candidate.location,
      linkedinUrl: candidate.linkedinUrl,
    })
    .from(candidate)
    .where(and(eq(candidate.teamId, scope.teamId), identityMatch))
    .limit(5)
}

export type ConsultantIdentityInput = {
  email?: string | null
  phone?: string | null
  linkedin?: string | null
  resumeText?: string
  resumeSha256?: string | null
}

export type ConsultantIdentityMatch = {
  candidateId: string
  fullName: string
  title: string
  matchedBy: string[]
}

export type ConsultantIdentityResolution = {
  matched: boolean
  matches: ConsultantIdentityMatch[]
  resumeSha256: string | null
  keys: string[]
}

function keyLabel(identityKey: string): string {
  return identityKey.split(':')[0] ?? identityKey
}

/**
 * Resolve a consultant inside the caller's team by resume hash, LinkedIn, email, or phone.
 * Keys are compared only inside the team; a foreign team's profile never matches
 * and is never revealed. Name alone is not an identity key.
 */
export async function resolveConsultantIdentityRecord(
  scope: TeamScope,
  input: ConsultantIdentityInput,
): Promise<ConsultantIdentityResolution> {
  const resumeSha256 = input.resumeText
    ? await sha256Hex(input.resumeText)
    : (input.resumeSha256?.trim().toLowerCase() || null)
  const linkedin = normalizeLinkedinOrThrow(input.linkedin)
  const keys = identityKeys({ email: input.email, phone: input.phone, linkedin, resumeSha256 })
  if (keys.length === 0) return { matched: false, matches: [], resumeSha256, keys }

  const byCandidate = new Map<string, ConsultantIdentityMatch>()
  const addMatch = (candidateId: string, fullName: string, title: string, label: string) => {
    const existing = byCandidate.get(candidateId)
    if (existing) {
      if (!existing.matchedBy.includes(label)) existing.matchedBy.push(label)
      return
    }
    byCandidate.set(candidateId, { candidateId, fullName, title, matchedBy: [label] })
  }

  const byKey = await db
    .select({ id: candidate.id, fullName: candidate.fullName, title: candidate.title, identityKey: candidate.identityKey })
    .from(candidate)
    .where(and(eq(candidate.teamId, scope.teamId), inArray(candidate.identityKey, keys)))
  for (const row of byKey) {
    if (row.identityKey) addMatch(row.id, row.fullName, row.title, keyLabel(row.identityKey))
  }

  if (linkedin) {
    const rows = await db
      .select({ id: candidate.id, fullName: candidate.fullName, title: candidate.title })
      .from(candidate)
      .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.linkedinUrl, linkedin)))
    for (const row of rows) addMatch(row.id, row.fullName, row.title, 'linkedin')
  }

  // Stored contact columns also resolve when they are not the primary identity
  // key (e.g. a row identified by resume/LinkedIn later gained an email).
  const emailKey = normalizeEmail(input.email)
  if (emailKey) {
    const rows = await db
      .select({ id: candidate.id, fullName: candidate.fullName, title: candidate.title })
      .from(candidate)
      .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.email, emailKey)))
    for (const row of rows) addMatch(row.id, row.fullName, row.title, 'email')
  }

  const phoneKey = normalizePhoneOrNull(input.phone)
  if (phoneKey) {
    const rows = await db
      .select({ id: candidate.id, fullName: candidate.fullName, title: candidate.title })
      .from(candidate)
      .where(and(eq(candidate.teamId, scope.teamId), eq(candidate.phone, phoneKey)))
    for (const row of rows) addMatch(row.id, row.fullName, row.title, 'phone')
  }

  if (resumeSha256) {
    const versionRows = await db
      .select({ candidateId: consultantVersion.candidateId })
      .from(consultantVersion)
      .where(and(eq(consultantVersion.teamId, scope.teamId), eq(consultantVersion.resumeSha256, resumeSha256)))
    const ids = [...new Set(versionRows.map((row) => row.candidateId))].filter((id) => !byCandidate.has(id))
    if (ids.length > 0) {
      const rows = await db
        .select({ id: candidate.id, fullName: candidate.fullName, title: candidate.title })
        .from(candidate)
        .where(and(eq(candidate.teamId, scope.teamId), inArray(candidate.id, ids)))
      for (const row of rows) addMatch(row.id, row.fullName, row.title, 'resume')
    }
  }

  const matches = [...byCandidate.values()]
  return { matched: matches.length > 0, matches, resumeSha256, keys }
}

export type UpsertVersionedConsultantInput = ConsultantVersionInput & {
  email?: string | null
  phone?: string | null
  linkedinUrl?: string | null
}

export type UpsertVersionedConsultantResult = {
  candidate: CandidateRow
  version: number
  created: boolean
  alreadyCurrent: boolean
  matchedBy: string[]
}

/**
 * Idempotent consultant intake: the same resume (or email/phone identity key)
 * appends a new immutable version to the existing profile instead of creating a
 * duplicate consultant. Ambiguous keys matching two different profiles fail
 * loudly rather than guessing. Team and actor always come from the scope.
 */
export async function upsertVersionedConsultantRecord(
  scope: TeamScope,
  input: UpsertVersionedConsultantInput,
): Promise<UpsertVersionedConsultantResult> {
  if (!input.source?.trim()) throw new Error('Consultant source is required')
  if (!input.resumeText) throw new Error('Resume text is required')
  const { email, phone, linkedinUrl: rawLinkedinUrl, ...versionInput } = input
  const linkedinUrl = normalizeLinkedinOrThrow(rawLinkedinUrl)
  const normalizedEmail = normalizeEmailOrNull(email)
  const normalizedPhone = normalizePhoneOrNull(phone)
  const resolution = await resolveConsultantIdentityRecord(scope, {
    email,
    phone,
    linkedin: linkedinUrl,
    resumeText: input.resumeText,
  })

  if (!resolution.matched) {
    const candidate = await insertVersionedConsultantRecord(scope, input)
    return { candidate, version: 1, created: true, alreadyCurrent: false, matchedBy: [] }
  }

  const distinctIds = [...new Set(resolution.matches.map((match) => match.candidateId))]
  if (distinctIds.length > 1) throw ambiguousIdentityError(distinctIds)

  const candidateId = distinctIds[0] as string
  const matchedBy = resolution.matches[0]?.matchedBy ?? []
  const resumeSha256 = resolution.resumeSha256 as string

  return db.transaction(async (tx) => {
    const [benchRow] = await tx
      .select({ id: bench.id })
      .from(bench)
      .where(and(eq(bench.id, input.benchId), eq(bench.teamId, scope.teamId)))
    if (!benchRow) throw new Error('Table not found for this team')

    const [existing] = await tx
      .select()
      .from(candidate)
      .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
      .limit(1)
    if (!existing) throw new Error('Consultant not found for this team')

    const [latest] = await tx
      .select()
      .from(consultantVersion)
      .where(and(eq(consultantVersion.candidateId, candidateId), eq(consultantVersion.teamId, scope.teamId)))
      .orderBy(desc(consultantVersion.version))
      .limit(1)

    if (latest && latest.resumeSha256 === resumeSha256) {
      // Same resume is already current; only backfill missing contact signals.
      const fill: Partial<typeof candidate.$inferInsert> = {}
      if (!existing.linkedinUrl && linkedinUrl) fill.linkedinUrl = linkedinUrl
      if (!existing.email && normalizedEmail) fill.email = normalizedEmail
      if (!existing.phone && normalizedPhone) fill.phone = normalizedPhone
      if (Object.keys(fill).length > 0) {
        const [filled] = await tx
          .update(candidate)
          .set({ ...fill, updatedAt: new Date() })
          .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
          .returning()
        return { candidate: filled ?? existing, version: latest.version, created: false, alreadyCurrent: true, matchedBy }
      }
      return { candidate: existing, version: latest.version, created: false, alreadyCurrent: true, matchedBy }
    }

    const nextVersion = (latest?.version ?? existing.version ?? 0) + 1
    const versionId = crypto.randomUUID()
    await tx.insert(consultantVersion).values({
      id: versionId,
      candidateId,
      version: nextVersion,
      source: input.source,
      payload: buildConsultantVersionPayload(versionInput),
      resumeSha256,
      createdById: scope.userId,
      teamId: scope.teamId,
    })

    const [updated] = await tx
      .update(candidate)
      .set({
        ...nameColumns(input),
        title: input.title,
        skills: input.skills ?? [],
        location: input.location || null,
        workAuthorization: input.workAuthorization || null,
        experienceYears: input.experience ?? null,
        rateUsd: input.rate ?? null,
        availability: input.availability ?? 'available',
        relocateTo: input.relocateTo ?? existing.relocateTo,
        anywhereUs: input.anywhereUs ?? existing.anywhereUs,
        remoteOnly: input.remoteOnly ?? existing.remoteOnly,
        interviewRemoteOk: input.interviewRemoteOk ?? existing.interviewRemoteOk,
        interviewOnsiteOk: input.interviewOnsiteOk ?? existing.interviewOnsiteOk,
        // LinkedIn is filled only when empty: a different URL never silently overwrites.
        linkedinUrl: existing.linkedinUrl || linkedinUrl || null,
        // Email/phone likewise fill-if-empty on a versioned match; never overwrite.
        email: existing.email || normalizedEmail || null,
        phone: existing.phone || normalizedPhone || null,
        identityKey: existing.identityKey ?? primaryIdentityKey({ resumeSha256, linkedin: linkedinUrl, email, phone }),
        source: input.source,
        version: nextVersion,
        updatedAt: new Date(),
      })
      .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
      .returning()
    if (!updated) throw new Error('Consultant not found for this team')

    await appendEvent(
      scope,
      consultantVersioned({ candidateId, versionId, version: nextVersion, source: input.source, resumeSha256, matchedBy }),
      tx,
    )

    await appendActivity(
      scope,
      {
        candidateId,
        kind: 'consultant.versioned',
        summary: 'Added resume v' + nextVersion + ' for ' + input.fullName,
        metadata: { version: nextVersion, source: input.source, matchedBy: matchedBy.join(',') },
      },
      tx,
    )

    return { candidate: updated, version: nextVersion, created: false, alreadyCurrent: false, matchedBy }
  })
}

export type CandidateKeywordCounts = {
  candidateId: string
  counts: KeywordCount[]
  total: number
  hasResumeText: boolean
}

/**
 * Count keyword occurrences in a consultant's stored resume text plus profile
 * fields. Team-scoped read: the candidate must belong to the caller's team.
 * Only counts are returned — resume text and contact details never leave the server.
 */
export async function countCandidateKeywordsRecord(
  scope: TeamScope,
  candidateId: string,
  keywords: string[],
): Promise<CandidateKeywordCounts> {
  const [row] = await db
    .select({
      fullName: candidate.fullName,
      title: candidate.title,
      skills: candidate.skills,
      location: candidate.location,
      workAuthorization: candidate.workAuthorization,
      notes: candidate.notes,
      customFields: candidate.customFields,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), eq(candidate.teamId, scope.teamId)))
  if (!row) throw new Error('Candidate not found for this team')

  const [version] = await db
    .select({ payload: consultantVersion.payload })
    .from(consultantVersion)
    .where(
      and(
        eq(consultantVersion.candidateId, candidateId),
        eq(consultantVersion.teamId, scope.teamId),
      ),
    )
    .orderBy(desc(consultantVersion.version))
    .limit(1)

  const resumeText = version?.payload?.resumeText ?? null
  const text = buildCandidateKeywordText({ ...row, resumeText })
  const counts = countKeywords(text, keywords)
  return {
    candidateId,
    counts,
    total: counts.reduce((sum, c) => sum + c.count, 0),
    hasResumeText: Boolean(resumeText && resumeText.trim()),
  }
}
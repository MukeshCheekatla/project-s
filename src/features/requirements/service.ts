import {and, desc, eq, ilike, inArray, ne, sql} from 'drizzle-orm'
import { db } from '../../db'
import {
  client,
  requirement,
  requirementVersion,
  teamMember,
  user,
  type RequirementVersionPayload,
} from '../../db/schema'
import { escapeLike } from '../../lib/like'
import { appendActivity } from '../activity/server'
import { appendEvent } from '../provenance/server'
import {
  clientCreated,
  requirementCreated,
  requirementStatusChanged,
  requirementUpdated,
} from '../provenance'
import type { TeamScope } from '../teams/server'

export type RequirementStatus = 'open' | 'closed' | 'expired'

export type RequirementFilters = {
  q: string
  status: RequirementStatus | 'all'
}

export type RequirementInput = {
  title: string
  clientId: string
  /** REA source. Always required; supplied by the caller, never by a forged id field. */
  source: string
  skills?: string[]
  location?: string
  workAuthorization?: string
  rateUsd?: number
  expiresAt?: Date
  notes?: string
  employmentType?: 'c2c' | 'w2' | 'c2h' | 'fulltime'
  workMode?: 'onsite' | 'remote' | 'hybrid'
  description?: string
  experienceMin?: number
  experienceMax?: number
  recruiterEmail?: string
  isPublic?: boolean
  publishedAt?: Date
  slug?: string
  status?: RequirementStatus
  /** REA fields that the legacy table has no column for; stored in the version payload. */
  keyRequirements?: string[]
  city?: string
  state?: string
  ts?: string
  workPref?: string
  contract?: string
}

export type RequirementPatch = Partial<RequirementInput>

export type ClientInput = {
  name: string
  kind: 'client' | 'vendor' | 'both'
  location?: string
  notes?: string
}

function experienceText(min?: number, max?: number): string | null {
  if (min != null && max != null) return `${min}-${max}`
  if (min != null) return `${min}+`
  if (max != null) return `<= ${max}`
  return null
}

/** The 14 REA fields, in snake_case, for an immutable requirementVersion payload. */
export function buildRequirementPayload(input: RequirementInput): RequirementVersionPayload {
  return {
    title: input.title,
    desc: input.description ?? null,
    key_requirements: input.keyRequirements ?? [],
    loc: input.location ?? null,
    city: input.city ?? null,
    state: input.state ?? null,
    exp: experienceText(input.experienceMin, input.experienceMax),
    visas: input.workAuthorization ?? null,
    work_pref: input.workPref ?? input.workMode ?? null,
    rate: input.rateUsd ?? null,
    contract: input.contract ?? input.employmentType ?? null,
    status: input.status ?? 'open',
    ts: input.ts ?? null,
    source: input.source,
  }
}

const JOB_SLUG_MAX_LENGTH = 60

function slugifyRaw(value: string): string {
  const ascii = [...value.normalize('NFKD')]
    .filter((char) => (char.codePointAt(0) ?? 0) <= 0x7f)
    .join('')
  const slug = ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
  if (slug.length <= JOB_SLUG_MAX_LENGTH) return slug
  const cut = slug.slice(0, JOB_SLUG_MAX_LENGTH)
  const lastHyphen = cut.lastIndexOf('-')
  return (lastHyphen > 0 ? cut.slice(0, lastHyphen) : cut).replace(/-+$/, '')
}

/** URL-safe job slug from a title: ascii, lowercase, hyphenated, capped at 60 chars. */
export function slugifyJobTitle(title: string): string {
  return slugifyRaw(title) || 'job'
}

/**
 * Public job URLs (/jobs/<slug>) are global, so slugs must be unique across
 * every team, not just within one. Suffixes -2, -3, ... until one is free.
 */
async function uniqueJobSlug(base: string, excludeId?: string): Promise<string> {
  const taken = async (candidate: string) => {
    const conditions = [eq(requirement.slug, candidate)]
    if (excludeId) conditions.push(ne(requirement.id, excludeId))
    const [row] = await db
      .select({ id: requirement.id })
      .from(requirement)
      .where(and(...conditions))
      .limit(1)
    return !!row
  }

  let candidate = base
  for (let suffix = 2; suffix <= 50; suffix++) {
    if (!(await taken(candidate))) return candidate
    candidate = base + '-' + suffix
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const fallback = base + '-' + crypto.randomUUID().slice(0, 6)
    if (!(await taken(fallback))) return fallback
  }
  return base + '-' + crypto.randomUUID().slice(0, 8)
}

export async function listClientRecords(scope: TeamScope) {
  return db
    .select()
    .from(client)
    .where(eq(client.teamId, scope.teamId))
    .orderBy(desc(client.createdAt))
    .limit(200)
}

export async function createClientRecord(scope: TeamScope, input: ClientInput) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(client)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        createdById: scope.userId,
        ...input,
        location: input.location || null,
        notes: input.notes || null,
      })
      .onConflictDoNothing()
      .returning()

    if (row) {
      await appendEvent(
        scope,
        clientCreated({ clientId: row.id, name: row.name, kind: row.kind }),
        tx,
      )
      return row
    }

    const [existing] = await tx
      .select()
      .from(client)
      .where(and(eq(client.teamId, scope.teamId), eq(client.name, input.name)))
    if (!existing) throw new Error('Could not create client')
    return existing
  })
}

function requirementListConditions(
  scope: TeamScope,
  filters: RequirementFilters,
  opts?: { status?: RequirementFilters['status']; publicOnly?: boolean },
) {
  const conditions = [eq(requirement.teamId, scope.teamId)]

  if (filters.q) {
    const term = '%' + escapeLike(filters.q) + '%'
    const match = ilike(requirement.title, term)
    if (match) conditions.push(match)
  }

  const status = opts?.status ?? filters.status
  if (status !== 'all') {
    conditions.push(eq(requirement.status, status))
  }
  if (opts?.publicOnly) conditions.push(eq(requirement.isPublic, true))

  return conditions
}

export async function listRequirementRecords(scope: TeamScope, filters: RequirementFilters) {
  return db
    .select()
    .from(requirement)
    .where(and(...requirementListConditions(scope, filters)))
    .orderBy(desc(requirement.createdAt))
    .limit(200)
}

export async function listRequirementRecordsPage(
  scope: TeamScope,
  filters: RequirementFilters,
  page: number,
  pageSize: number,
) {
  const conditions = requirementListConditions(scope, filters)
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(requirement)
    .where(and(...conditions))
  const total = Number(countRow?.value ?? 0)

  const countStatus = async (status: RequirementFilters['status'], publicOnly = false) => {
    const [row] = await db
      .select({ value: sql<number>`count(*)` })
      .from(requirement)
      .where(and(...requirementListConditions(scope, filters, { status, publicOnly })))
    return Number(row?.value ?? 0)
  }
  const [openTotal, closedTotal, expiredTotal, publicTotal] = await Promise.all([
    countStatus('open'),
    countStatus('closed'),
    countStatus('expired'),
    countStatus(filters.status, true),
  ])

  const items = await db
    .select()
    .from(requirement)
    .where(and(...conditions))
    .orderBy(desc(requirement.createdAt), desc(requirement.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)

  return {
    items,
    total,
    openTotal,
    closedTotal,
    expiredTotal,
    publicTotal,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

/** Read one requirement only when it belongs to the caller's team. */
export async function getRequirementRecord(scope: TeamScope, id: string) {
  const [row] = await db
    .select()
    .from(requirement)
    .where(and(eq(requirement.id, id), eq(requirement.teamId, scope.teamId)))
    .limit(1)
  if (!row) throw new Error('Job not found for this team')
  return row
}

/** Immutable snapshots, newest first. The team check happens on the identity row. */
export async function listRequirementVersionRecords(scope: TeamScope, requirementId: string) {
  await getRequirementRecord(scope, requirementId)
  return db
    .select()
    .from(requirementVersion)
    .where(
      and(
        eq(requirementVersion.requirementId, requirementId),
        eq(requirementVersion.teamId, scope.teamId),
      ),
    )
    .orderBy(desc(requirementVersion.version))
}

/**
 * recruiterEmail is published on public jobs, so it must not name a real
 * platform user from another company (e.g. a departed colleague's personal
 * account): if any user row matches the normalized address, every matching
 * user must be a current member of this team, else this throws. Addresses
 * with no user row (desk/team mailboxes such as bench@company.com) are
 * allowed. Returns the normalized (trimmed, lower-cased) address.
 */
async function assertRecruiterEmailAllowed(scope: TeamScope, recruiterEmail: string): Promise<string> {
  const normalized = recruiterEmail.trim().toLowerCase()
  if (!normalized) return normalized

  const matchingUsers = await db
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(trim(${user.email})) = ${normalized}`)
  if (matchingUsers.length === 0) return normalized

  const members = await db
    .select({ userId: teamMember.userId })
    .from(teamMember)
    .where(
      and(
        eq(teamMember.teamId, scope.teamId),
        inArray(teamMember.userId, matchingUsers.map((matching) => matching.id)),
      ),
    )
  if (members.length !== matchingUsers.length) {
    throw new Error('Recruiter email must belong to a current member of this company')
  }
  return normalized
}

/**
 * Create the identity row, version 1 and its activity event atomically. If any insert
 * fails, none of them survive. Every id and owner comes from the server-side scope.
 */
export async function createRequirementRecord(scope: TeamScope, input: RequirementInput) {
  return db.transaction(async (tx) => {
    const [clientRow] = await tx
      .select({ id: client.id })
      .from(client)
      .where(and(eq(client.id, input.clientId), eq(client.teamId, scope.teamId)))

    if (!clientRow) {
      throw new Error('Client not found for this team')
    }

    // A public requirement needs a usable contact even when the caller omits
    // one. The creator's email is the default; teamId and ownerId still come
    // from the session scope and never from client input.
    const [poster] = await tx
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, scope.userId))
      .limit(1)

    // A caller-supplied address must not name a non-member user (see
    // assertRecruiterEmailAllowed); the poster-email default below is only
    // for omitted/null, preserving the existing `?? poster` semantics where
    // a provided empty string stays empty rather than defaulting.
    let recruiterEmail: string | null
    if (input.recruiterEmail != null && input.recruiterEmail.trim() !== '') {
      recruiterEmail = await assertRecruiterEmailAllowed(scope, input.recruiterEmail)
    } else if (input.recruiterEmail != null) {
      recruiterEmail = ''
    } else {
      recruiterEmail = poster?.email ?? null
    }

    const id = crypto.randomUUID()
    const slug = await uniqueJobSlug(
      (input.slug ? slugifyRaw(input.slug) : '') || slugifyJobTitle(input.title),
      id,
    )
    const [row] = await tx
      .insert(requirement)
      .values({
        id,
        teamId: scope.teamId,
        createdById: scope.userId,
        title: input.title,
        clientId: input.clientId,
        skills: input.skills ?? [],
        location: input.location ?? null,
        workAuthorization: input.workAuthorization ?? null,
        rateUsd: input.rateUsd ?? null,
        status: input.status ?? 'open',
        expiresAt: input.expiresAt ?? null,
        notes: input.notes ?? null,
        employmentType: input.employmentType ?? 'c2c',
        workMode: input.workMode ?? null,
        description: input.description ?? null,
        experienceMin: input.experienceMin ?? null,
        experienceMax: input.experienceMax ?? null,
        recruiterEmail,
        isPublic: input.isPublic ?? false,
        // Publishing without a timestamp still sorts as published. The server
        // owns the clock; callers may pass an explicit business date.
        publishedAt: input.publishedAt ?? (input.isPublic ? new Date() : null),
        slug,
        source: input.source ?? null,
        version: 1,
      })
      .returning()

    await tx.insert(requirementVersion).values({
      id: crypto.randomUUID(),
      requirementId: id,
      version: 1,
      source: input.source,
      payload: buildRequirementPayload(input),
      createdById: scope.userId,
      teamId: scope.teamId,
    })

    await appendEvent(
      scope,
      requirementCreated({ requirementId: id, title: input.title, source: input.source }),
      tx,
    )

    await appendActivity(
      scope,
      {
        requirementId: id,
        kind: 'requirement.created',
        summary: `Created requirement ${input.title}`,
        metadata: { version: 1, source: input.source ?? null },
      },
      tx,
    )

    return row
  })
}

/**
 * Edit a requirement by writing version N+1. The identity row points at the new
 * version; no previous version is mutated. A concurrent edit that loses the
 * version race is refused rather than silently overwriting.
 */
export async function updateRequirementRecord(
  scope: TeamScope,
  id: string,
  patch: RequirementPatch,
) {
  if (Object.values(patch).every((value) => value === undefined)) {
    throw new Error('Provide at least one field to update')
  }

  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(requirement)
      .where(and(eq(requirement.id, id), eq(requirement.teamId, scope.teamId)))
      .limit(1)
    if (!current) throw new Error('Job not found for this team')

    if (patch.clientId) {
      const [clientRow] = await tx
        .select({ id: client.id })
        .from(client)
        .where(and(eq(client.id, patch.clientId), eq(client.teamId, scope.teamId)))
      if (!clientRow) throw new Error('Client not found for this team')
    }

    // Only a patch that actually sets recruiterEmail is validated: undefined
    // keeps the current value, and clearing with ''/null skips the lookup
    // (existing clear semantics: '' stores '', null stores null below).
    const rawRecruiterEmail = patch.recruiterEmail as string | null | undefined
    let validatedRecruiterEmail: string | null | undefined
    if (rawRecruiterEmail !== undefined) {
      validatedRecruiterEmail =
        rawRecruiterEmail != null && rawRecruiterEmail.trim() !== ''
          ? await assertRecruiterEmailAllowed(scope, rawRecruiterEmail)
          : rawRecruiterEmail != null
            ? ''
            : null
    }

    const [latest] = await tx
      .select({ payload: requirementVersion.payload })
      .from(requirementVersion)
      .where(eq(requirementVersion.requirementId, id))
      .orderBy(desc(requirementVersion.version))
      .limit(1)

    const merged: RequirementInput = {
      title: current.title,
      clientId: current.clientId,
      source: current.source ?? 'manual',
      skills: current.skills,
      location: current.location ?? undefined,
      workAuthorization: current.workAuthorization ?? undefined,
      rateUsd: current.rateUsd ?? undefined,
      expiresAt: current.expiresAt ?? undefined,
      notes: current.notes ?? undefined,
      employmentType: current.employmentType,
      workMode: current.workMode ?? undefined,
      description: current.description ?? undefined,
      experienceMin: current.experienceMin ?? undefined,
      experienceMax: current.experienceMax ?? undefined,
      recruiterEmail: current.recruiterEmail ?? undefined,
      isPublic: current.isPublic,
      publishedAt: current.publishedAt ?? undefined,
      slug: current.slug ?? undefined,
      status: current.status,
      keyRequirements: latest?.payload.key_requirements ?? [],
      city: latest?.payload.city ?? undefined,
      state: latest?.payload.state ?? undefined,
      ts: latest?.payload.ts ?? undefined,
      workPref: latest?.payload.work_pref ?? undefined,
      contract: latest?.payload.contract ?? undefined,
    }

    const next: RequirementInput = { ...merged }
    for (const key of Object.keys(patch) as Array<keyof RequirementPatch>) {
      const value = patch[key]
      if (value !== undefined) Object.assign(next, { [key]: value })
    }
    if (validatedRecruiterEmail !== undefined) {
      // Normalized/validated value wins over the raw patch value; null
      // clears to a null column via the `?? null` on write below.
      next.recruiterEmail = validatedRecruiterEmail ?? undefined
    }

    const nextVersion = current.version + 1
    const publishedAt = next.isPublic
      ? (next.publishedAt ?? (current.isPublic ? current.publishedAt : new Date()))
      : null

    // Stable public URL: a published job keeps its slug across title edits.
    // An explicit slug always wins; an unpublished title edit regenerates.
    let slug = current.slug ?? null
    if (patch.slug !== undefined) {
      slug = await uniqueJobSlug(slugifyRaw(patch.slug) || slugifyJobTitle(next.title), id)
    } else if (!current.slug) {
      slug = await uniqueJobSlug(slugifyJobTitle(next.title), id)
    } else if (patch.title !== undefined && patch.title !== current.title && !current.isPublic) {
      slug = await uniqueJobSlug(slugifyJobTitle(patch.title), id)
    }
    next.slug = slug ?? undefined

    const [row] = await tx
      .update(requirement)
      .set({
        title: next.title,
        clientId: next.clientId,
        skills: next.skills ?? [],
        location: next.location ?? null,
        workAuthorization: next.workAuthorization ?? null,
        rateUsd: next.rateUsd ?? null,
        status: next.status ?? current.status,
        expiresAt: next.expiresAt ?? null,
        notes: next.notes ?? null,
        employmentType: next.employmentType ?? 'c2c',
        workMode: next.workMode ?? null,
        description: next.description ?? null,
        experienceMin: next.experienceMin ?? null,
        experienceMax: next.experienceMax ?? null,
        recruiterEmail: next.recruiterEmail ?? null,
        isPublic: next.isPublic ?? false,
        publishedAt,
        slug: next.slug ?? null,
        source: next.source,
        version: nextVersion,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(requirement.id, id),
          eq(requirement.teamId, scope.teamId),
          eq(requirement.version, current.version),
        ),
      )
      .returning()

    if (!row) throw new Error('Requirement changed during this edit; retry with fresh data')

    const [versionRow] = await tx
      .insert(requirementVersion)
      .values({
        id: crypto.randomUUID(),
        requirementId: id,
        version: nextVersion,
        source: next.source,
        payload: buildRequirementPayload(next),
        createdById: scope.userId,
        teamId: scope.teamId,
      })
      .returning()

    const changed = Object.entries(patch)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key)

    await appendEvent(
      scope,
      requirementUpdated({ requirementId: id, version: nextVersion, changed, source: next.source }),
      tx,
    )

    await appendActivity(
      scope,
      {
        requirementId: id,
        kind: 'requirement.updated',
        summary: `Updated requirement ${row.title}`,
        metadata: { version: nextVersion, changed },
      },
      tx,
    )

    return { requirement: row, version: versionRow }
  })
}

export async function closeRequirementRecord(
  scope: TeamScope,
  id: string,
  status: 'closed' | 'expired',
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(requirement)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(requirement.id, id), eq(requirement.teamId, scope.teamId)))
      .returning()

    if (!row) {
      throw new Error('Job not found for this team')
    }

    await appendEvent(
      scope,
      requirementStatusChanged({ requirementId: row.id, status, version: row.version }),
      tx,
    )

    return row
  })
}

import { desc, relations, sql } from 'drizzle-orm'

import { AVAILABILITY_VALUES } from '@/contracts/availability'
import { CONSENT_SCOPE_VALUES } from '@/contracts/consent-scope'
import { SUBMISSION_STATUS_VALUES } from '@/contracts/submission-status'
import {
  boolean,
  pgEnum,
  pgTable,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

export const availabilityEnum = pgEnum('availability', AVAILABILITY_VALUES)
export const clientKindEnum = pgEnum('client_kind', ['client', 'vendor', 'both'])
export const employmentTypeEnum = pgEnum('employment_type', ['c2c', 'w2', 'c2h', 'fulltime'])
export const requirementStatusEnum = pgEnum('requirement_status', ['open', 'closed', 'expired'])
export const consentScopeEnum = pgEnum('consent_scope', CONSENT_SCOPE_VALUES)
export const submissionStatusEnum = pgEnum('submission_status', SUBMISSION_STATUS_VALUES)
/**
 * A company is the tenant: every member shares one bench and one submission sheet.
 * owner: company creator, exactly one per company. admin: organizational control.
 * member: daily recruiting work. productRole (bsr/tr) is a person's DESK
 * inside the employer, not a product, account or subscription — null means
 * an employer member who works every desk.
 */
export const teamRoleEnum = pgEnum('team_role', ['owner', 'admin', 'member'])
/** Platform review state of a company. New companies start pending; legacy rows stay verified. */
export const teamStatusEnum = pgEnum('team_status', ['pending', 'verified', 'suspended'])
/** A verified company-domain signup waits here until owner/admin approves the join. */
export const joinRequestStatusEnum = pgEnum('join_request_status', ['pending', 'approved', 'rejected'])
export const platformAdminActionEnum = pgEnum('platform_admin_action', [
  'company_verified',
  'company_pending',
  'company_suspended',
  'job_hidden',
  'consultant_hidden',
])
export const reportStatusEnum = pgEnum('report_status', ['open', 'investigating', 'action_taken', 'dismissed', 'closed'])

/** The sheet's "Chain" column: direct client, client→implementation→vendor, client→prime vendor→vendor. */
export const vendorChainEnum = pgEnum('vendor_chain', [
  'direct_client',
  'client_imp_v',
  'client_pv_v',
  'other',
])
export const workModeEnum = pgEnum('work_mode', ['onsite', 'remote', 'hybrid'])
export const interviewRoundEnum = pgEnum('interview_round', [
  'screening',
  'l1',
  'l2',
  'l3',
  'f2f',
  'hr',
  'other',
])
export const interviewStatusEnum = pgEnum('interview_status', [
  'scheduled',
  'completed',
  'cleared',
  'rejected',
  'cancelled',
  'no_show',
  'pending_feedback',
])

export const productRoleEnum = pgEnum('product_role', ['bsr', 'tr'])

/** Lifecycle of an emailed team invitation. Expiry is lazy: a pending row past expiresAt reads as expired. */
export const invitationStatusEnum = pgEnum('invitation_status', [
  'pending',
  'accepted',
  'revoked',
  'expired',
])

/** Polar subscription lifecycle, mirrored from verified webhooks. */
export const billingStatusEnum = pgEnum('billing_status', [
  'incomplete',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'paused',
  'revoked',
])

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('emailVerified').notNull().default(false),
  image: text('image'),
  /** Legacy desk label: bsr/tr from an invite or old signup, else null (one-employer account, all desks). Scopes the first MCP token when set. */
  productRole: productRoleEnum('productRole'),
  /** Optional LinkedIn profile URL, collected when accepting an invite. */
  linkedin: text('linkedin'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expiresAt').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  ipAddress: text('ipAddress'),
  userAgent: text('userAgent'),
  userId: text('userId')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
})

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('accountId').notNull(),
  providerId: text('providerId').notNull(),
  userId: text('userId')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('accessToken'),
  refreshToken: text('refreshToken'),
  idToken: text('idToken'),
  accessTokenExpiresAt: timestamp('accessTokenExpiresAt'),
  refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expiresAt').notNull(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

/**
 * A team is the tenancy boundary. Every bench, consultant, requirement, consent,
 * submission and activity row belongs to exactly one team, and every member of
 * that team can read it. A solo recruiter gets a team of their own on first use.
 */
export const team = pgTable(
  'team',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** Company mailbox domain this tenant was created from. Informational only. */
    domain: text('domain'),
    /** Shared company profile. Both URLs are required before the workspace opens. */
    websiteUrl: text('websiteUrl'),
    linkedinUrl: text('linkedinUrl'),
    /** Platform review state. Pending companies have no workspace access until verified. */
    status: teamStatusEnum('status').notNull().default('verified'),
    /** SHA-256 of the team's secret inbound-email token (req-<token>@<inbound domain>). The raw token is shown only when a team admin rotates it; mail to the address auto-creates a (private) requirement for this team. */
    inboundEmailTokenHash: text('inboundEmailTokenHash'),
    createdById: text('createdById')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [index('team_created_by_idx').on(table.createdById)],
)

export const teamMember = pgTable(
  'teamMember',
  {
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: teamRoleEnum('role').notNull().default('member'),
    /** The team this member is currently working in. */
    isDefault: boolean('isDefault').notNull().default(false),
    joinedAt: timestamp('joinedAt').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.userId] }),
    index('team_member_user_idx').on(table.userId),
    uniqueIndex('team_member_default_unique')
      .on(table.userId)
      .where(sql`${table.isDefault} = true`),
  ],
)

/**
 * An additional email domain that resolves to a team. team.domain stays the
 * primary domain; aliases let later mailbox domains (acquired brands, region
 * domains) join the same workspace instead of fragmenting into a new team.
 * One domain resolves to at most one team (unique), as primary or alias.
 */
export const teamJoinRequest = pgTable(
  'teamJoinRequest',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: joinRequestStatusEnum('status').notNull().default('pending'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    decidedById: text('decidedById').references(() => user.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decidedAt'),
  },
  (table) => [
    index('team_join_request_team_idx').on(table.teamId),
    uniqueIndex('team_join_request_pending_unique')
      .on(table.teamId, table.userId)
      .where(sql`${table.status} = 'pending'`),
  ],
)

/** Platform-admin actions on companies and public content, append-only. */
export const platformAuditLog = pgTable(
  'platformAuditLog',
  {
    id: text('id').primaryKey(),
    actorId: text('actorId').references(() => user.id, { onDelete: 'set null' }),
    actorEmail: text('actorEmail').notNull(),
    action: platformAdminActionEnum('action').notNull(),
    targetType: text('targetType').notNull(),
    targetId: text('targetId').notNull(),
    targetLabel: text('targetLabel'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('platform_audit_log_created_idx').on(table.createdAt)],
)

export const teamDomain = pgTable(
  'teamDomain',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    /** Normalized (trimmed, lower-cased) before every write. */
    domain: text('domain').notNull().unique(),
    createdById: text('createdById').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('team_domain_team_idx').on(table.teamId)],
)

/**
 * A pending email invitation to join a team. Only the SHA-256 of the
 * single-use token is stored; the raw token exists only in the invite email.
 * The accept transaction copies teamId, productRole and role from this row,
 * so a client can never choose the team it joins.
 */
export const invitation = pgTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    /** Normalized (trimmed, lower-cased) before every write. */
    email: text('email').notNull(),
    /** The desk the inviter chose for this person: bench sales (bsr) or technical recruiting (tr). */
    productRole: productRoleEnum('productRole').notNull(),
    /** Membership role granted on join. Invitations always grant member (desk is not a security role). */
    role: teamRoleEnum('role').notNull().default('member'),
    /** SHA-256 hex of the single-use token. The raw token is never stored. */
    tokenHash: text('tokenHash').notNull(),
    /** The manager who sent it; drives "Invited by" in the pending list. */
    invitedById: text('invitedById')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: invitationStatusEnum('status').notNull().default('pending'),
    /** Set on create and on every resend. */
    expiresAt: timestamp('expiresAt').notNull(),
    acceptedAt: timestamp('acceptedAt'),
    acceptedById: text('acceptedById').references(() => user.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revokedAt'),
    /** Last mail attempt (create or resend). */
    lastSentAt: timestamp('lastSentAt').notNull().defaultNow(),
    resendCount: integer('resendCount').notNull().default(0),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('invitation_token_hash_unique').on(table.tokenHash),
    // One live invite per email per team; re-inviting after acceptance/revocation is allowed.
    uniqueIndex('invitation_team_email_pending_unique')
      .on(table.teamId, table.email)
      .where(sql`${table.status} = 'pending'`),
    index('invitation_team_status_idx').on(table.teamId, table.status),
  ],
)

export type BenchField = {
  key: string
  label: string
  type: 'text' | 'number' | 'dropdown'
  options: string[]
  hidden: boolean
}

/** A named table of consultants with its own columns. Shared by the whole team. */
export const bench = pgTable(
  'bench',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    /** Who created the table. Kept for audit; never used for access control. */
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    fields: jsonb('fields').$type<BenchField[]>().notNull().default([]),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('bench_team_name_unique').on(table.teamId, table.name),
    index('bench_team_idx').on(table.teamId),
  ],
)

/** Per-user UI preferences (legacy column layout). Not team-scoped. */
export const workspace = pgTable('workspace', {
  ownerId: text('ownerId')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  candidateFields: jsonb('candidateFields')
    .$type<Array<{ key: string; label: string; type: 'text' | 'number' | 'dropdown'; options: string[]; hidden: boolean }>>()
    .notNull()
    .default([]),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

/** Import mappings stay personal: two recruiters can name the same column differently. */
export const importProfile = pgTable(
  'importProfile',
  {
    id: text('id').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    signature: text('signature').notNull(),
    mapping: jsonb('mapping').$type<Record<string, string>>().notNull().default({}),
    customNames: jsonb('customNames').$type<Record<string, string>>().notNull().default({}),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('import_profile_owner_signature_idx').on(table.ownerId, table.signature)],
)

export const candidate = pgTable(
  'candidate',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    benchId: text('benchId')
      .notNull()
      .references(() => bench.id, { onDelete: 'cascade' }),
    /** Who created the profile. Audit only; access is by team. */
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The recruiter who markets this consultant. Teammates see this on every row. */
    assignedToId: text('assignedToId').references(() => user.id, { onDelete: 'set null' }),
    fullName: text('fullName').notNull(),
    /** First/last name rule: split of fullName, kept in sync on every write. */
    firstName: text('firstName').notNull().default(''),
    lastName: text('lastName').notNull().default(''),
    title: text('title').notNull(),
    skills: jsonb('skills').$type<string[]>().notNull().default([]),
    location: text('location'),
    /** States (codes) the consultant explicitly opts to relocate to. Empty = not stated. */
    relocateTo: jsonb('relocateTo').$type<string[]>().notNull().default([]),
    /** Consultant can work onsite anywhere in the predefined US state list. */
    anywhereUs: boolean('anywhereUs').notNull().default(false),
    /** Consultant accepts remote work only (hybrid handling stays Unknown until founder evidence). */
    remoteOnly: boolean('remoteOnly').notNull().default(false),
    /** Interview willingness is its own axis, never derived from work location. Null = not stated. */
    interviewRemoteOk: boolean('interviewRemoteOk'),
    interviewOnsiteOk: boolean('interviewOnsiteOk'),
    workAuthorization: text('workAuthorization'),
    /** When work authorization was last confirmed; stale facts make eligibility Unknown (T1.4). */
    workAuthorizationConfirmedAt: timestamp('workAuthorizationConfirmedAt').notNull().defaultNow(),
    experienceYears: integer('experienceYears'),
    rateUsd: integer('rateUsd'),
    /** When the consultant rate was last confirmed; stale rates are never treated as eligible. */
    rateConfirmedAt: timestamp('rateConfirmedAt').notNull().defaultNow(),
    /** The staffing vendor that carries this consultant ("Company name" on the active bench list). */
    companyName: text('companyName'),
    workMode: workModeEnum('workMode'),
    availability: availabilityEnum('availability').notNull().default('available'),
    /** When availability was last confirmed; a 40-day-old value is Unknown, not eligible. */
    availabilityConfirmedAt: timestamp('availabilityConfirmedAt').notNull().defaultNow(),
    /** Opt-in public marketplace visibility: null = private, non-null = published at that time. New profiles stay null until published. */
    publicVisibleAt: timestamp('publicVisibleAt', { withTimezone: true }),
    notes: text('notes'),
    customFields: jsonb('customFields').$type<Record<string, string>>().notNull().default({}),
    /** Stable portable identity key from resume hash / LinkedIn / email / phone (backlog B1). */
    identityKey: text('identityKey'),
    /** Canonical consultant LinkedIn profile URL, private identity signal. Never published on the public profile. */
    linkedinUrl: text('linkedinUrl'),
    /** Private consultant contact email (trimmed, lowercased). Never published on the public profile. */
    email: text('email'),
    /** Private consultant contact phone (digits-normalized). Never published on the public profile. */
    phone: text('phone'),
    /** The consultant's own login once they claim this profile. No team membership is created. */
    claimedById: text('claimedById').references(() => user.id, { onDelete: 'set null' }),
    /** SHA-256 hex of the single-use claim token; the raw token only travels in the emailed link. */
    claimTokenHash: text('claimTokenHash'),
    /** Claim links live 72 hours; past this instant the stored hash is dead. */
    claimTokenExpiresAt: timestamp('claimTokenExpiresAt', { withTimezone: true }),
    /** REA source of the current record. Set by the server; never client supplied. */
    source: text('source'),
    /** Current version number; the matching immutable row lives in consultantVersion. */
    version: integer('version').notNull().default(1),
    /** Manual bench order. Lower comes first; new candidates go to the top. */
    position: integer('position').notNull().default(0),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    index('candidate_team_idx').on(table.teamId),
    index('candidate_bench_idx').on(table.benchId),
    index('candidate_team_availability_idx').on(table.teamId, table.availability),
    index('candidate_team_avail_updated_idx').on(table.teamId, table.availability, desc(table.updatedAt), desc(table.id)),
    index('candidate_assignee_idx').on(table.assignedToId),
    index('candidate_team_name_idx').on(table.teamId, table.fullName),
    index('candidate_team_identity_idx').on(table.teamId, table.identityKey),
    index('candidate_team_linkedin_idx').on(table.teamId, table.linkedinUrl),
    index('candidate_claim_token_idx').on(table.claimTokenHash),
    index('candidate_claimed_by_idx').on(table.claimedById),
  ],
)

/**
 * An immutable REA snapshot of a consultant. The identity row (candidate) points at the
 * current version number; old versions are never edited. The seven payload keys are
 * stable so Task 3 can read one version without joining anything else.
 */
export const consultantVersion = pgTable(
  'consultantVersion',
  {
    id: text('id').primaryKey(),
    candidateId: text('candidateId')
      .notNull()
      .references(() => candidate.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    source: text('source').notNull(),
    payload: jsonb('payload').$type<ConsultantVersionPayload>().notNull(),
    /** SHA-256 of the resume text in the payload; also the primary identity key source. */
    resumeSha256: text('resumeSha256').notNull(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('consultant_version_unique').on(table.candidateId, table.version),
    index('consultant_version_team_idx').on(table.teamId),
    // Identity resolution filters versions by team + resume hash on every upsert.
    index('consultant_version_team_resume_sha_idx').on(table.teamId, table.resumeSha256),
  ],
)

/** The seven versioned consultant fields, kept verbatim under their stable keys. */
export type ConsultantVersionPayload = {
  skills: string[]
  location: string | null
  workAuthorization: string | null
  experience: number | null
  availability: (typeof availabilityEnum.enumValues)[number]
  rate: number | null
  resumeText: string
}

export const client = pgTable(
  'client',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: clientKindEnum('kind').notNull(),
    location: text('location'),
    notes: text('notes'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('client_team_name_unique').on(table.teamId, table.name),
    index('client_team_idx').on(table.teamId),
  ],
)

export const requirement = pgTable(
  'requirement',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    clientId: text('clientId')
      .notNull()
      .references(() => client.id, { onDelete: 'cascade' }),
    skills: jsonb('skills').$type<string[]>().notNull().default([]),
    location: text('location'),
    workAuthorization: text('workAuthorization'),
    rateUsd: integer('rateUsd'),
    status: requirementStatusEnum('status').notNull().default('open'),
    expiresAt: timestamp('expiresAt'),
    notes: text('notes'),
    /** Public-facing fields: a requirement can be promoted into a searchable listing. */
    employmentType: employmentTypeEnum('employmentType').notNull().default('c2c'),
    workMode: workModeEnum('workMode'),
    description: text('description'),
    experienceMin: integer('experienceMin'),
    experienceMax: integer('experienceMax'),
    recruiterEmail: text('recruiterEmail'),
    isPublic: boolean('isPublic').notNull().default(false),
    publishedAt: timestamp('publishedAt'),
    slug: text('slug'),
    /** REA source of the current record. Set by the server; never client supplied. */
    source: text('source'),
    /** Current version number; the matching immutable row lives in requirementVersion. */
    version: integer('version').notNull().default(1),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    index('requirement_team_status_idx').on(table.teamId, table.status),
    index('requirement_team_created_idx').on(table.teamId, desc(table.createdAt), desc(table.id)),
    index('requirement_public_published_idx')
      .on(desc(table.publishedAt), desc(table.id))
      .where(sql`${table.isPublic} = true and ${table.status} = 'open'`),
    index('requirement_team_public_idx').on(table.teamId, table.isPublic, table.status, table.createdAt),
    index('requirement_team_work_mode_idx').on(table.teamId, table.workMode),
    index('requirement_team_employment_type_idx').on(table.teamId, table.employmentType),
    uniqueIndex('requirement_team_slug_unique').on(table.teamId, table.slug).where(sql`${table.slug} is not null`),
    // Email-ingest idempotency only: source is free-form provenance for
    // other flows (many rows legitimately share one source), so uniqueness
    // applies solely to the hashed email: dedupe keys.
    uniqueIndex('requirement_team_source_unique').on(table.teamId, table.source).where(sql`${table.source} like 'email:%'`),
  ],
)

/**
 * An immutable REA snapshot of a requirement. The identity row (requirement) points at the
 * current version number; old versions are never edited. Payload keys are the 14 REA field
 * names in snake_case, so a scorer can read one version without joining anything else.
 */
export const requirementVersion = pgTable(
  'requirementVersion',
  {
    id: text('id').primaryKey(),
    requirementId: text('requirementId')
      .notNull()
      .references(() => requirement.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    source: text('source').notNull(),
    payload: jsonb('payload').$type<RequirementVersionPayload>().notNull(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('requirement_version_unique').on(table.requirementId, table.version),
    index('requirement_version_team_idx').on(table.teamId),
  ],
)

/** The 14 fields observed in the REA, stored verbatim under their original names. */
export type RequirementVersionPayload = {
  title: string
  desc: string | null
  key_requirements: string[]
  loc: string | null
  city: string | null
  state: string | null
  exp: string | null
  visas: string | null
  work_pref: string | null
  rate: number | null
  contract: string | null
  status: 'open' | 'closed' | 'expired'
  ts: string | null
  source: string
}

export const consentEvent = pgTable(
  'consentEvent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    candidateId: text('candidateId')
      .notNull()
      .references(() => candidate.id, { onDelete: 'cascade' }),
    requirementId: text('requirementId').references(() => requirement.id, { onDelete: 'cascade' }),
    recipient: text('recipient').notNull(),
    rateUsd: integer('rateUsd'),
    validFrom: timestamp('validFrom').notNull(),
    validUntil: timestamp('validUntil'),
    /** Set when the authorization is withdrawn; history stays readable. */
    revokedAt: timestamp('revokedAt'),
    scope: consentScopeEnum('scope').notNull().default('representation'),
    note: text('note'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [index('consent_event_team_candidate_idx').on(table.teamId, table.candidateId)],
)

/**
 * One row of the shared submission sheet. Every column mirrors `Submissions sheet.xlsx`:
 * date, chain, candidate, technology, recruiter, vendor, implementation partner, client,
 * rate, location, feedback. Snapshot text (`candidateName`, `recruiterName`) keeps imported
 * history readable when a consultant or a recruiter is renamed or leaves the team.
 * Each submission is an event: the same consultant can be submitted to the same target twice.
 */
export const submission = pgTable(
  'submission',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    /** Who entered the row. Audit only. */
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The "Recruiter" column: the person credited with marketing this consultant. */
    recruiterId: text('recruiterId').references(() => user.id, { onDelete: 'set null' }),
    /** As written in the sheet; survives a recruiter leaving the team. */
    recruiterName: text('recruiterName'),
    /** Null for "outside submission" rows, where the consultant is not on our bench. */
    candidateId: text('candidateId').references(() => candidate.id, { onDelete: 'set null' }),
    candidateName: text('candidateName').notNull(),
    /** Optional: bench marketing often targets a vendor requirement we never logged. */
    requirementId: text('requirementId').references(() => requirement.id, { onDelete: 'set null' }),
    /** Optional: historical and imported rows have no consent record. */
    consentEventId: text('consentEventId').references(() => consentEvent.id, { onDelete: 'set null' }),
    /** The vendor company or client the profile went to. */
    recipient: text('recipient').notNull(),
    chain: vendorChainEnum('chain').notNull().default('client_imp_v'),
    technology: text('technology'),
    vendorCompany: text('vendorCompany'),
    implementationPartner: text('implementationPartner'),
    clientName: text('clientName'),
    rateUsd: integer('rateUsd'),
    /** Verbatim rate text: "$70/hr on C2C" keeps the contract type that the number loses. */
    rateNote: text('rateNote'),
    location: text('location'),
    status: submissionStatusEnum('status').notNull().default('submitted'),
    /** The sheet's "Feedback" column, verbatim. */
    feedback: text('feedback'),
    note: text('note'),
    customFields: jsonb('customFields').$type<Record<string, string>>().notNull().default({}),
    /**
     * Fingerprint of an imported sheet row. Re-uploading the same workbook skips rows
     * that are already here instead of duplicating the team's history.
     */
    importKey: text('importKey'),
    submittedAt: timestamp('submittedAt').notNull().defaultNow(),
    closedAt: timestamp('closedAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    index('submission_team_status_idx').on(table.teamId, table.status),
    index('submission_team_date_idx').on(table.teamId, table.submittedAt),
    uniqueIndex('submission_team_import_key_idx')
      .on(table.teamId, table.importKey)
      .where(sql`${table.importKey} is not null`),
    index('submission_team_candidate_idx').on(table.teamId, table.candidateId),
    index('submission_team_recruiter_idx').on(table.teamId, table.recruiterId),
  ],
)

/**
 * An interview round for a consultant, from the workbook's "... Interviews" sheets:
 * date, consultant, skill, company, sales person, manager, vendor, implementation,
 * client, rate, duration, round, status, arranged by, call with, comments.
 */
export const interview = pgTable(
  'interview',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    submissionId: text('submissionId').references(() => submission.id, { onDelete: 'set null' }),
    candidateId: text('candidateId').references(() => candidate.id, { onDelete: 'set null' }),
    candidateName: text('candidateName').notNull(),
    salesPersonId: text('salesPersonId').references(() => user.id, { onDelete: 'set null' }),
    salesPersonName: text('salesPersonName'),
    managerName: text('managerName'),
    scheduledAt: timestamp('scheduledAt').notNull(),
    round: interviewRoundEnum('round').notNull().default('l1'),
    status: interviewStatusEnum('status').notNull().default('scheduled'),
    durationMinutes: integer('durationMinutes'),
    technology: text('technology'),
    vendorCompany: text('vendorCompany'),
    implementationPartner: text('implementationPartner'),
    clientName: text('clientName'),
    /** The sheet's "Company Name" column: the staffing firm whose bench we sit on. */
    companyName: text('companyName'),
    rateUsd: integer('rateUsd'),
    rateNote: text('rateNote'),
    arrangedBy: text('arrangedBy'),
    callWith: text('callWith'),
    /** The sheet's "Comments" column, verbatim. */
    feedback: text('feedback'),
    /** Fingerprint of an imported interview-sheet row, so re-uploads skip duplicates. */
    importKey: text('importKey'),
    customFields: jsonb('customFields').$type<Record<string, string>>().notNull().default({}),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    index('interview_team_date_idx').on(table.teamId, table.scheduledAt),
    index('interview_team_status_idx').on(table.teamId, table.status),
    index('interview_team_candidate_idx').on(table.teamId, table.candidateId),
    index('interview_submission_idx').on(table.submissionId),
    uniqueIndex('interview_team_import_key_idx')
      .on(table.teamId, table.importKey)
      .where(sql`${table.importKey} is not null`),
  ],
)

export const activityEvent = pgTable(
  'activityEvent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Who performed the action. Null for system/imported activity. */
    actorId: text('actorId').references(() => user.id, { onDelete: 'set null' }),
    candidateId: text('candidateId').references(() => candidate.id, { onDelete: 'cascade' }),
    submissionId: text('submissionId').references(() => submission.id, { onDelete: 'cascade' }),
    requirementId: text('requirementId').references(() => requirement.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    summary: text('summary').notNull(),
    metadata: jsonb('metadata'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [index('activity_event_team_created_idx').on(table.teamId, table.createdAt)],
)

/**
 * Self-signup individual (job seeker) profile. Claimed consultants keep
 * using their candidate row; this row exists when a person creates an
 * individual account at /register without a recruiter claim link.
 */
export const individualProfile = pgTable('individualProfile', {
  userId: text('userId').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
  firstName: text('firstName').notNull().default(''),
  lastName: text('lastName').notNull().default(''),
  title: text('title').notNull().default(''),
  skills: jsonb('skills').$type<string[]>().notNull().default([]),
  location: text('location'),
  workAuthorization: text('workAuthorization'),
  experienceYears: integer('experienceYears'),
  rateUsd: integer('rateUsd'),
  availability: availabilityEnum('availability').notNull().default('available'),
  workMode: workModeEnum('workMode'),
  phone: text('phone'),
  linkedinUrl: text('linkedinUrl'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

/**
 * One individual's application to one published job. The unique key makes
 * Apply now idempotent (a second click never creates a duplicate). The job's
 * owner team reads applicants through the team-scoped seeker service.
 */
export const jobApplication = pgTable(
  'jobApplication',
  {
    id: text('id').primaryKey(),
    requirementId: text('requirementId')
      .notNull()
      .references(() => requirement.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    note: text('note'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('job_application_requirement_user_unique').on(table.requirementId, table.userId),
    index('job_application_user_idx').on(table.userId),
    index('job_application_requirement_idx').on(table.requirementId),
  ],
)

export const teamRelations = relations(team, ({ many }) => ({
  members: many(teamMember),
  domains: many(teamDomain),
  benches: many(bench),
  consultants: many(candidate),
}))

export const teamDomainRelations = relations(teamDomain, ({ one }) => ({
  team: one(team, { fields: [teamDomain.teamId], references: [team.id] }),
  createdBy: one(user, { fields: [teamDomain.createdById], references: [user.id] }),
}))

export const teamMemberRelations = relations(teamMember, ({ one }) => ({
  team: one(team, { fields: [teamMember.teamId], references: [team.id] }),
  user: one(user, { fields: [teamMember.userId], references: [user.id] }),
}))

export const candidateRelations = relations(candidate, ({ one, many }) => ({
  team: one(team, { fields: [candidate.teamId], references: [team.id] }),
  bench: one(bench, { fields: [candidate.benchId], references: [bench.id] }),
  assignedTo: one(user, { fields: [candidate.assignedToId], references: [user.id] }),
  submissions: many(submission),
}))

export const submissionRelations = relations(submission, ({ one, many }) => ({
  team: one(team, { fields: [submission.teamId], references: [team.id] }),
  candidate: one(candidate, { fields: [submission.candidateId], references: [candidate.id] }),
  recruiter: one(user, { fields: [submission.recruiterId], references: [user.id] }),
  requirement: one(requirement, { fields: [submission.requirementId], references: [requirement.id] }),
  interviews: many(interview),
}))

export const interviewRelations = relations(interview, ({ one }) => ({
  team: one(team, { fields: [interview.teamId], references: [team.id] }),
  submission: one(submission, { fields: [interview.submissionId], references: [submission.id] }),
  candidate: one(candidate, { fields: [interview.candidateId], references: [candidate.id] }),
  salesPerson: one(user, { fields: [interview.salesPersonId], references: [user.id] }),
}))

/** Saved search that watches new requirements and produces in-app notifications. */
export const alertSubscription = pgTable(
  'alertSubscription',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    ownerId: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    query: text('query').notNull().default(''),
    filters: jsonb('filters').$type<Record<string, string | number | boolean>>().notNull().default({}),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    index('alert_team_owner_active_idx').on(table.teamId, table.ownerId, table.active),
    uniqueIndex('alert_team_owner_name_unique').on(table.teamId, table.ownerId, table.name),
  ],
)

/** One notification per alert and requirement; the unique index makes delivery idempotent. */
export const notification = pgTable(
  'notification',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    userId: text('userId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    alertId: text('alertId').references(() => alertSubscription.id, { onDelete: 'cascade' }),
    requirementId: text('requirementId').references(() => requirement.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('job_alert'),
    title: text('title').notNull(),
    body: text('body'),
    readAt: timestamp('readAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('notification_team_user_created_idx').on(table.teamId, table.userId, table.createdAt),
    uniqueIndex('notification_alert_requirement_unique')
      .on(table.alertId, table.requirementId)
      .where(sql.raw('"alertId" is not null and "requirementId" is not null')),
  ],
)

/** Append-only product metric events; team and user columns are nullable for anonymous traffic. */
export const metricEvent = pgTable(
  'metricEvent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').references(() => team.id, { onDelete: 'set null' }),
    userId: text('userId').references(() => user.id, { onDelete: 'set null' }),
    sessionId: text('sessionId'),
    kind: text('kind').notNull(),
    metadata: jsonb('metadata').$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('metric_kind_created_idx').on(table.kind, table.createdAt),
    index('metric_team_kind_created_idx').on(table.teamId, table.kind, table.createdAt),
  ],
)

/** Portable consent proof: timestamps, client, rate, RTR and revocation (backlog B2). */
export const consentProof = pgTable(
  'consentProof',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    candidateId: text('candidateId').references(() => candidate.id, { onDelete: 'set null' }),
    consentEventId: text('consentEventId').references(() => consentEvent.id, { onDelete: 'set null' }),
    identityKey: text('identityKey').notNull(),
    clientName: text('clientName').notNull(),
    requirementKey: text('requirementKey'),
    rateUsd: integer('rateUsd'),
    scope: consentScopeEnum('scope').notNull().default('submission'),
    validFrom: timestamp('validFrom').notNull(),
    validUntil: timestamp('validUntil'),
    revokedAt: timestamp('revokedAt'),
    rtrAt: timestamp('rtrAt'),
    rtrNote: text('rtrNote'),
    sourceLabel: text('sourceLabel'),
    proofKey: text('proofKey').notNull(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('consent_proof_team_key_unique').on(table.teamId, table.proofKey),
    index('consent_proof_team_identity_idx').on(table.teamId, table.identityKey),
    index('consent_proof_team_client_idx').on(table.teamId, table.clientName),
  ],
)

/** An exported or imported portable provenance envelope (backlog B3). */
export const provenanceBundle = pgTable(
  'provenanceBundle',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    key: text('key').notNull(),
    sourceLabel: text('sourceLabel').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('provenance_bundle_team_key_unique').on(table.teamId, table.key)],
)


/* -------------------------------------------------------------------------- */
/* ChatGPT plans: releases 1-7. All new business tables are team-scoped.        */
/* -------------------------------------------------------------------------- */

export const companyTypeEnum = pgEnum('company_type', [
  'internal',
  'client',
  'prime_vendor',
  'sub_vendor',
  'staffing_partner',
  'other',
])

export const mcpRoleEnum = pgEnum('mcp_role', [
  'bsr',
  'tr',
  'consultant',
  'seeker',
  'registry_peer',
  'operator',
  'public',
  // One-employer token: both desks, membership decides company powers.
  'employer',
])

/** A client, prime vendor, sub vendor or partner: one company can play many roles. */
export const company = pgTable(
  'company',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    companyType: companyTypeEnum('companyType').notNull().default('other'),
    website: text('website'),
    domain: text('domain'),
    phone: text('phone'),
    status: text('status').notNull().default('active'),
    notes: text('notes'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('company_team_name_unique').on(table.teamId, table.name),
    uniqueIndex('company_team_domain_unique').on(table.teamId, table.domain).where(sql`${table.domain} is not null`),
    index('company_team_type_idx').on(table.teamId, table.companyType),
  ],
)

/** A recruiter, decision maker or vendor contact. */
export const companyContact = pgTable(
  'companyContact',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    companyId: text('companyId').references(() => company.id, { onDelete: 'set null' }),
    firstName: text('firstName').notNull(),
    lastName: text('lastName'),
    email: text('email'),
    phone: text('phone'),
    jobTitle: text('jobTitle'),
    contactType: text('contactType'),
    status: text('status').notNull().default('active'),
    notes: text('notes'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    index('company_contact_team_company_idx').on(table.teamId, table.companyId),
    uniqueIndex('company_contact_team_email_unique').on(table.teamId, table.email).where(sql`${table.email} is not null`),
  ],
)

/** Explicit client / prime / sub-vendor / partner graph between companies. */
export const companyRelationship = pgTable(
  'companyRelationship',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    companyId: text('companyId').notNull().references(() => company.id, { onDelete: 'cascade' }),
    relatedCompanyId: text('relatedCompanyId').notNull().references(() => company.id, { onDelete: 'cascade' }),
    relationshipType: text('relationshipType').notNull(),
    status: text('status').notNull().default('active'),
    notes: text('notes'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('company_relationship_unique').on(table.teamId, table.companyId, table.relatedCompanyId, table.relationshipType),
    index('company_relationship_team_idx').on(table.teamId),
  ],
)

export const skill = pgTable(
  'skill',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    normalizedName: text('normalizedName').notNull(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('skill_team_normalized_unique').on(table.teamId, table.normalizedName)],
)

export const consultantSkill = pgTable(
  'consultantSkill',
  {
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    consultantId: text('consultantId').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
    skillId: text('skillId').notNull().references(() => skill.id, { onDelete: 'cascade' }),
    experienceYears: integer('experienceYears'),
    proficiency: text('proficiency'),
  },
  (table) => [primaryKey({ columns: [table.consultantId, table.skillId] })],
)

/** Versioned resume documents; the current row in consultantVersion stays authoritative. */
export const consultantResume = pgTable(
  'consultantResume',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    consultantId: text('consultantId').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
    storageKey: text('storageKey').notNull(),
    version: integer('version').notNull(),
    parsedData: jsonb('parsedData').$type<ConsultantVersionPayload>().notNull(),
    isCurrent: boolean('isCurrent').notNull().default(false),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('consultant_resume_version_unique').on(table.consultantId, table.version),
    index('consultant_resume_team_idx').on(table.teamId),
  ],
)

/** Partner supply authorization; never implied by merely storing a consultant. */
export const supplyAuthorization = pgTable(
  'supplyAuthorization',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    consultantId: text('consultantId').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
    supplierCompanyId: text('supplierCompanyId').references(() => company.id, { onDelete: 'set null' }),
    authorizedByContactId: text('authorizedByContactId').references(() => companyContact.id, { onDelete: 'set null' }),
    authorizationType: text('authorizationType').notNull(),
    scope: jsonb('scope').$type<Record<string, unknown>>().notNull().default({}),
    validFrom: timestamp('validFrom'),
    validUntil: timestamp('validUntil'),
    evidenceStorageKey: text('evidenceStorageKey'),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('supply_authorization_team_consultant_idx').on(table.teamId, table.consultantId),
    index('supply_authorization_team_status_idx').on(table.teamId, table.status),
  ],
)

/** Append-only rate history: expected, agreed, pay, vendor bill, client bill, margin, partner split. */
export const rateRecord = pgTable(
  'rateRecord',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    consultantId: text('consultantId').references(() => candidate.id, { onDelete: 'set null' }),
    companyId: text('companyId').references(() => company.id, { onDelete: 'set null' }),
    submissionId: text('submissionId').references(() => submission.id, { onDelete: 'set null' }),
    rateType: text('rateType').notNull(),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('USD'),
    rateUnit: text('rateUnit').notNull().default('hour'),
    effectiveFrom: timestamp('effectiveFrom'),
    effectiveUntil: timestamp('effectiveUntil'),
    /** Where the number came from: the sheet, an email, a recorded call, a portal. */
    source: text('source'),
    sourceMessageId: text('sourceMessageId'),
    /** The confirmation this row replaces; every rate keeps its history. */
    supersedesId: text('supersedesId'),
    note: text('note'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('rate_record_team_type_idx').on(table.teamId, table.rateType)],
)

/** A placed consultant with commercial terms and invoice/payment tracking. */
export const placement = pgTable(
  'placement',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    submissionId: text('submissionId').notNull().references(() => submission.id, { onDelete: 'cascade' }),
    consultantId: text('consultantId').references(() => candidate.id, { onDelete: 'set null' }),
    clientCompanyId: text('clientCompanyId').references(() => company.id, { onDelete: 'set null' }),
    vendorCompanyId: text('vendorCompanyId').references(() => company.id, { onDelete: 'set null' }),
    startDate: timestamp('startDate'),
    endDate: timestamp('endDate'),
    billRate: integer('billRate'),
    payRate: integer('payRate'),
    partnerSplit: integer('partnerSplit'),
    currency: text('currency').notNull().default('USD'),
    rateUnit: text('rateUnit').notNull().default('hour'),
    status: text('status').notNull().default('active'),
    extensionCount: integer('extensionCount').notNull().default(0),
    notes: text('notes'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('placement_team_submission_unique').on(table.teamId, table.submissionId),
    index('placement_team_status_end_idx').on(table.teamId, table.status, table.endDate),
  ],
)

export const placementInvoice = pgTable(
  'placementInvoice',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    placementId: text('placementId').notNull().references(() => placement.id, { onDelete: 'cascade' }),
    invoiceNumber: text('invoiceNumber').notNull(),
    amount: integer('amount').notNull(),
    status: text('status').notNull().default('draft'),
    issuedAt: timestamp('issuedAt'),
    paidAt: timestamp('paidAt'),
    externalId: text('externalId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('placement_invoice_team_number_unique').on(table.teamId, table.invoiceNumber)],
)

/** A bench-sales campaign, always created as a draft and sent only after approval. */
export const marketingCampaign = pgTable(
  'marketingCampaign',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    campaignType: text('campaignType').notNull().default('hotlist'),
    status: text('status').notNull().default('draft'),
    approvedById: text('approvedById').references(() => user.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approvedAt'),
    /** Hash of the exact payload approved; any change invalidates the approval. */
    payloadHash: text('payloadHash'),
    notes: text('notes'),
    sentAt: timestamp('sentAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [index('marketing_campaign_team_status_idx').on(table.teamId, table.status)],
)

export const marketingRecipient = pgTable(
  'marketingRecipient',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    campaignId: text('campaignId').notNull().references(() => marketingCampaign.id, { onDelete: 'cascade' }),
    consultantId: text('consultantId').references(() => candidate.id, { onDelete: 'set null' }),
    contactId: text('contactId').references(() => companyContact.id, { onDelete: 'set null' }),
    requirementId: text('requirementId').references(() => requirement.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('pending'),
    sentAt: timestamp('sentAt'),
    responseAt: timestamp('responseAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('marketing_recipient_campaign_idx').on(table.campaignId)],
)

export const marketingMessage = pgTable(
  'marketingMessage',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    campaignId: text('campaignId').notNull().references(() => marketingCampaign.id, { onDelete: 'cascade' }),
    recipientId: text('recipientId').notNull().references(() => marketingRecipient.id, { onDelete: 'cascade' }),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull().default('draft'),
    externalId: text('externalId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('marketing_message_team_campaign_idx').on(table.teamId, table.campaignId)],
)

/** All inbound/outbound communication and campaign response history. */
export const communicationMessage = pgTable(
  'communicationMessage',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    direction: text('direction').notNull(),
    contactId: text('contactId').references(() => companyContact.id, { onDelete: 'set null' }),
    consultantId: text('consultantId').references(() => candidate.id, { onDelete: 'set null' }),
    submissionId: text('submissionId').references(() => submission.id, { onDelete: 'set null' }),
    campaignId: text('campaignId').references(() => marketingCampaign.id, { onDelete: 'set null' }),
    subject: text('subject'),
    body: text('body'),
    externalMessageId: text('externalMessageId'),
    status: text('status').notNull().default('sent'),
    sentAt: timestamp('sentAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('communication_message_team_contact_idx').on(table.teamId, table.contactId),
    uniqueIndex('communication_message_external_unique')
      .on(table.teamId, table.externalMessageId)
      .where(sql`${table.externalMessageId} is not null`),
  ],
)

export const responseEvent = pgTable(
  'responseEvent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    campaignId: text('campaignId').references(() => marketingCampaign.id, { onDelete: 'set null' }),
    recipientId: text('recipientId').references(() => marketingRecipient.id, { onDelete: 'set null' }),
    submissionId: text('submissionId').references(() => submission.id, { onDelete: 'set null' }),
    channel: text('channel').notNull(),
    direction: text('direction').notNull().default('inbound'),
    outcome: text('outcome').notNull().default('neutral'),
    body: text('body'),
    rawRef: text('rawRef'),
    occurredAt: timestamp('occurredAt').notNull().defaultNow(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('response_event_team_campaign_idx').on(table.teamId, table.campaignId)],
)

/** Immutable status history for requirements and submissions. */
export const requirementEvent = pgTable(
  'requirementEvent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    requirementId: text('requirementId').notNull().references(() => requirement.id, { onDelete: 'cascade' }),
    eventType: text('eventType').notNull(),
    previousData: jsonb('previousData'),
    newData: jsonb('newData'),
    actorId: text('actorId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('requirement_event_requirement_idx').on(table.requirementId)],
)

export const submissionEvent = pgTable(
  'submissionEvent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    submissionId: text('submissionId').notNull().references(() => submission.id, { onDelete: 'cascade' }),
    previousStatus: text('previousStatus'),
    newStatus: text('newStatus').notNull(),
    note: text('note'),
    actorId: text('actorId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('submission_event_submission_idx').on(table.submissionId)],
)

/** A consequential action awaiting explicit human approval. */
export const approvalRequest = pgTable(
  'approvalRequest',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    requestedById: text('requestedById').notNull().references(() => user.id, { onDelete: 'cascade' }),
    actionType: text('actionType').notNull(),
    entityType: text('entityType').notNull(),
    entityId: text('entityId').notNull(),
    actionPayload: jsonb('actionPayload').$type<Record<string, unknown>>().notNull(),
    payloadHash: text('payloadHash').notNull(),
    status: text('status').notNull().default('pending'),
    approvedById: text('approvedById').references(() => user.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approvedAt'),
    rejectedReason: text('rejectedReason'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [index('approval_request_team_status_idx').on(table.teamId, table.status)],
)

/** Follow-ups and operational actions (also used by background jobs). */
export const opsTask = pgTable(
  'opsTask',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    createdById: text('ownerId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    taskType: text('taskType').notNull().default('followup'),
    relatedEntityType: text('relatedEntityType'),
    relatedEntityId: text('relatedEntityId'),
    dueAt: timestamp('dueAt'),
    status: text('status').notNull().default('pending'),
    assignedToId: text('assignedToId').references(() => user.id, { onDelete: 'set null' }),
    notes: text('notes'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [index('ops_task_team_status_due_idx').on(table.teamId, table.status, table.dueAt)],
)

/** Human-readable audit trail for consequential actions. */
export const auditLog = pgTable(
  'auditLog',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    actorType: text('actorType').notNull(),
    actorId: text('actorId').notNull(),
    action: text('action').notNull(),
    entityType: text('entityType').notNull(),
    entityId: text('entityId'),
    beforeData: jsonb('beforeData'),
    afterData: jsonb('afterData'),
    correlationId: text('correlationId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('audit_log_team_created_idx').on(table.teamId, table.createdAt)],
)

/** Append-only provenance hash chain. No updatedAt and no delete route. */
export const provenanceEvent = pgTable(
  'provenanceEvent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    actorId: text('actorId').notNull(),
    subjectType: text('subjectType').notNull(),
    subjectId: text('subjectId').notNull(),
    eventType: text('eventType').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    occurredAt: timestamp('occurredAt').notNull(),
    recordedAt: timestamp('recordedAt').notNull().defaultNow(),
    prevHash: text('prevHash').notNull(),
    hash: text('hash').notNull(),
    idempotencyKey: text('idempotencyKey').notNull(),
  },
  (table) => [
    uniqueIndex('provenance_event_team_idempotency_unique').on(table.teamId, table.idempotencyKey),
    index('provenance_event_team_subject_idx').on(table.teamId, table.subjectType, table.subjectId, table.recordedAt),
    index('provenance_event_team_hash_idx').on(table.teamId, table.hash),
  ],
)

/** Bearer tokens: only the SHA-256 hash is persisted. */
export const mcpToken = pgTable(
  'mcpToken',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    userId: text('userId').notNull().references(() => user.id, { onDelete: 'cascade' }),
    tokenHash: text('tokenHash').notNull().unique(),
    role: mcpRoleEnum('role').notNull(),
    label: text('label'),
    revokedAt: timestamp('revokedAt'),
    lastUsedAt: timestamp('lastUsedAt'),
    /** Null = legacy token issued before expiry existed; never expires. New tokens get a 90-day TTL at issuance. */
    expiresAt: timestamp('expiresAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('mcp_token_team_idx').on(table.teamId)],
)

/** One orchestrator run with its tool calls and outcome. */
export const agentRun = pgTable(
  'agentRun',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    actorId: text('actorId').notNull(),
    profile: text('profile').notNull(),
    objective: text('objective').notNull(),
    status: text('status').notNull().default('running'),
    toolCalls: jsonb('toolCalls').$type<Array<{ tool: string; at: string }>>().notNull().default([]),
    output: jsonb('output'),
    notes: text('notes'),
    startedAt: timestamp('startedAt').notNull().defaultNow(),
    finishedAt: timestamp('finishedAt'),
  },
  (table) => [index('agent_run_team_started_idx').on(table.teamId, table.startedAt)],
)

/** A durable record of a business workflow run; no external queue required. */
export const workflowRun = pgTable(
  'workflowRun',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    workflowName: text('workflowName').notNull(),
    status: text('status').notNull().default('running'),
    input: jsonb('input').$type<Record<string, unknown>>().notNull().default({}),
    output: jsonb('output'),
    error: text('error'),
    startedAt: timestamp('startedAt').notNull().defaultNow(),
    finishedAt: timestamp('finishedAt'),
  },
  (table) => [index('workflow_run_team_name_idx').on(table.teamId, table.workflowName)],
)

/** Transactional outbox: external effects are idempotent and retry-safe. */
export const outboxEvent = pgTable(
  'outboxEvent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    eventType: text('eventType').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    idempotencyKey: text('idempotencyKey').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('lastError'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    processedAt: timestamp('processedAt'),
  },
  (table) => [uniqueIndex('outbox_event_team_idempotency_unique').on(table.teamId, table.idempotencyKey)],
)

/**
 * An asserted fact about a consultant (visa, employer, experience, name, ...).
 * Claims keep their channel and evidence reference; a claim is never promoted to
 * "verified" without a recorded mechanism.
 */
export const identityClaim = pgTable(
  'identityClaim',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    candidateId: text('candidateId').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
    assertedById: text('assertedById').notNull().references(() => user.id, { onDelete: 'cascade' }),
    claimType: text('claimType').notNull(),
    value: text('value').notNull(),
    channel: text('channel').notNull(),
    assertedAt: timestamp('assertedAt').notNull().defaultNow(),
    evidenceRef: text('evidenceRef'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('identity_claim_team_candidate_idx').on(table.teamId, table.candidateId),
    index('identity_claim_team_type_idx').on(table.teamId, table.claimType),
  ],
)

/**
 * Opt-in cross-firm fingerprint. Only hashes, a pseudonymous team id and a time
 * window are stored - never names, emails, phones or resume text. Withdrawal is a
 * soft delete so audits can still explain past queries.
 */
export const fingerprintShare = pgTable(
  'fingerprintShare',
  {
    id: text('id').primaryKey(),
    /** Owning team; writes are always scoped to it. Reads return hashes only. */
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    publishedById: text('publishedById').notNull().references(() => user.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull(),
    clientFingerprint: text('clientFingerprint').notNull(),
    windowStart: timestamp('windowStart').notNull(),
    windowEnd: timestamp('windowEnd').notNull(),
    teamPseudonym: text('teamPseudonym').notNull(),
    publishedAt: timestamp('publishedAt').notNull().defaultNow(),
    revokedAt: timestamp('revokedAt'),
  },
  (table) => [
    uniqueIndex('fingerprint_share_unique').on(
      table.teamId,
      table.fingerprint,
      table.clientFingerprint,
      table.windowStart,
    ),
    index('fingerprint_share_lookup_idx').on(table.fingerprint, table.clientFingerprint),
    index('fingerprint_share_team_idx').on(table.teamId, table.publishedAt),
  ],
)

/** Audit of a registry query. Team-scoped; the answer is always a warning. */
export const registryHit = pgTable(
  'registryHit',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    queriedById: text('queriedById').notNull().references(() => user.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull(),
    clientFingerprint: text('clientFingerprint').notNull(),
    matchedWindowStart: timestamp('matchedWindowStart'),
    matchedWindowEnd: timestamp('matchedWindowEnd'),
    queriedAt: timestamp('queriedAt').notNull().defaultNow(),
  },
  (table) => [index('registry_hit_team_queried_idx').on(table.teamId, table.queriedAt)],
)

/** Per-team retention rule for one event family. */
export const retentionPolicy = pgTable(
  'retentionPolicy',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    eventType: text('eventType').notNull(),
    retainDays: integer('retainDays').notNull(),
    action: text('action').notNull().default('archive'),
    createdById: text('createdById').notNull().references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('retention_policy_team_event_unique').on(table.teamId, table.eventType)],
)

/** A legal hold blocks retention actions for one subject until released. */
export const legalHold = pgTable(
  'legalHold',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    subjectType: text('subjectType').notNull(),
    subjectId: text('subjectId').notNull(),
    reason: text('reason').notNull(),
    placedById: text('placedById').notNull().references(() => user.id, { onDelete: 'cascade' }),
    placedAt: timestamp('placedAt').notNull().defaultNow(),
    releasedById: text('releasedById').references(() => user.id, { onDelete: 'set null' }),
    releasedAt: timestamp('releasedAt'),
  },
  (table) => [index('legal_hold_team_subject_idx').on(table.teamId, table.subjectType, table.subjectId)],
)

/** Ordered columns for a client-specific export; the data stays in our tables. */
export const clientExportTemplate = pgTable(
  'clientExportTemplate',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    clientId: text('clientId').notNull().references(() => client.id, { onDelete: 'cascade' }),
    columns: jsonb('columns').$type<string[]>().notNull().default([]),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('client_export_template_team_client_unique').on(table.teamId, table.clientId)],
)

/** One Polar billing relationship per team; kept current by verified webhooks, never by client input. */
export const teamBilling = pgTable(
  'teamBilling',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId').notNull().references(() => team.id, { onDelete: 'cascade' }),
    polarCustomerId: text('polarCustomerId'),
    polarSubscriptionId: text('polarSubscriptionId'),
    polarProductId: text('polarProductId'),
    status: billingStatusEnum('status').notNull().default('incomplete'),
    seats: integer('seats').notNull().default(0),
    currentPeriodEnd: timestamp('currentPeriodEnd'),
    cancelAtPeriodEnd: boolean('cancelAtPeriodEnd').notNull().default(false),
    trialEndsAt: timestamp('trialEndsAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('team_billing_team_unique').on(table.teamId),
    uniqueIndex('team_billing_subscription_unique').on(table.polarSubscriptionId),
  ],
)

/** Every verified Polar webhook delivery, for idempotency and audit. Keyed by webhook-id. */
export const billingWebhookEvent = pgTable(
  'billingWebhookEvent',
  {
    id: text('id').primaryKey(),
    webhookId: text('webhookId').notNull(),
    eventType: text('eventType').notNull(),
    teamId: text('teamId').references(() => team.id, { onDelete: 'set null' }),
    polarSubscriptionId: text('polarSubscriptionId'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    processedAt: timestamp('processedAt').notNull().defaultNow(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('billing_webhook_id_unique').on(table.webhookId),
    index('billing_webhook_team_idx').on(table.teamId, table.processedAt),
  ],
)


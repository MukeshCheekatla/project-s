import type { AppendEventInput } from './service'

/**
 * Typed constructors for provenance events.
 *
 * Callers describe the business fact; the subject, event type, payload shape and
 * operation key are decided here, once. Constructors are pure value builders:
 * they do not touch the database, the clock or the session. appendEvent owns
 * persistence, chain linking and the derived-key fallback.
 *
 * A key is included only where the payload alone does not identify the operation
 * (one-shot rows and transitions). Everywhere else the canonical payload is the
 * identity, so a retried write cannot fork the chain.
 */

type EventDate = Date | string

function iso(value: EventDate): string {
  return value instanceof Date ? value.toISOString() : value
}

/** alert.created */
export function alertCreated(input: { alertId: string; name: string; active: boolean }): AppendEventInput {
  return {
    subjectType: 'alert',
    subjectId: input.alertId,
    eventType: 'alert.created',
    payload: { name: input.name, active: input.active },
    idempotencyKey: 'alert.created:' + input.alertId,
  }
}

/** alert.active_changed */
export function alertActiveChanged(input: { alertId: string; active: boolean }): AppendEventInput {
  return {
    subjectType: 'alert',
    subjectId: input.alertId,
    eventType: 'alert.active_changed',
    payload: { active: input.active },
  }
}

/** alert.deleted */
export function alertDeleted(input: { alertId: string }): AppendEventInput {
  return {
    subjectType: 'alert',
    subjectId: input.alertId,
    eventType: 'alert.deleted',
    payload: { deleted: true },
  }
}

/** alert.notification_created */
export function alertNotificationCreated(input: {
  notificationId: string
  alertId: string
  requirementId: string
  title: string
}): AppendEventInput {
  return {
    subjectType: 'alert',
    subjectId: input.alertId,
    eventType: 'alert.notification_created',
    payload: {
      notificationId: input.notificationId,
      requirementId: input.requirementId,
      title: input.title,
    },
    idempotencyKey: 'alert.notification_created:' + input.notificationId,
  }
}

/** alert.updated */
export function alertUpdated(input: {
  alertId: string
  name: string
  query: string
  active: boolean
}): AppendEventInput {
  return {
    subjectType: 'alert',
    subjectId: input.alertId,
    eventType: 'alert.updated',
    payload: { name: input.name, query: input.query, active: input.active },
    idempotencyKey: 'alert.updated:' + input.alertId + ':' + crypto.randomUUID(),
  }
}

/** authorization.recorded */
export function authorizationRecorded(input: {
  candidateId: string
  authorizationId: string
  clientName: string
  scope: string
  rateUsd: number | null
  validFrom: EventDate
  validUntil: EventDate | null
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'authorization.recorded',
    payload: {
      authorizationId: input.authorizationId,
      clientName: input.clientName,
      scope: input.scope,
      rateUsd: input.rateUsd,
      validFrom: iso(input.validFrom),
      validUntil: input.validUntil === null ? null : iso(input.validUntil),
    },
    idempotencyKey: 'authorization.recorded:' + input.authorizationId,
  }
}

/** authorization.revoked */
export function authorizationRevoked(input: {
  candidateId: string
  authorizationId: string
  clientName: string
  scope: string
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'authorization.revoked',
    payload: {
      authorizationId: input.authorizationId,
      clientName: input.clientName,
      scope: input.scope,
    },
  }
}

/** identity.claimed */
export function identityClaimed(input: {
  candidateId: string
  claimId: string
  claimType: string
  channel: string
  evidenceRef: string | null
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'identity.claimed',
    payload: {
      claimId: input.claimId,
      claimType: input.claimType,
      channel: input.channel,
      evidenceRef: input.evidenceRef,
    },
    idempotencyKey: 'identity.claimed:' + input.claimId,
  }
}

/** rate.confirmed */
export function rateConfirmed(input: {
  subjectType: string
  subjectId: string
  rateId: string
  rateType: string
  amount: number
  currency: string
  source: string | null
  supersedesId: string | null
}): AppendEventInput {
  return {
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    eventType: 'rate.confirmed',
    payload: {
      rateId: input.rateId,
      rateType: input.rateType,
      amount: input.amount,
      currency: input.currency,
      source: input.source,
      supersedesId: input.supersedesId,
    },
    idempotencyKey: 'rate.confirmed:' + input.rateId,
  }
}

/** campaign.sent (deferred campaign flow) */
export function campaignSent(input: { campaignId: string; sent: number; approvalId: string }): AppendEventInput {
  return {
    subjectType: 'campaign',
    subjectId: input.campaignId,
    eventType: 'campaign.sent',
    payload: { sent: input.sent, approvalId: input.approvalId },
    idempotencyKey: 'campaign.sent:' + input.campaignId,
  }
}

/** consultant.record_created */
export function consultantRecordCreated(input: {
  candidateId: string
  benchId: string
  assignedToId: string | null
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'consultant.record_created',
    payload: { benchId: input.benchId, assignedToId: input.assignedToId },
    idempotencyKey: 'consultant.record_created:' + input.candidateId,
  }
}

/** bench.reordered */
export function benchReordered(input: { benchId: string; orderedIds: string[] }): AppendEventInput {
  return {
    subjectType: 'bench',
    subjectId: input.benchId,
    eventType: 'bench.reordered',
    payload: { count: input.orderedIds.length, order: input.orderedIds.join(',') },
  }
}

/** consultant.updated */
export function consultantUpdated(input: {
  candidateId: string
  values: Record<string, unknown>
  customFields?: Record<string, unknown>
  assignedToId?: string | null
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'consultant.updated',
    payload: {
      fields: Object.keys(input.values).sort(),
      values: input.values,
      customFields: input.customFields ?? {},
      assignedToId: input.assignedToId ?? null,
    },
  }
}

/** consultant.assigned */
export function consultantAssigned(input: {
  candidateId: string
  assignedToId: string | null
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'consultant.assigned',
    payload: { assignedToId: input.assignedToId },
  }
}

/** consultant.deleted */
export function consultantDeleted(input: { candidateId: string }): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'consultant.deleted',
    payload: { deleted: true },
  }
}

/** consultant.created (versioned consultant, version 1) */
export function consultantCreated(input: {
  candidateId: string
  fullName: string
  source: string
  resumeSha256: string
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'consultant.created',
    payload: { fullName: input.fullName, version: 1, source: input.source, resumeSha256: input.resumeSha256 },
    idempotencyKey: 'consultant.created:' + input.candidateId,
  }
}

/** consultant.versioned */
export function consultantVersioned(input: {
  candidateId: string
  versionId: string
  version: number
  source: string
  resumeSha256: string
  matchedBy: string[]
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.candidateId,
    eventType: 'consultant.versioned',
    payload: {
      version: input.version,
      source: input.source,
      resumeSha256: input.resumeSha256,
      matchedBy: input.matchedBy,
    },
    idempotencyKey: 'consultant.versioned:' + input.versionId,
  }
}

/** export.template_set */
export function exportTemplateSet(input: {
  clientId: string
  templateId: string
  columns: string[]
}): AppendEventInput {
  return {
    subjectType: 'client',
    subjectId: input.clientId,
    eventType: 'export.template_set',
    payload: { templateId: input.templateId, columns: input.columns },
  }
}

/** interview.created */
export function interviewCreated(input: {
  interviewId: string
  candidateId: string | null
  submissionId: string | null
  round: string
  status: string
  scheduledAt: EventDate
}): AppendEventInput {
  return {
    subjectType: 'interview',
    subjectId: input.interviewId,
    eventType: 'interview.created',
    payload: {
      candidateId: input.candidateId,
      submissionId: input.submissionId,
      round: input.round,
      status: input.status,
      scheduledAt: iso(input.scheduledAt),
    },
    idempotencyKey: 'interview.created:' + input.interviewId,
  }
}

/** interview.updated */
export function interviewUpdated(input: {
  interviewId: string
  values: Record<string, unknown>
  status: string
}): AppendEventInput {
  return {
    subjectType: 'interview',
    subjectId: input.interviewId,
    eventType: 'interview.updated',
    payload: {
      fields: Object.keys(input.values).sort(),
      values: input.values,
      status: input.status,
    },
  }
}

/** interview.deleted */
export function interviewDeleted(input: { interviewId: string }): AppendEventInput {
  return {
    subjectType: 'interview',
    subjectId: input.interviewId,
    eventType: 'interview.deleted',
    payload: { deleted: true },
  }
}

/** submission.reviewed */
export function submissionReviewed(input: {
  submissionId: string
  from: string
  to: string
  sourceSubmissionTeamId: string
}): AppendEventInput {
  return {
    subjectType: 'submission',
    subjectId: input.submissionId,
    eventType: 'submission.reviewed',
    payload: { from: input.from, to: input.to, sourceSubmissionTeamId: input.sourceSubmissionTeamId },
    idempotencyKey: 'submission.reviewed:' + input.submissionId + ':' + input.from + '->' + input.to,
  }
}

/** legal_hold.placed */
export function legalHoldPlaced(input: {
  subjectType: string
  subjectId: string
  holdId: string
  reason: string | null
}): AppendEventInput {
  return {
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    eventType: 'legal_hold.placed',
    payload: { holdId: input.holdId, reason: input.reason },
    idempotencyKey: 'legal_hold.placed:' + input.holdId,
  }
}

/** legal_hold.released */
export function legalHoldReleased(input: {
  subjectType: string
  subjectId: string
  holdId: string
}): AppendEventInput {
  return {
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    eventType: 'legal_hold.released',
    payload: { holdId: input.holdId },
    idempotencyKey: 'legal_hold.released:' + input.holdId,
  }
}

/** retention.policy_set */
export function retentionPolicySet(input: {
  policyId: string
  retentionEventType: string
  retainDays: number
  action: string
}): AppendEventInput {
  return {
    subjectType: 'retentionPolicy',
    subjectId: input.policyId,
    eventType: 'retention.policy_set',
    payload: { eventType: input.retentionEventType, retainDays: input.retainDays, action: input.action },
  }
}

/** registry.fingerprint_published */
export function registryFingerprintPublished(input: {
  subjectId: string
  shareId: string
  clientFingerprint: string
  windowStart: EventDate
  windowEnd: EventDate
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.subjectId,
    eventType: 'registry.fingerprint_published',
    payload: {
      shareId: input.shareId,
      clientFingerprint: input.clientFingerprint,
      windowStart: iso(input.windowStart),
      windowEnd: iso(input.windowEnd),
    },
    idempotencyKey: 'registry.fingerprint_published:' + input.shareId,
  }
}

/** registry.fingerprint_withdrawn */
export function registryFingerprintWithdrawn(input: {
  fingerprint: string
  shareId: string
  clientFingerprint: string
}): AppendEventInput {
  return {
    subjectType: 'consultant',
    subjectId: input.fingerprint,
    eventType: 'registry.fingerprint_withdrawn',
    payload: { shareId: input.shareId, clientFingerprint: input.clientFingerprint },
  }
}

/** client.created */
export function clientCreated(input: { clientId: string; name: string; kind: string }): AppendEventInput {
  return {
    subjectType: 'client',
    subjectId: input.clientId,
    eventType: 'client.created',
    payload: { name: input.name, kind: input.kind },
    idempotencyKey: 'client.created:' + input.clientId,
  }
}

/** requirement.created */
export function requirementCreated(input: {
  requirementId: string
  title: string
  source: string
}): AppendEventInput {
  return {
    subjectType: 'requirement',
    subjectId: input.requirementId,
    eventType: 'requirement.created',
    payload: { title: input.title, version: 1, source: input.source },
    idempotencyKey: 'requirement.created:' + input.requirementId,
  }
}

/** requirement.updated */
export function requirementUpdated(input: {
  requirementId: string
  version: number
  changed: string[]
  source: string
}): AppendEventInput {
  return {
    subjectType: 'requirement',
    subjectId: input.requirementId,
    eventType: 'requirement.updated',
    payload: { version: input.version, changed: input.changed, source: input.source },
    idempotencyKey: 'requirement.updated:' + input.requirementId + ':' + input.version,
  }
}

/** requirement.status_changed */
export function requirementStatusChanged(input: {
  requirementId: string
  status: string
  version: number
}): AppendEventInput {
  return {
    subjectType: 'requirement',
    subjectId: input.requirementId,
    eventType: 'requirement.status_changed',
    payload: { status: input.status, version: input.version },
  }
}

/** response.logged */
export function responseLogged(input: {
  subjectType: string
  subjectId: string
  channel: string
  direction: string
  outcome: string
  campaignId: string | null
  recipientId: string | null
  submissionId: string | null
  rawRef: string | null
  occurredAt: EventDate
  idempotencyKey?: string
}): AppendEventInput {
  return {
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    eventType: 'response.logged',
    payload: {
      channel: input.channel,
      direction: input.direction,
      outcome: input.outcome,
      campaignId: input.campaignId,
      recipientId: input.recipientId,
      submissionId: input.submissionId,
      rawRef: input.rawRef,
      occurredAt: iso(input.occurredAt),
    },
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  }
}

/** submission.created */
export function submissionCreated(input: {
  submissionId: string
  candidateId: string | null
  requirementId: string | null
  recipient: string
  rateUsd: number | null
  status: string
  consentEventId: string | null
}): AppendEventInput {
  return {
    subjectType: 'submission',
    subjectId: input.submissionId,
    eventType: 'submission.created',
    payload: {
      candidateId: input.candidateId,
      requirementId: input.requirementId,
      recipient: input.recipient,
      rateUsd: input.rateUsd,
      status: input.status,
      consentEventId: input.consentEventId,
    },
    idempotencyKey: 'submission.created:' + input.submissionId,
  }
}

/** submission.sheet_updated */
export function submissionSheetUpdated(input: {
  submissionId: string
  values: Record<string, unknown>
}): AppendEventInput {
  return {
    subjectType: 'submission',
    subjectId: input.submissionId,
    eventType: 'submission.sheet_updated',
    payload: { fields: Object.keys(input.values).sort(), values: input.values },
  }
}

/** submission.deleted */
export function submissionDeleted(input: { submissionId: string }): AppendEventInput {
  return {
    subjectType: 'submission',
    subjectId: input.submissionId,
    eventType: 'submission.deleted',
    payload: { deleted: true },
  }
}

/** submission.status_changed */
export function submissionStatusChanged(input: {
  submissionId: string
  from: string
  to: string
  note: string | null
}): AppendEventInput {
  return {
    subjectType: 'submission',
    subjectId: input.submissionId,
    eventType: 'submission.status_changed',
    payload: { from: input.from, to: input.to, note: input.note },
    idempotencyKey: 'submission.status:' + input.submissionId + ':' + input.from + '->' + input.to,
  }
}

/** mcpToken.issued */
export function mcpTokenIssued(input: {
  tokenId: string
  role: string
  label: string | null
}): AppendEventInput {
  return {
    subjectType: 'mcpToken',
    subjectId: input.tokenId,
    eventType: 'mcpToken.issued',
    payload: { role: input.role, label: input.label },
    idempotencyKey: 'mcpToken.issued:' + input.tokenId,
  }
}

/** mcpToken.revoked */
export function mcpTokenRevoked(input: {
  tokenId: string
  revokedAt: EventDate | null
}): AppendEventInput {
  return {
    subjectType: 'mcpToken',
    subjectId: input.tokenId,
    eventType: 'mcpToken.revoked',
    payload: { revokedAt: input.revokedAt === null ? null : iso(input.revokedAt) },
  }
}

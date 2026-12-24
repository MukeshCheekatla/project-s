export { parseBundle, bundleChecksum, canonicalizeBundle, provenanceBundleSchema, provenanceRecordSchema, type ProvenanceBundle, type ProvenanceRecord } from './bundle'
export {
  primaryIdentityKey,
  identityKeys,
  identitiesMatch,
  linkedinSlug,
  normalizeEmail,
  normalizeLinkedinUrl,
  normalizePhone,
  normalizeResumeHash,
  sha256Hex,
  type IdentityInput,
} from './identity'
export { HOLD_DAYS, holdApplies, holdExpiresAt, proofKeyFor, type ProofKeyParts } from './proof'
// NOTE: ./domain (hash chain) is server-only too — it imports node:crypto at
// module load, which crashes browser hydration if this client barrel pulls it
// in. Domain exports live in ./server.
export {
  alertActiveChanged,
  alertCreated,
  alertDeleted,
  alertNotificationCreated,
  alertUpdated,
  authorizationRecorded,
  authorizationRevoked,
  benchReordered,
  campaignSent,
  clientCreated,
  consultantAssigned,
  consultantCreated,
  consultantDeleted,
  consultantRecordCreated,
  consultantUpdated,
  consultantVersioned,
  exportTemplateSet,
  identityClaimed,
  interviewCreated,
  interviewDeleted,
  interviewUpdated,
  legalHoldPlaced,
  legalHoldReleased,
  mcpTokenIssued,
  mcpTokenRevoked,
  rateConfirmed,
  registryFingerprintPublished,
  registryFingerprintWithdrawn,
  requirementCreated,
  requirementStatusChanged,
  requirementUpdated,
  responseLogged,
  retentionPolicySet,
  submissionCreated,
  submissionDeleted,
  submissionReviewed,
  submissionSheetUpdated,
  submissionStatusChanged,
} from './events'
// NOTE: service exports (appendEvent, createConsentProofRecord, ...) live in
// ./server ONLY. Never re-export them here: this barrel is imported by client
// code (e.g. candidates/functions.ts), and ./service pulls in the DB driver
// (pg), which crashes hydration in the browser — every navigation became a
// full page reload and interactive controls (dropdowns) died.

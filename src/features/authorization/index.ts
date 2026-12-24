export {
  AUTHORIZATION_EXPIRING_SOON_DAYS,
  consentCoversSubmission,
  daysUntilExpiry,
  hasActiveAuthorization,
  isActiveAt,
  isExpiringSoon,
  rateAmountAt,
  validRateAt,
  type AuthorizationCheck,
  type AuthorizationRecord,
  type AuthorizationScope,
  type RateRecordLike,
} from './domain'
// NOTE: service exports (confirmRateRecord, listAuthorizationRecords, ...)
// live in ./server ONLY. Never re-export them here: this barrel is imported
// by client-reachable pure code (submissions/domain), and ./service pulls in
// the DB driver (pg/dotenv), which crashes browser hydration — the
// client-bundle guard (scripts/check-client-bundle.mjs) fails on the leak.
// Type-only re-exports are erased at build time and stay safe.
export type {
  AuthorizationFilters,
  AuthorizationInput,
  IdentityClaimInput,
  RateConfirmationInput,
} from './service'

/** Server-only entry point: module operations for adapters (MCP, lib). */
export { skipEmailVerification } from './company-email'
export {
  EXISTING_WORKSPACE_MESSAGE,
  assertCompanySignupAllowed,
  assertSignupProductRole,
  parseSignupProductRole,
  companyIdForDomain,
  ensureFirstCompanyMembership,
  getCompanyProfileForUser,
  getPendingCompanyForUser,
  joinExistingCompanyOnEmailVerified,
  reconcileVerifiedCompanyMembership,
  resolveTeamIdForEmailDomain,
  type CompanyProfile,
  type PendingCompanyJoin,
} from './company-signup'

import { getCompanyProfileForUser } from '@/features/tenancy/server'

import { issueMcpTokenRecord, type IssuedMcpToken } from './token-store'

/**
 * The signup response carries this token exactly once. One Employer account:
 * the first token is an 'employer' token covering both desks, unless the
 * account carries a legacy bsr/tr desk, which is issued as-is.
 */
export async function issueFirstCompanyToken(userId: string): Promise<IssuedMcpToken> {
  const company = await getCompanyProfileForUser(userId)
  if (!company) throw new Error('No company membership found for this account')

  return issueMcpTokenRecord(
    { teamId: company.companyId, userId, role: company.role },
    { role: company.productRole ?? 'employer', label: 'First MCP token' },
  )
}

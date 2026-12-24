import type { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { McpRole } from './auth'

const m = vi.hoisted(() => ({
  createVersionedConsultantRecord: vi.fn(async () => ({ id: 'consultant-1' })),
  upsertVersionedConsultantRecord: vi.fn(async () => ({
    candidate: { id: 'consultant-1' }, version: 1, created: true, alreadyCurrent: false, matchedBy: [],
  })),
  listCandidateRecords: vi.fn(async () => []),
  listConsultantVersionRecords: vi.fn(async () => []),
  findCandidateDuplicates: vi.fn(async () => []),
  createRequirementRecord: vi.fn(async () => ({ id: 'requirement-1' })),
  createClientRecord: vi.fn(async () => ({ id: 'client-1' })),
  getRequirementRecord: vi.fn(async () => ({ id: 'requirement-1' })),
  closeRequirementRecord: vi.fn(async () => ({ id: 'requirement-1', status: 'closed' })),
  findRequirementsForConsultant: vi.fn(async () => []),
  submitToOpenRequirement: vi.fn(async () => ({ id: 'submission-1' })),
  getSubmissionResume: vi.fn(async () => ({ id: 'submission-1' })),
  listIncomingSubmissions: vi.fn(async () => []),
  updateIncomingSubmissionStatus: vi.fn(async () => ({ id: 'submission-1' })),
  dispatchAlertsForCreatedRequirement: vi.fn(async () => undefined),
  listAlertRecords: vi.fn(async () => [{ id: 'alert-1', name: 'Old name', query: 'java', filters: { state: 'GA' }, active: true, createdAt: new Date(), updatedAt: new Date() }]),
  updateAlertRecord: vi.fn(async (_scope: unknown, input: { id: string; name: string; query: string; filters: Record<string, string | number | boolean> }) => ({ id: input.id, name: input.name, query: input.query, filters: input.filters, active: true, createdAt: new Date(), updatedAt: new Date() })),
  createAlertRecord: vi.fn(async () => ({ id: 'alert-1' })),
  setAlertActiveRecord: vi.fn(async () => ({ id: 'alert-1', active: false })),
  deleteAlertRecord: vi.fn(async () => ({ id: 'alert-1' })),
  listNotificationRecords: vi.fn(async () => []),
  markNotificationReadRecord: vi.fn(async () => ({ id: 'notification-1' })),
  markAllNotificationsReadRecord: vi.fn(async () => 3),
  matchConsultantsForRequirementRecord: vi.fn(async () => []),
  checkSubmissionEligibilityRecord: vi.fn(async () => ({ eligible: true })),
  prepareSubmissionPackageRecord: vi.fn(async () => ({})),
  updateRequirementRecord: vi.fn(async () => ({ requirement: { id: 'requirement-1', version: 2 } })),
  listRequirementRecords: vi.fn(async () => []),
  listRequirementVersionRecords: vi.fn(async () => []),
  updateSubmissionStatusRecord: vi.fn(async () => ({ id: 'submission-1' })),
  listDuplicateWarnings: vi.fn(async () => []),
  submitToRequirementRecord: vi.fn(async () => ({ id: 'submission-1' })),
  createConsentProofRecord: vi.fn(async () => ({ id: 'proof-1' })),
  revokeConsentProofRecord: vi.fn(async () => ({ id: 'proof-1', revokedAt: new Date() })),
  exportProvenanceBundle: vi.fn(async () => ({ bundle: { version: 1 }, checksum: 'checksum-1' })),
  listConsentProofRecords: vi.fn(async () => []),
  setCandidateIdentityRecord: vi.fn(async () => ({ id: 'consultant-1' })),
  checkSubmissionHold: vi.fn(async () => ({ held: false, count: 0, until: null })),
  verifyChain: vi.fn(() => true),
  verifyBundle: vi.fn(() => ({ valid: true, eventCount: 1 })),
  importProvenanceBundle: vi.fn(async () => ({ imported: 1 })),
  sha256Hex: vi.fn(async () => 'resume-hash'),
  buildScorePayload: vi.fn(() => ({ scoreReady: true })),
  logResponse: vi.fn(async () => ({ id: 'response-1' })),
  listResponses: vi.fn(async () => []),
  appendActivity: vi.fn(async () => ({ id: 'activity-1' })),
  listTeamsForUser: vi.fn(async () => []),
  listPublicRequirements: vi.fn(async () => []),
  getPublicRequirementBySlug: vi.fn(async () => ({ row: null, similar: [] })),
  listJobApplicantsRecord: vi.fn(async () => []),
  searchJobRecords: vi.fn(async () => ({ items: [], nextCursor: null })),
  getJobRecord: vi.fn(async (_scope: unknown, jobId: string) => ({ id: jobId })),
  rankOpenRequirementsForProfile: vi.fn(async () => [{ id: 'job-1', title: 'Java Developer', score: 90, reasons: ['skills match'], gaps: [], source: 'own' }]),
  suggestRatesRecord: vi.fn(async () => ({ count: 3, min: 80, p25: 80, median: 90, max: 100, currencyNote: 'USD per hour. Based on 3 rate record(s) in your workspace (own team only) — not a market guarantee.', sources: {} })),
  consultantProfileFromResumeText: vi.fn(() => ({ id: 'resume', fullName: 'Pasted resume', title: 'Java Developer', skills: ['java'], location: 'Atlanta, GA', workMode: null, workAuthorization: 'H1B', experienceYears: 8, rateUsd: 95, availability: 'available' })),
  listPublicConsultantRecordsPage: vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 20, pageCount: 1 })),
  listTeamMembers: vi.fn(async () => []),
  resolveTeamScope: vi.fn(async () => ({ teamId: 'team-1', userId: 'actor-1', role: 'member', teamName: 'Acme', domain: 'acme.test', websiteUrl: null, linkedinUrl: null, profileComplete: false })),
  getRecruiterScoreboard: vi.fn(async () => ({ month: '2026-11', previousMonth: '2026-10', rows: [], totals: { submissions: 0, interviews: 0, placements: 0 }, previousTotals: { submissions: 0, interviews: 0, placements: 0 } })),
  getConsultantVendorMatrix: vi.fn(async () => ({ month: '2026-11', rows: [], truncated: false, rowLimit: 5000 })),
  getDashboardSummary: vi.fn(async () => ({})),
  getSubmissionTrend: vi.fn(async () => []),
  getInterviewFunnel: vi.fn(async () => []),
  importSubmissionWorkbook: vi.fn(async () => ({ imported: 3, duplicates: 1, skipped: 0, matched: 2, unmatchedNames: [], sheets: [{ name: 'Jan 2026', imported: 3, duplicates: 1 }], months: ['2026-01'] })),
  importInterviewWorkbook: vi.fn(async () => ({ imported: 2, duplicates: 0, skipped: 1, matched: 2, unmatchedNames: [], sheets: [{ name: 'Jan 2026', imported: 2, duplicates: 0 }] })),
  previewSubmissionImport: vi.fn(async () => ({ sheets: [{ name: 'Jan 2026', isSubmission: true, headers: [], mapping: [], totalRows: 4, newRows: 3, duplicateRows: 1, skipped: 0, unmatched: [], sample: [], warnings: [] }], totals: { totalRows: 4, newRows: 3, duplicateRows: 1, skipped: 0, unmatchedNames: 0 } })),
  previewInterviewImport: vi.fn(async () => ({ sheets: [{ name: 'Jan 2026', isInterview: true, headers: [], mapping: [], totalRows: 3, newRows: 2, duplicateRows: 0, skipped: 1, unmatched: [], sample: [], warnings: [] }], unmatchedNames: [] })),
  listSubmissionRecords: vi.fn(async () => []),
  createInterviewRecord: vi.fn(async () => ({ id: 'interview-1' })),
  listInterviewRecords: vi.fn(async () => []),
  listUpcomingInterviews: vi.fn(async () => []),
  updateInterviewRecord: vi.fn(async () => ({ id: 'interview-1' })),
  previewConsultantWorkbook: vi.fn(async () => ({ sheets: [] })),
  importConsultantWorkbook: vi.fn(async () => ({ sheets: [], tablesCreated: 0 })),
  createTeamRecord: vi.fn(async () => ({ id: 'team-2', name: 'North Bench' })),
  createCompanyMemberRecord: vi.fn(async () => ({ userId: 'user-2', email: 'alicia@acme.test', name: 'Alicia Gomez', productRole: 'bsr', role: 'member' })),
  getCompanyProfileForUser: vi.fn(async () => ({ companyId: 'company-1', companyName: 'Acme', role: 'admin', productRole: null, name: 'Alice Admin', email: 'alice@acme.test' })),
  listInvitationsRecord: vi.fn(async () => [{ id: 'invite-1', email: 'alicia@acme.test', productRole: 'bsr', role: 'member', invitedByName: 'Bob', lastSentAt: new Date(), expiresAt: new Date(), resendCount: 0, state: 'pending' }]),
  createInvitationRecord: vi.fn(async () => ({ id: 'invite-1', email: 'alicia@acme.test', delivery: { status: 'sent' } })),
  revokeInvitationRecord: vi.fn(async () => ({ id: 'invite-1', revoked: true })),
  resendInvitationRecord: vi.fn(async () => ({ id: 'invite-1', email: 'alicia@acme.test', delivery: { status: 'sent' } })),
  issueMcpTokenRecord: vi.fn(async () => ({ id: 'tok-2', token: 'projects_test', role: 'bsr', label: null, createdAt: new Date() })),
  assertTeamCanWrite: vi.fn(async () => undefined),
}))

vi.mock('@/features/candidates/server', () => ({
  createVersionedConsultantRecord: m.createVersionedConsultantRecord,
  upsertVersionedConsultantRecord: m.upsertVersionedConsultantRecord,
  listCandidateRecords: m.listCandidateRecords,
  listConsultantVersionRecords: m.listConsultantVersionRecords,
  findCandidateDuplicates: m.findCandidateDuplicates,
  previewConsultantWorkbook: m.previewConsultantWorkbook,
  importConsultantWorkbook: m.importConsultantWorkbook,
  listPublicConsultantRecordsPage: m.listPublicConsultantRecordsPage,
}))
vi.mock('@/features/requirements/server', () => ({
  createRequirementRecord: m.createRequirementRecord,
  createClientRecord: m.createClientRecord,
  getRequirementRecord: m.getRequirementRecord,
  closeRequirementRecord: m.closeRequirementRecord,
  updateRequirementRecord: m.updateRequirementRecord,
  listRequirementRecords: m.listRequirementRecords,
  listRequirementVersionRecords: m.listRequirementVersionRecords,
}))
vi.mock('@/features/marketplace/server', () => ({
  findRequirementsForConsultant: m.findRequirementsForConsultant,
  submitToOpenRequirement: m.submitToOpenRequirement,
  getSubmissionResume: m.getSubmissionResume,
  listIncomingSubmissions: m.listIncomingSubmissions,
  updateIncomingSubmissionStatus: m.updateIncomingSubmissionStatus,
}))
vi.mock('@/features/alerts/server', () => ({
  dispatchAlertsForCreatedRequirement: m.dispatchAlertsForCreatedRequirement,
  createAlertRecord: m.createAlertRecord,
  listAlertRecords: m.listAlertRecords,
  setAlertActiveRecord: m.setAlertActiveRecord,
  deleteAlertRecord: m.deleteAlertRecord,
  listNotificationRecords: m.listNotificationRecords,
  markNotificationReadRecord: m.markNotificationReadRecord,
  markAllNotificationsReadRecord: m.markAllNotificationsReadRecord,
  updateAlertRecord: m.updateAlertRecord,
}))
vi.mock('@/features/recruiting/server', () => ({
  matchConsultantsForRequirementRecord: m.matchConsultantsForRequirementRecord,
  checkSubmissionEligibilityRecord: m.checkSubmissionEligibilityRecord,
  prepareSubmissionPackageRecord: m.prepareSubmissionPackageRecord,
}))
vi.mock('@/features/submissions/server', () => ({
  updateSubmissionStatusRecord: m.updateSubmissionStatusRecord,
  listDuplicateWarnings: m.listDuplicateWarnings,
  submitToRequirementRecord: m.submitToRequirementRecord,
  listSubmissionRecords: m.listSubmissionRecords,
  importSubmissionWorkbook: m.importSubmissionWorkbook,
  previewSubmissionImport: m.previewSubmissionImport,
}))
vi.mock('@/features/interviews/server', () => ({
  createInterviewRecord: m.createInterviewRecord,
  listInterviewRecords: m.listInterviewRecords,
  listUpcomingInterviews: m.listUpcomingInterviews,
  updateInterviewRecord: m.updateInterviewRecord,
  importInterviewWorkbook: m.importInterviewWorkbook,
  previewInterviewImport: m.previewInterviewImport,
}))
vi.mock('@/features/provenance/server', () => ({
  createConsentProofRecord: m.createConsentProofRecord,
  revokeConsentProofRecord: m.revokeConsentProofRecord,
  exportProvenanceBundle: m.exportProvenanceBundle,
  listConsentProofRecords: m.listConsentProofRecords,
  setCandidateIdentityRecord: m.setCandidateIdentityRecord,
  checkSubmissionHold: m.checkSubmissionHold,
  verifyChain: m.verifyChain,
  verifyBundle: m.verifyBundle,
  importProvenanceBundle: m.importProvenanceBundle,
}))
vi.mock('@/features/provenance', () => ({
  sha256Hex: m.sha256Hex,
  provenanceBundleSchema: z.looseObject({}),
  // Minimal stand-in for the real normalizer: enough for schema refine checks.
  normalizeLinkedinUrl: (value: unknown) => {
    const match = String(value ?? '').trim().match(/(?:^|\/\/)(?:[a-z]+\.)?linkedin\.com\/in\/([^/?#\s]+)/i)
    return match?.[1] ? 'https://www.linkedin.com/in/' + match[1].toLowerCase() : ''
  },
}))
vi.mock('@/features/scoring', () => ({ buildScorePayload: m.buildScorePayload }))
vi.mock('@/features/responses/server', () => ({
  logResponse: m.logResponse,
  listResponses: m.listResponses,
}))
vi.mock('@/features/activity/server', () => ({ appendActivity: m.appendActivity }))
vi.mock('@/features/tenancy/server', () => ({
  getCompanyProfileForUser: m.getCompanyProfileForUser,
}))
vi.mock('@/features/billing/server', () => ({ assertTeamCanWrite: m.assertTeamCanWrite }))
vi.mock('@/features/teams/server', () => ({
  listTeamsForUser: m.listTeamsForUser,
  listTeamMembers: m.listTeamMembers,
  resolveTeamScope: m.resolveTeamScope,
  createTeamRecord: m.createTeamRecord,
  createCompanyMemberRecord: m.createCompanyMemberRecord,
  listInvitationsRecord: m.listInvitationsRecord,
  createInvitationRecord: m.createInvitationRecord,
  revokeInvitationRecord: m.revokeInvitationRecord,
  resendInvitationRecord: m.resendInvitationRecord,
}))
vi.mock('@/features/discovery/server', () => ({
  searchJobRecords: m.searchJobRecords,
  getJobRecord: m.getJobRecord,
  rankOpenRequirementsForProfile: m.rankOpenRequirementsForProfile,
  suggestRatesRecord: m.suggestRatesRecord,
}))
vi.mock('@/features/my-candidates', () => ({
  consultantProfileFromResumeText: m.consultantProfileFromResumeText,
}))
vi.mock('@/features/candidates/public', () => ({
  listPublicConsultantRecordsPage: m.listPublicConsultantRecordsPage,
}))
vi.mock('@/features/reporting/server', () => ({
  getDashboardSummary: m.getDashboardSummary,
  getSubmissionTrend: m.getSubmissionTrend,
  getInterviewFunnel: m.getInterviewFunnel,
  getRecruiterScoreboard: m.getRecruiterScoreboard,
  getConsultantVendorMatrix: m.getConsultantVendorMatrix,
}))
vi.mock('./token-store', () => ({
  issueMcpTokenRecord: m.issueMcpTokenRecord,
  listMcpTokenRecords: vi.fn(async () => []),
  revokeMcpTokenRecord: vi.fn(async () => ({ id: 'tok-1', revokedAt: new Date() })),
  drizzleMcpTokenStore: { findByTokenHash: vi.fn(async () => null) },
  hashToken: (t: string) => t + '-hash',
}))
vi.mock('@/api/public', () => ({
  listPublicRequirements: m.listPublicRequirements,
  getPublicRequirementBySlug: m.getPublicRequirementBySlug,
}))
vi.mock('@/features/seeker/server', () => ({
  listJobApplicantsRecord: m.listJobApplicantsRecord,
}))
import { registerTools } from './tools/index'

type ToolResult = {
  content: Array<{ type: string; text?: string }>
  isError?: boolean
  _meta?: Record<string, unknown>
}

type CapturedTool = {
  config: {
    inputSchema?: { shape?: Record<string, unknown> }
    outputSchema?: unknown
    annotations?: { destructiveHint?: boolean; readOnlyHint?: boolean; openWorldHint?: boolean }
    _meta?: Record<string, unknown>
  }
  handler: (args: unknown, extra: unknown) => Promise<ToolResult>
}

const ALL_TOOLS = [
  'upsert_vendor_contact', 'list_vendor_contacts', 'get_hotlist', 'find_bench_opportunities', 'daily_bench_briefing', 'match_consultants_for_requirement', 'match_consultants_for_job', 'check_submission_eligibility', 'prepare_submission_package',
  // company membership and credentials
  'whoami', 'get_profile', 'list_company_members', 'list_team_members', 'get_team_profile', 'issue_access_token', 'list_access_tokens', 'list_invitations', 'create_invitation', 'revoke_invitation', 'resend_invitation',
  'revoke_access_token', 'create_member', 'create_team', 'list_my_teams', 'create_client', 'list_clients',
  // marketplace
  'post_requirement', 'post_job',
  'prepare_hotlist_email', 'update_requirement', 'update_job', 'post_consultant', 'find_requirements_for_consultant', 'find_jobs_for_consultant',
  'submit_to_open_requirement', 'submit_to_open_job', 'list_incoming_submissions', 'get_submission_resume',
  'update_incoming_submission_status',
  // bench and requirements
  'upsert_consultant', 'attach_resume', 'get_consultant', 'update_consultant',
  'assign_consultant', 'list_consultant_versions', 'list_benches', 'create_bench', 'search_consultants', 'list_consultants',
  'create_requirement', 'create_job', 'get_requirement', 'get_job', 'close_requirement', 'close_job',
  'list_requirement_versions', 'list_job_versions', 'list_requirements', 'list_jobs', 'search_jobs', 'search_requirements_by_resume', 'suggest_rate', 'request_resume',
  // authorization, submission and rates
  'record_authorization', 'revoke_authorization', 'list_authorizations', 'list_expiring_authorizations', 'create_submission', 'shortlist',
  'update_submission_status', 'list_submissions', 'check_duplicate', 'query_conflicts',
  'log_response', 'confirm_rate', 'list_rates', 'record_identity_claim',
  // interviews and alerts
  'schedule_interview', 'list_interviews', 'upcoming_interviews', 'update_interview',
  'cancel_interview', 'create_alert', 'list_alerts', 'update_alert', 'set_alert_active', 'delete_alert',
  'list_notifications', 'mark_notification_read', 'mark_all_notifications_read',
  // reporting and activity
  'dashboard_summary', 'submission_trend', 'interview_funnel', 'get_scoreboard', 'get_vendor_matrix', 'list_activity',
  // consent, registry and provenance
  'grant_consent', 'revoke_consent', 'view_my_provenance', 'publish_fingerprint', 'withdraw_fingerprint',
  'list_registry_shares', 'export_provenance', 'health', 'backup_manifest',
  'verify_chain_all', 'verify_integrity', 'place_legal_hold', 'release_legal_hold',
  'set_retention', 'retention_report', 'export_team_bundle', 'list_legal_holds',
  'list_retention', 'set_client_export_template', 'export_client_submissions',
  'search_public_requirements', 'search_public_jobs', 'get_public_job', 'search_public_consultants',
  'list_job_applicants', 'calculate_c2c_rate', 'calculate_w2_salary',
  // consultant workbook import
  'preview_consultant_import', 'import_consultant_workbook', 'import_submissions_workbook', 'import_interviews_workbook', 'preview_submissions_import', 'preview_interviews_import',
  // cross-firm provenance
  'verify_provenance_bundle', 'import_provenance_bundle',
] as const

const TR_ONLY = [
  'create_requirement',
  'create_job',
  'post_job',
  'update_job',
  'close_job',
  'list_job_versions',
  'update_requirement',
  'search_consultants',
  'request_resume',
  'shortlist',
  'update_submission_status',
  'query_conflicts',
] as const

type TokenStamps = { tokenExpiresAt?: string | null; tokenLastUsedAt?: string | null }

function actorFor(role: McpRole, companyRole: 'admin' | 'member' = 'member', tokenStamps?: TokenStamps) {
  return {
    teamId: 'team-1',
    actorId: 'actor-1',
    role,
    scope: { teamId: 'team-1', userId: 'actor-1', role: companyRole },
    ...tokenStamps,
  }
}

function contextFor(role: McpRole | null, companyRole: 'admin' | 'member' = 'member', tokenStamps?: TokenStamps) {
  return {
    resolveMcpActor: vi.fn(async () => (role === null ? null : actorFor(role, companyRole, tokenStamps))),
  }
}

function harness(role: McpRole | null, companyRole: 'admin' | 'member' = 'member', tokenStamps?: TokenStamps) {
  const captured = new Map<string, CapturedTool>()
  const server = {
    registerTool(name: string, config: CapturedTool['config'], handler: CapturedTool['handler']) {
      captured.set(name, { config, handler })
      return { enable() {}, disable() {}, remove() {} }
    },
  } as unknown as McpServer
  const ctx = contextFor(role, companyRole, tokenStamps)
  registerTools(server, ctx)
  return { captured, ctx }
}

async function call(captured: Map<string, CapturedTool>, name: string, args: unknown = {}) {
  const tool = captured.get(name)
  if (!tool) throw new Error('Tool was not registered: ' + name)
  // SDK v2 handler context shape: request-scoped helpers nest under mcpReq.
  const ctx = {
    mcpReq: {
      id: 1,
      method: 'tools/call',
      signal: new AbortController().signal,
      notify: vi.fn(),
      send: vi.fn(),
      requestState: () => undefined,
    },
  }
  return tool.handler(args, ctx)
}

describe('registerTools', () => {
  beforeEach(() => vi.clearAllMocks())

  it('registers the complete BSR/TR/consultant/operator/seeker tool surface', () => {
    const { captured } = harness('bsr')
    expect([...captured.keys()].sort()).toEqual([...ALL_TOOLS].sort())
  })

  it('declares per-tool securitySchemes for ChatGPT OAuth (read vs write scopes)', () => {
    const { captured } = harness('bsr')
    const readMeta = captured.get('whoami')?.config._meta?.securitySchemes as Array<{ type: string; scopes: string[] }> | undefined
    expect(readMeta).toEqual([{ type: 'oauth2', scopes: ['projects.read'] }])
    const writeMeta = captured.get('create_submission')?.config._meta?.securitySchemes as Array<{ type: string; scopes: string[] }> | undefined
    expect(writeMeta?.[0]?.type).toBe('oauth2')
    expect(writeMeta?.[0]?.scopes).toContain('projects.write')
  })

  it('gates write tools on billing before running them', async () => {
    const { captured } = harness('tr')
    const result = await call(captured, 'create_requirement', {
      title: 'Need engineer', clientId: 'client-1', source: 'test',
    })
    expect(result.isError).not.toBe(true)
    expect(m.assertTeamCanWrite).toHaveBeenCalledOnce()
    expect(m.assertTeamCanWrite).toHaveBeenCalledWith({ teamId: 'team-1', userId: 'actor-1', role: 'member' })
    expect(m.createRequirementRecord).toHaveBeenCalledOnce()
  })

  it('does not gate read tools', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'list_jobs', { q: 'java', status: 'open' })
    expect(result.isError).not.toBe(true)
    expect(m.assertTeamCanWrite).not.toHaveBeenCalled()
  })

  it('surfaces billing rejection as a tool error and never calls the service', async () => {
    m.assertTeamCanWrite.mockRejectedValueOnce(new Error('This workspace is read-only because its trial has ended'))
    const { captured } = harness('tr')
    const result = await call(captured, 'create_requirement', {
      title: 'Need engineer', clientId: 'client-1', source: 'test',
    })
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toMatch(/read-only/)
    expect(m.createRequirementRecord).not.toHaveBeenCalled()
  })

  it('passes the gate check for actors without a team scope', async () => {
    const captured = new Map<string, CapturedTool>()
    const server = {
      registerTool(name: string, config: CapturedTool['config'], handler: CapturedTool['handler']) {
        captured.set(name, { config, handler })
        return { enable() {}, disable() {}, remove() {} }
      },
    } as unknown as McpServer
    registerTools(server, {
      resolveMcpActor: vi.fn(async () => ({ teamId: 'team-1', actorId: 'actor-1', role: 'tr' as const })),
    })
    const result = await call(captured, 'create_requirement', {
      title: 'Need engineer', clientId: 'client-1', source: 'test',
    })
    expect(result.isError).not.toBe(true)
    expect(m.assertTeamCanWrite).not.toHaveBeenCalled()
    expect(m.createRequirementRecord).toHaveBeenCalledOnce()
  })

  it('exempts create_team from the billing gate while blocking normal writes for the same actor', async () => {
    m.assertTeamCanWrite.mockRejectedValue(new Error('This workspace is read-only because its trial has ended'))
    try {
      const { captured } = harness('bsr')
      const created = await call(captured, 'create_team', { name: 'North Bench' })
      expect(created.isError).not.toBe(true)
      expect(m.assertTeamCanWrite).not.toHaveBeenCalled()
      expect(m.createTeamRecord).toHaveBeenCalledWith('actor-1', { name: 'North Bench' })

      const blocked = await call(harness('tr').captured, 'create_requirement', {
        title: 'Need engineer', clientId: 'client-1', source: 'test',
      })
      expect(blocked.isError).toBe(true)
      expect(blocked.content[0]?.text).toMatch(/read-only/)
      expect(m.assertTeamCanWrite).toHaveBeenCalledOnce()
      expect(m.createRequirementRecord).not.toHaveBeenCalled()
    } finally {
      m.assertTeamCanWrite.mockReset()
      m.assertTeamCanWrite.mockResolvedValue(undefined)
    }
  })

  it('carries mcp/www_authenticate metadata on missing-token errors when a public base URL is configured', async () => {
    const previous = process.env.MCP_PUBLIC_BASE_URL
    process.env.MCP_PUBLIC_BASE_URL = 'https://projects.example.test'
    try {
      const { captured } = harness(null)
      const result = await call(captured, 'whoami', {})
      expect(result.isError).toBe(true)
      const challenge = result._meta?.['mcp/www_authenticate'] as string[] | undefined
      expect(Array.isArray(challenge)).toBe(true)
      expect(challenge?.[0]).toContain('resource_metadata="https://projects.example.test/.well-known/oauth-protected-resource"')
      expect(challenge?.[0]).toContain('scope="projects.read projects.write"')
      expect(challenge?.[0]).toContain('error="invalid_token"')
    } finally {
      if (previous === undefined) delete process.env.MCP_PUBLIC_BASE_URL
      else process.env.MCP_PUBLIC_BASE_URL = previous
    }
  })

  it('declares an outputSchema on every tool and marks consequential writes destructive', () => {
    const { captured } = harness('bsr')
    for (const [name, tool] of captured) {
      expect(tool.config.outputSchema, name).toBeDefined()
    }
    expect(captured.get('create_submission')?.config.annotations).toMatchObject({ destructiveHint: true })
    expect(captured.get('whoami')?.config.annotations).toMatchObject({ destructiveHint: false })
    // Plugin guidelines §6.3: explicit hints on every tool, accurate per behavior.
    for (const [name, tool] of captured) {
      expect(tool.config.annotations?.readOnlyHint, name).toBeTypeOf('boolean')
      expect(tool.config.annotations?.destructiveHint, name).toBeTypeOf('boolean')
      expect(tool.config.annotations?.openWorldHint, name).toBe(false)
      if (tool.config.annotations?.readOnlyHint) {
        expect(tool.config.annotations.destructiveHint, name).toBe(false)
      }
    }
    expect(captured.get('cancel_interview')?.config.annotations).toMatchObject({ destructiveHint: true })
    expect(captured.get('revoke_invitation')?.config.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false })
    expect(captured.get('resend_invitation')?.config.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false })
    // update_alert overwrites alert criteria in place (merges omitted fields
    // from the current alert), like update_consultant/update_interview.
    expect(captured.get('update_alert')?.config.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false })
    // Marking read (single or bulk) flips a flag but destroys no records —
    // both siblings are writes, neither is destructive.
    expect(captured.get('mark_notification_read')?.config.annotations).toMatchObject({ destructiveHint: false, readOnlyHint: false })
    expect(captured.get('mark_all_notifications_read')?.config.annotations).toMatchObject({ destructiveHint: false, readOnlyHint: false })
    expect(captured.get('prepare_submission_package')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('export_provenance')?.config.annotations).toMatchObject({ readOnlyHint: true })
    // Audited against run() behavior (2026-12-16): each pin below matches
    // the service calls the tool actually makes.
    // prepare_hotlist_email inserts draft communicationMessage rows — a write.
    expect(captured.get('prepare_hotlist_email')?.config.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    // Previews parse + compare against existing rows only.
    expect(captured.get('preview_consultant_import')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('preview_submissions_import')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('preview_interviews_import')?.config.annotations).toMatchObject({ readOnlyHint: true })
    // Exports/backup build bundles from selects; they persist nothing.
    expect(captured.get('backup_manifest')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('export_team_bundle')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('export_client_submissions')?.config.annotations).toMatchObject({ readOnlyHint: true })
    // Pure scoring/computation over reads (MCP search-by-resume records no metric, unlike the web twin).
    expect(captured.get('search_requirements_by_resume')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('suggest_rate')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('request_resume')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('daily_bench_briefing')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('get_profile')?.config._meta).toMatchObject({ 'openai/profile': true })
  })

  it('returns tool tracing metadata on success', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'list_consultants', {})
    expect(result.isError).not.toBe(true)
    expect(result._meta).toMatchObject({ tool: 'list_consultants', activityId: 'activity-1' })
  })

  it('refuses a TR-only tool when the token role is bsr', async () => {
    const { captured } = harness('bsr')
    for (const name of TR_ONLY) {
      const result = await call(captured, name, {})
      expect(result.isError, name).toBe(true)
      expect(result.content[0]?.text, name).toMatch(/role|not permitted|denied/i)
    }
    expect(m.createRequirementRecord).not.toHaveBeenCalled()
  })

  it('never reads the role from tool arguments', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'upsert_consultant', {
      benchId: 'bench-1', fullName: 'Jane Doe', title: 'Engineer', source: 'test',
      resumeText: 'resume', role: 'operator',
    })
    expect(result.isError).toBe(true)
    expect(m.upsertVersionedConsultantRecord).not.toHaveBeenCalled()
    expect(m.createVersionedConsultantRecord).not.toHaveBeenCalled()
  })

  it('rejects client-supplied teamId and ownerId on every mutating tool', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'create_submission', {
      candidateId: 'c1', requirementId: 'r1', teamId: 'team-evil', ownerId: 'owner-evil',
    })
    expect(result.isError).toBe(true)
    expect(m.submitToRequirementRecord).not.toHaveBeenCalled()
  })

  it('rejects a missing token before any service runs', async () => {
    const { captured, ctx } = harness(null)
    const result = await call(captured, 'create_requirement', {
      title: 'Need engineer', clientId: 'client-1', source: 'test',
    })
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toMatch(/token|unauthor/i)
    expect(ctx.resolveMcpActor).toHaveBeenCalledOnce()
    expect(m.createRequirementRecord).not.toHaveBeenCalled()
    expect(m.appendActivity).not.toHaveBeenCalled()
  })

  it('Zod-validates the input of every registered tool', async () => {
    const { captured } = harness('operator')
    for (const name of ALL_TOOLS) {
      const result = await call(captured, name, { teamId: 'evil', ownerId: 'evil', role: 'operator', unexpected: true })
      expect(result.isError, name).toBe(true)
    }
  })

  it('passes a validated, team-scoped input to the service on the happy path', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'upsert_consultant', {
      benchId: 'bench-1', fullName: 'Jane Doe', title: 'Engineer', source: 'test',
      skills: ['typescript'], resumeText: 'resume text',
      linkedinUrl: 'https://www.linkedin.com/in/jane-doe', email: 'jane@example.com',
    })
    expect(result.isError).not.toBe(true)
    expect(m.upsertVersionedConsultantRecord).toHaveBeenCalledOnce()
    expect(m.createVersionedConsultantRecord).not.toHaveBeenCalled()
    const [scope, input] = m.upsertVersionedConsultantRecord.mock.calls[0] as unknown as [Record<string, unknown>, Record<string, unknown>]
    expect(input.linkedinUrl).toBe('https://www.linkedin.com/in/jane-doe')
    expect(input.email).toBe('jane@example.com')
    expect(scope.teamId).toBe('team-1')
    expect(scope.userId).toBe('actor-1')
    expect(input.fullName).toBe('Jane Doe')
    expect(input).not.toHaveProperty('teamId')
    expect(m.appendActivity).toHaveBeenCalledOnce()
  })

  it('lets a tr token create a requirement', async () => {
    const { captured } = harness('tr')
    const result = await call(captured, 'create_requirement', {
      title: 'Need engineer', clientId: 'client-1', source: 'test',
    })
    expect(result.isError).not.toBe(true)
    expect(m.createRequirementRecord).toHaveBeenCalledOnce()
  })

  it('job aliases share the original schema and annotations', () => {
    const { captured } = harness('tr')
    const pairs: Array<[string, string]> = [
      ['post_job', 'post_requirement'],
      ['update_job', 'update_requirement'],
      ['find_jobs_for_consultant', 'find_requirements_for_consultant'],
      ['submit_to_open_job', 'submit_to_open_requirement'],
      ['create_job', 'create_requirement'],
      ['close_job', 'close_requirement'],
      ['list_job_versions', 'list_requirement_versions'],
      ['list_jobs', 'list_requirements'],
      ['search_public_jobs', 'search_public_requirements'],
      ['match_consultants_for_job', 'match_consultants_for_requirement'],
    ]
    for (const [alias, original] of pairs) {
      expect(captured.get(alias)?.config.inputSchema, alias).toBe(
        captured.get(original)?.config.inputSchema,
      )
      expect(captured.get(alias)?.config.annotations, alias).toEqual(
        captured.get(original)?.config.annotations,
      )
    }
    expect(captured.get('close_job')?.config.annotations).toMatchObject({ destructiveHint: true })
    expect(captured.get('submit_to_open_job')?.config.annotations).toMatchObject({ destructiveHint: true })
    expect(captured.get('get_job')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('list_job_versions')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('list_jobs')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('search_public_jobs')?.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(captured.get('match_consultants_for_job')?.config.annotations).toMatchObject({ readOnlyHint: true })
  })

  it('create_job passes the same input to createRequirementRecord as create_requirement', async () => {
    const { captured } = harness('tr')
    const result = await call(captured, 'create_job', {
      title: 'Need engineer', clientId: 'client-1', source: 'test',
    })
    expect(result.isError).not.toBe(true)
    expect(m.createRequirementRecord).toHaveBeenCalledOnce()
    const [scope, input] = m.createRequirementRecord.mock.calls[0] as unknown as [Record<string, unknown>, Record<string, unknown>]
    expect(scope.teamId).toBe('team-1')
    expect(input).toMatchObject({ title: 'Need engineer', clientId: 'client-1', source: 'test' })
    expect(m.dispatchAlertsForCreatedRequirement).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1' }),
      'requirement-1',
    )
  })

  it('get_job, close_job and list_job_versions pass the same input as their originals', async () => {
    const { captured } = harness('tr')
    expect((await call(captured, 'get_job', { requirementId: 'requirement-1' })).isError).not.toBe(true)
    expect(m.getRequirementRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      'requirement-1',
    )
    expect((await call(captured, 'close_job', { requirementId: 'requirement-1' })).isError).not.toBe(true)
    expect(m.closeRequirementRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1' }),
      'requirement-1',
      'closed',
    )
    expect((await call(captured, 'list_job_versions', { requirementId: 'requirement-1' })).isError).not.toBe(true)
    expect(m.listRequirementVersionRecords).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1' }),
      'requirement-1',
    )
  })

  it('post_job and update_job pass the same input as their originals', async () => {
    const { captured } = harness('tr')
    const posted = await call(captured, 'post_job', {
      rawText:
        'Senior Java Developer. Must have Java, Spring Boot and PostgreSQL. Hybrid in Atlanta, GA. Rate $95/hr. H1B accepted. 8+ years.',
      clientName: 'Acme',
    })
    expect(posted.isError).not.toBe(true)
    expect(m.createClientRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1' }),
      { name: 'Acme', kind: 'client' },
    )
    expect(m.createRequirementRecord).toHaveBeenCalledOnce()
    const [, created] = m.createRequirementRecord.mock.calls[0] as unknown as [unknown, Record<string, unknown>]
    expect(created).toMatchObject({ clientId: 'client-1', source: 'mcp', isPublic: true, status: 'open' })

    const updated = await call(captured, 'update_job', {
      requirementId: 'requirement-1',
      title: 'Senior Java Developer',
      rawText:
        'Senior Java Developer. Must have Java, Spring Boot and PostgreSQL. Hybrid in Atlanta, GA. Rate $95/hr. H1B accepted. 8+ years.',
    })
    expect(updated.isError).not.toBe(true)
    expect(m.updateRequirementRecord).toHaveBeenCalledOnce()
    const [scope, requirementId, patch] = m.updateRequirementRecord.mock.calls[0] as unknown as [
      Record<string, unknown>,
      string,
      Record<string, unknown>,
    ]
    expect(scope.teamId).toBe('team-1')
    expect(requirementId).toBe('requirement-1')
    expect(patch).toMatchObject({ title: expect.stringContaining('Java') })
  })

  it('find_jobs_for_consultant and submit_to_open_job pass the same input as their originals', async () => {
    const { captured } = harness('bsr')
    const found = await call(captured, 'find_jobs_for_consultant', { candidateId: 'consultant-1', q: 'java' })
    expect(found.isError).not.toBe(true)
    expect(m.findRequirementsForConsultant).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      { candidateId: 'consultant-1', q: 'java', limit: 20 },
    )
    const submitted = await call(captured, 'submit_to_open_job', {
      candidateId: 'consultant-1', requirementId: 'requirement-1',
    })
    expect(submitted.isError).not.toBe(true)
    expect(m.submitToOpenRequirement).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1' }),
      expect.objectContaining({ candidateId: 'consultant-1', requirementId: 'requirement-1' }),
    )

    // Roles are inherited: a tr token is refused for the bsr aliases.
    const trHarness = harness('tr')
    for (const name of ['find_jobs_for_consultant', 'submit_to_open_job']) {
      const refused = await call(trHarness.captured, name, {})
      expect(refused.isError, name).toBe(true)
      expect(refused.content[0]?.text, name).toMatch(/role|not permitted|denied/i)
    }
  })

  it('lets a company admin create a member and issue their first token', async () => {
    const { captured } = harness('bsr', 'admin')
    const result = await call(captured, 'create_member', {
      name: 'Alicia Gomez', email: 'alicia@acme.test', productRole: 'bsr',
    })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('firstMcpToken')
    expect(m.createCompanyMemberRecord).toHaveBeenCalledOnce()
    const [scope, input] = m.createCompanyMemberRecord.mock.calls[0] as unknown as [Record<string, unknown>, Record<string, unknown>]
    expect(scope.role).toBe('admin')
    expect(input).toMatchObject({ email: 'alicia@acme.test', productRole: 'bsr' })
    expect(m.issueMcpTokenRecord).toHaveBeenCalledOnce()
  })

  it('create_member without a desk forwards undefined and issues an employer first token', async () => {
    const { captured } = harness('bsr', 'admin')
    const result = await call(captured, 'create_member', {
      name: 'Sam Shah', email: 'sam@acme.test',
    })
    expect(result.isError).not.toBe(true)
    expect(m.createCompanyMemberRecord).toHaveBeenCalledOnce()
    const [, input] = m.createCompanyMemberRecord.mock.calls[0] as unknown as [Record<string, unknown>, Record<string, unknown>]
    expect(input).toMatchObject({ email: 'sam@acme.test' })
    expect(input.productRole).toBeUndefined()
    const [, issued] = m.issueMcpTokenRecord.mock.calls[0] as unknown as [Record<string, unknown>, Record<string, unknown>]
    expect(issued.role).toBe('employer')
  })

  it('create_member rejects a garbage desk', async () => {
    const { captured } = harness('bsr', 'admin')
    for (const desk of ['owner', 'employer', 'admin']) {
      const result = await call(captured, 'create_member', {
        name: 'X Y', email: 'x@acme.test', productRole: desk,
      })
      expect(result.isError, desk).toBe(true)
    }
    expect(m.createCompanyMemberRecord).not.toHaveBeenCalled()
    expect(m.issueMcpTokenRecord).not.toHaveBeenCalled()
  })

  it('lets the caller create a team', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'create_team', { name: 'North Bench' })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('North Bench')
    expect(m.createTeamRecord).toHaveBeenCalledWith('actor-1', { name: 'North Bench' })
  })

  it('lets a company-admin bsr token work the tr side, but not operator/consultant tools', async () => {
    const { captured } = harness('bsr', 'admin')
    const created = await call(captured, 'create_requirement', {
      title: 'Need engineer', clientId: 'client-1', source: 'test',
    })
    expect(created.isError).not.toBe(true)
    expect(m.createRequirementRecord).toHaveBeenCalledOnce()

    const health = await call(captured, 'health', {})
    expect(health.isError).toBe(true)

    const consent = await call(captured, 'grant_consent', { clientName: 'Acme', validFrom: '2026-01-01T00:00:00Z' })
    expect(consent.isError).toBe(true)
    expect(m.createConsentProofRecord).not.toHaveBeenCalled()
  })

  it('lets a bsr token search public requirements', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'search_public_requirements', { q: 'engineer' })
    expect(result.isError).not.toBe(true)
    expect(m.listPublicRequirements).toHaveBeenCalled()
  })

  it('list_jobs, match_consultants_for_job and search_public_jobs pass the same input as their originals', async () => {
    const { captured } = harness('bsr')

    const listed = await call(captured, 'list_jobs', { q: 'java', status: 'open' })
    expect(listed.isError).not.toBe(true)
    expect(m.listRequirementRecords).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1' }),
      { q: 'java', status: 'open' },
    )

    const matched = await call(captured, 'match_consultants_for_job', { requirementId: 'requirement-1' })
    expect(matched.isError).not.toBe(true)
    expect(m.matchConsultantsForRequirementRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1' }),
      { requirementId: 'requirement-1', limit: 20, includeUnavailable: false, minScore: 1 },
    )

    const seekerHarness = harness('seeker')
    const searched = await call(seekerHarness.captured, 'search_public_jobs', { q: 'engineer' })
    expect(searched.isError).not.toBe(true)
    expect(m.listPublicRequirements).toHaveBeenCalledWith(expect.objectContaining({
      q: 'engineer',
      company: '',
      employmentType: 'all',
      limit: 20,
    }))

    // Roles inherited from originals: operator is refused for list_jobs /
    // match_consultants_for_job; public search is open to consultants but
    // still closed to registry peers.
    const operatorHarness = harness('operator')
    for (const name of ['list_jobs', 'match_consultants_for_job']) {
      const refused = await call(operatorHarness.captured, name, {})
      expect(refused.isError, name).toBe(true)
      expect(refused.content[0]?.text, name).toMatch(/role|not permitted|denied/i)
    }
    const consultantHarness = harness('consultant')
    expect((await call(consultantHarness.captured, 'search_public_jobs', {})).isError).not.toBe(true)
    const registryHarness = harness('registry_peer')
    const refusedSearch = await call(registryHarness.captured, 'search_public_jobs', {})
    expect(refusedSearch.isError).toBe(true)
    expect(refusedSearch.content[0]?.text).toMatch(/role|not permitted|denied/i)
  })

  it('updates a requirement from revised raw JD text', async () => {
    const { captured } = harness('tr')
    const result = await call(captured, 'update_requirement', {
      requirementId: 'requirement-1',
      title: 'Senior Java Developer',
      rawText:
        'Senior Java Developer. Must have Java, Spring Boot and PostgreSQL. Hybrid in Atlanta, GA. Rate $95/hr. H1B accepted. 8+ years.',
    })
    expect(result.isError).not.toBe(true)
    expect(m.updateRequirementRecord).toHaveBeenCalledOnce()
    const [scope, requirementId, patch] = m.updateRequirementRecord.mock.calls[0] as unknown as [
      Record<string, unknown>,
      string,
      Record<string, unknown>,
    ]
    expect(scope.teamId).toBe('team-1')
    expect(requirementId).toBe('requirement-1')
    expect(patch).toMatchObject({ title: expect.stringContaining('Java') })
    expect(patch).not.toHaveProperty('teamId')
    expect(patch).not.toHaveProperty('version')
  })

  it('lets a seeker search only public requirements across teams', async () => {
    m.listPublicRequirements.mockResolvedValueOnce([
      { id: 'public-1', title: 'Public role', skills: [], location: 'Texas', workMode: 'remote', employmentType: 'c2c', rateUsd: 85, experienceMin: 5, experienceMax: null, description: null, expiresAt: null, publishedAt: null },
    ] as never)
    const { captured } = harness('seeker')
    const result = await call(captured, 'search_public_requirements', { q: 'engineer', state: 'Texas', workMode: 'remote' })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('public-1')
    expect(m.listPublicRequirements).toHaveBeenCalledWith(expect.objectContaining({
      q: 'engineer',
      company: '',
      location: 'Texas',
      workMode: 'remote',
      employmentType: 'all',
      minRate: null,
      maxRate: null,
      limit: 20,
    }))
    expect(m.listRequirementRecords).not.toHaveBeenCalled()
  })

  it('search_jobs passes discovery filters to searchJobRecords (bsr and employer)', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'search_jobs', { q: 'java', state: 'GA', workMode: 'remote' })
    expect(result.isError).not.toBe(true)
    expect(m.searchJobRecords).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      expect.objectContaining({
        q: 'java', state: 'GA', workMode: 'remote', status: 'all', posted: 'any', availability: 'all', limit: 50,
      }),
    )

    const employer = harness('employer')
    expect((await call(employer.captured, 'search_jobs', {})).isError).not.toBe(true)
  })

  it('get_job reads the discovery projection by id for bsr and employer tokens', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'get_job', { id: 'job-1' })
    expect(result.isError).not.toBe(true)
    expect(m.getJobRecord).toHaveBeenCalledWith(expect.objectContaining({ teamId: 'team-1' }), 'job-1')
    expect(m.getRequirementRecord).not.toHaveBeenCalled()

    const employer = harness('employer')
    expect((await call(employer.captured, 'get_job', { id: 'job-2' })).isError).not.toBe(true)
  })

  it('get_public_job reads one public job by slug or id plus similar jobs (seeker and consultant allowed)', async () => {
    m.getPublicRequirementBySlug.mockResolvedValueOnce({
      row: { id: 'job-1', slug: 'java-dev-acme', title: 'Java Developer', skills: ['java'] },
      similar: [{ id: 'job-2', slug: 'java-lead-beta', title: 'Java Lead', skills: ['java'] }],
    } as never)
    const { captured } = harness('seeker')
    const result = await call(captured, 'get_public_job', { slugOrId: 'java-dev-acme' })
    expect(result.isError).not.toBe(true)
    expect(m.getPublicRequirementBySlug).toHaveBeenCalledWith('java-dev-acme')
    const payload = JSON.parse(result.content[0]?.text ?? '{}')
    expect(payload.job.id).toBe('job-1')
    expect(payload.similar[0].id).toBe('job-2')
    expect(m.listRequirementRecords).not.toHaveBeenCalled()

    const consultant = harness('consultant')
    expect((await call(consultant.captured, 'get_public_job', { slugOrId: '006f1f26-0000-4000-8000-000000000000' })).isError).toBe(true)
    expect(m.getPublicRequirementBySlug).toHaveBeenCalledWith('006f1f26-0000-4000-8000-000000000000')

    m.getPublicRequirementBySlug.mockResolvedValueOnce({ row: null, similar: [] } as never)
    const missing = await call(captured, 'get_public_job', { slugOrId: 'closed-job' })
    expect(missing.isError).toBe(true)
    expect(missing.content[0]?.text).toMatch(/not found/i)
  })

  it('list_job_applicants is team-scoped to the caller employer and paginates', async () => {
    m.listJobApplicantsRecord.mockResolvedValueOnce([
      { id: 'app-1', applicantName: 'Jane Doe', applicantEmail: 'jane@example.com', requirementId: 'req-1', jobTitle: 'Java Developer', jobSlug: 'java-dev', note: 'Interested', appliedAt: '2026-12-16T10:00:00.000Z' },
      { id: 'app-2', applicantName: 'Sam Shah', applicantEmail: 'sam@example.com', requirementId: 'req-1', jobTitle: 'Java Developer', jobSlug: 'java-dev', note: null, appliedAt: '2026-12-15T10:00:00.000Z' },
    ] as never)
    const employer = harness('employer')
    const result = await call(employer.captured, 'list_job_applicants', { requirementId: 'req-1', limit: 1 })
    expect(result.isError).not.toBe(true)
    expect(m.listJobApplicantsRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      { requirementId: 'req-1' },
    )
    const payload = JSON.parse(result.content[0]?.text ?? '{}')
    expect(payload.items).toHaveLength(1)
    expect(payload.items[0].applicantName).toBe('Jane Doe')
    expect(payload.totalCount).toBe(2)
    expect(payload.hasMore).toBe(true)

    const bsr = harness('bsr')
    expect((await call(bsr.captured, 'list_job_applicants', {})).isError).not.toBe(true)
    expect(m.listJobApplicantsRecord).toHaveBeenLastCalledWith(
      expect.objectContaining({ teamId: 'team-1' }),
      { requirementId: null },
    )

    for (const role of ['seeker', 'consultant', 'operator'] as const) {
      expect((await call(harness(role).captured, 'list_job_applicants', {})).isError, role).toBe(true)
    }
  })

  it('calculates C2C and W2 rates as read-only tools', async () => {
    const { captured } = harness('bsr')
    const c2c = await call(captured, 'calculate_c2c_rate', { annualSalary: 120000 })
    expect(c2c.isError).not.toBe(true)
    expect(JSON.parse(c2c.content[0]?.text ?? '{}')).toMatchObject({
      billableHours: 2080,
      effectiveAnnualCost: 120000,
      salaryHourly: 57.69,
      hourlyRate: 57.69,
    })
    const w2 = await call(harness('employer').captured, 'calculate_w2_salary', { hourlyRate: 60 })
    expect(w2.isError).not.toBe(true)
    expect(JSON.parse(w2.content[0]?.text ?? '{}')).toMatchObject({ hourlyRate: 60, salaryHourly: 60 })
    expect(captured.get('calculate_c2c_rate')?.config.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    })
    expect((await call(harness('operator').captured, 'calculate_c2c_rate', { annualSalary: 1 })).isError).toBe(true)
  })

  it('lets a seeker search public consultants without team records', async () => {
    const { captured } = harness('seeker')
    const result = await call(captured, 'search_public_consultants', { q: 'engineer', skills: 'java', mode: 'remote' })
    expect(result.isError).not.toBe(true)
    expect(m.listPublicConsultantRecordsPage).toHaveBeenCalledWith(
      { q: 'engineer', skills: 'java', mode: 'remote', visa: '', state: '', city: '', minRate: '' },
      1,
      20,
    )
  })

  it('lists team members and reads the team profile from the caller scope', async () => {
    const { captured } = harness('bsr')
    expect((await call(captured, 'list_team_members', {})).isError).not.toBe(true)
    expect(m.listTeamMembers).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
    )
    const profile = await call(captured, 'get_team_profile', {})
    expect(profile.isError).not.toBe(true)
    expect(profile.content[0]?.text).toContain('Acme')
    expect(m.resolveTeamScope).toHaveBeenCalledWith('actor-1')

    const employer = harness('employer')
    expect((await call(employer.captured, 'get_team_profile', {})).isError).not.toBe(true)
    expect((await call(employer.captured, 'list_team_members', {})).isError).not.toBe(true)
  })

  it('get_scoreboard passes the month to getRecruiterScoreboard and defaults to the current month (employer allowed)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'get_scoreboard', { month: '2026-11' })
    expect(result.isError).not.toBe(true)
    expect(m.getRecruiterScoreboard).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      { month: '2026-11' },
    )

    expect((await call(employer.captured, 'get_scoreboard', {})).isError).not.toBe(true)
    const [, defaulted] = m.getRecruiterScoreboard.mock.calls[1] as unknown as [unknown, { month: string }]
    expect(defaulted.month).toMatch(/^\d{4}-\d{2}$/)
  })

  it('get_vendor_matrix passes month and optional personId to getConsultantVendorMatrix (employer allowed)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'get_vendor_matrix', { month: '2026-11', personId: 'actor-1' })
    expect(result.isError).not.toBe(true)
    expect(m.getConsultantVendorMatrix).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      { month: '2026-11', personId: 'actor-1' },
    )

    expect((await call(employer.captured, 'get_vendor_matrix', { month: '2026-11' })).isError).not.toBe(true)
    const [, unfiltered] = m.getConsultantVendorMatrix.mock.calls[1] as unknown as [unknown, Record<string, unknown>]
    expect(unfiltered.month).toBe('2026-11')
    expect(unfiltered.personId).toBeUndefined()
  })

  it('list_invitations forwards the caller scope so the service admin gate applies', async () => {
    const admin = harness('bsr', 'admin')
    const result = await call(admin.captured, 'list_invitations', {})
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('invite-1')
    expect(m.listInvitationsRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1', role: 'admin' }),
    )

    // Ordinary members pass their member scope through; the service (not the
    // tool) is what returns an empty list for them.
    const member = harness('bsr', 'member')
    expect((await call(member.captured, 'list_invitations', {})).isError).not.toBe(true)
    const [memberScope] = m.listInvitationsRecord.mock.calls[1] as unknown as [Record<string, unknown>]
    expect(memberScope.role).toBe('member')
  })

  it('create_invitation maps desk to productRole, normalizes email, and rejects garbage desk/email', async () => {
    const { captured } = harness('bsr', 'admin')
    const result = await call(captured, 'create_invitation', { email: 'Alicia@Acme.Test', desk: 'bsr' })
    expect(result.isError).not.toBe(true)
    expect(m.createInvitationRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1', role: 'admin' }),
      { email: 'alicia@acme.test', productRole: 'bsr' },
    )

    for (const bad of [
      { email: 'a@acme.test', desk: 'owner' },
      { email: 'not-an-email', desk: 'tr' },
      { email: 'a@acme.test', desk: 'employer' },
    ]) {
      const refused = await call(captured, 'create_invitation', bad)
      expect(refused.isError, JSON.stringify(bad)).toBe(true)
    }
    expect(m.createInvitationRecord).toHaveBeenCalledTimes(1)
  })

  it('revoke_invitation passes the invitation id to revokeInvitationRecord (admin scope)', async () => {
    const { captured } = harness('bsr', 'admin')
    const result = await call(captured, 'revoke_invitation', { id: 'invite-1' })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('revoked')
    expect(m.revokeInvitationRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1', role: 'admin' }),
      { id: 'invite-1' },
    )
  })

  it('resend_invitation forwards the id with the admin scope to resendInvitationRecord', async () => {
    const { captured } = harness('bsr', 'admin')
    const result = await call(captured, 'resend_invitation', { id: 'invite-1' })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('invite-1')
    expect(m.resendInvitationRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1', role: 'admin' }),
      { id: 'invite-1' },
    )
  })

  it('search_requirements_by_resume parses with the shared parser and ranks via rankOpenRequirementsForProfile (employer allowed)', async () => {
    const employer = harness('employer')
    const resumeText = 'Java Developer\nSkills: Java, Spring'
    const result = await call(employer.captured, 'search_requirements_by_resume', { resumeText })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('job-1')
    expect(m.consultantProfileFromResumeText).toHaveBeenCalledWith(resumeText)
    expect(m.rankOpenRequirementsForProfile).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      expect.objectContaining({ title: 'Java Developer', skills: ['java'] }),
      10,
    )
    expect(employer.captured.get('search_requirements_by_resume')?.config.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    })

    expect((await call(employer.captured, 'search_requirements_by_resume', { resumeText, limit: 5 })).isError).not.toBe(true)
    expect(m.rankOpenRequirementsForProfile).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 5)
  })

  it('import_submissions_workbook forwards base64 and sheetNames to importSubmissionWorkbook (employer allowed, destructive)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'import_submissions_workbook', {
      workbookBase64: 'dGVzdA==',
      sheetNames: ['Jan 2026'],
    })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('"imported":3')
    expect(m.importSubmissionWorkbook).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      'dGVzdA==',
      ['Jan 2026'],
    )
    expect(employer.captured.get('import_submissions_workbook')?.config.annotations).toMatchObject({
      destructiveHint: true,
      readOnlyHint: false,
    })
  })

  it('import_interviews_workbook forwards base64 and sheetNames to importInterviewWorkbook (employer allowed, destructive)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'import_interviews_workbook', {
      workbookBase64: 'dGVzdA==',
      sheetNames: ['Jan 2026'],
    })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('"imported":2')
    expect(m.importInterviewWorkbook).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      'dGVzdA==',
      ['Jan 2026'],
    )
    expect(employer.captured.get('import_interviews_workbook')?.config.annotations).toMatchObject({
      destructiveHint: true,
      readOnlyHint: false,
    })
  })

  it('preview_submissions_import forwards the workbook to previewSubmissionImport read-only (employer allowed)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'preview_submissions_import', { workbookBase64: 'dGVzdA==' })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('Jan 2026')
    expect(m.previewSubmissionImport).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      'dGVzdA==',
    )
    expect(m.importSubmissionWorkbook).not.toHaveBeenCalled()
    expect(employer.captured.get('preview_submissions_import')?.config.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    })
  })

  it('preview_interviews_import forwards the workbook to previewInterviewImport read-only (employer allowed)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'preview_interviews_import', { workbookBase64: 'dGVzdA==' })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('Jan 2026')
    expect(m.previewInterviewImport).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      'dGVzdA==',
    )
    expect(m.importInterviewWorkbook).not.toHaveBeenCalled()
    expect(employer.captured.get('preview_interviews_import')?.config.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    })
  })

  it('suggest_rate forwards skills/location/experience to suggestRatesRecord read-only (employer allowed)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'suggest_rate', {
      skills: ['java', 'spring'],
      location: 'Atlanta',
      experienceYears: 5,
    })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('"median":90')
    expect(m.suggestRatesRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      { skills: ['java', 'spring'], location: 'Atlanta', experienceYears: 5 },
    )
    expect(employer.captured.get('suggest_rate')?.config.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    })
  })

  it('whoami surfaces opaque token expiry/last-used when the actor carries them', async () => {
    const { captured } = harness('employer', 'member', {
      tokenExpiresAt: '2027-03-01T00:00:00.000Z',
      tokenLastUsedAt: '2026-12-10T12:00:00.000Z',
    })
    const result = await call(captured, 'whoami', {})
    expect(result.isError).not.toBe(true)
    const body = JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>
    expect(body).toMatchObject({
      mcpRole: 'employer',
      tokenExpiresAt: '2027-03-01T00:00:00.000Z',
      tokenLastUsedAt: '2026-12-10T12:00:00.000Z',
    })
  })

  it('whoami omits token expiry/last-used keys when the actor has none (JWT shape unchanged)', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'whoami', {})
    expect(result.isError).not.toBe(true)
    const body = JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>
    expect(body).not.toHaveProperty('tokenExpiresAt')
    expect(body).not.toHaveProperty('tokenLastUsedAt')
  })

  it('update_alert merges omitted fields from the current alert and forwards to updateAlertRecord (employer allowed)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'update_alert', { alertId: 'alert-1', name: 'New name' })
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('New name')
    expect(m.listAlertRecords).toHaveBeenCalledWith(expect.objectContaining({ teamId: 'team-1' }))
    expect(m.updateAlertRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
      { id: 'alert-1', name: 'New name', query: 'java', filters: { state: 'GA' } },
    )
    expect(employer.captured.get('update_alert')?.config.annotations).toMatchObject({ readOnlyHint: false })
  })

  it('update_alert rejects an empty update and an unknown alert', async () => {
    const { captured } = harness('bsr', 'admin')
    const empty = await call(captured, 'update_alert', { alertId: 'alert-1' })
    expect(empty.isError).toBe(true)
    expect(empty.content[0]?.text).toMatch(/at least one of name, query, or filters/i)
    expect(m.updateAlertRecord).not.toHaveBeenCalled()

    const missing = await call(captured, 'update_alert', { alertId: 'alert-404', query: 'python' })
    expect(missing.isError).toBe(true)
    expect(missing.content[0]?.text).toMatch(/Alert not found/)
    expect(m.updateAlertRecord).not.toHaveBeenCalled()
  })

  it('mark_all_notifications_read forwards the scope and returns {count} as a write (employer allowed)', async () => {
    const employer = harness('employer')
    const result = await call(employer.captured, 'mark_all_notifications_read', {})
    expect(result.isError).not.toBe(true)
    expect(result.content[0]?.text).toContain('"count":3')
    expect(m.markAllNotificationsReadRecord).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', userId: 'actor-1' }),
    )
    expect(employer.captured.get('mark_all_notifications_read')?.config.annotations).toMatchObject({
      readOnlyHint: false,
    })
  })

  it('does not let a bsr token call a consultant-only tool', async () => {
    const { captured } = harness('bsr')
    const result = await call(captured, 'grant_consent', { clientName: 'Acme', validFrom: '2026-01-01T00:00:00Z' })
    expect(result.isError).toBe(true)
    expect(m.createConsentProofRecord).not.toHaveBeenCalled()
  })

  it('records an agent activity event with the resolved actor id', async () => {
    const { captured } = harness('operator')
    await call(captured, 'health', {})
    const [scope, input] = m.appendActivity.mock.calls[0] as unknown as [Record<string, unknown>, Record<string, unknown>]
    expect(scope.userId).toBe('actor-1')
    expect(input.metadata).toMatchObject({ actorType: 'agent', tool: 'health', mcpRole: 'operator' })
  })
})

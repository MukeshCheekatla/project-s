import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Phase 0 authorization sweep. Every exported service function is enumerated and
 * must take its team from a server-side scope; nothing may accept teamId/ownerId
 * as an argument. This is a static guard in addition to the per-module
 * integration tests that prove cross-team reads fail.
 */

const ROOT = join(process.cwd(), 'src')

/** Pure projections and user-scoped team bootstrapping are the only exemptions. */
const PURE_FUNCTIONS = new Set([
  'buildConsultantVersionPayload',
  'buildRequirementPayload',
  'slugifyJobTitle',
  'hashToken',
  'teamRoleOf',
  'verifyBundle',
  'recordMetricEvents',
  // Pure amount aggregation (rate distributions); no DB access.
  'summarizeRateAmounts',
])

/** Provider webhooks verify a signature instead of a session (Polar). */
const SYSTEM_SCOPED_FUNCTIONS = new Set([
  'recordPolarWebhookEvent',
  // Public claim verification: the single-use claim token is the credential;
  // deliberately no session/team scope (generic errors, no account oracle).
  'verifyConsultantClaimRecord',
  // Public individual signup: no session exists yet; the unique email check
  // and hashed password are the whole operation (no team data touched).
  'createIndividualAccountRecord',
  // Scheduled billing reminders run from the cron trigger, not from a user
  // request; they scan lifecycle state across teams and take only `now`.
  'sendTrialEndingReminders',
  'sendTrialExpiredReminders',
  // Internal-ops operator console: every handler in internal-ops/server.ts calls
  // ensureOperator() (session + operator-email allowlist, server-side) before
  // invoking these; cross-team scanning is the feature, not a scope leak.
  'listCompanies',
  'approveCompany',
  'suspendCompany',
  'restoreCompany',
  'listUsers',
])

const USER_SCOPED_FUNCTIONS = new Set([
  'resolveTeamScope',
  'listTeamsForUser',
  'createTeamRecord',
  'joinTeamByCode',
  'switchTeamRecord',
  // Marks a user's default team: user-level, not team-scoped.
  'makeDefault',
  // Claimed consultant login has no team membership by design; the userId
  // comes from the verified session.
  'getClaimedConsultantProfileRecord',
  'updateClaimedConsultantProfileRecord',
  // Individual (job seeker) accounts have no team membership by design; the
  // userId always comes from the verified session.
  'getMyProfileRecord',
  'updateMyProfileRecord',
  'applyToJobRecord',
  'listMyApplicationsRecord',
  'getJobApplyStateRecord',
])

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

function exportedFunctionSignatures(source: string): Array<{ name: string; params: string }> {
  const results: Array<{ name: string; params: string }> = []
  const pattern = /export\s+(?:async\s+)?function\s+(\w+)\s*\(/g
  let match: RegExpExecArray | null

  while ((match = pattern.exec(source)) !== null) {
    const open = pattern.lastIndex - 1
    let depth = 0
    let close = open
    for (let index = open; index < source.length; index += 1) {
      if (source[index] === '(') depth += 1
      else if (source[index] === ')') {
        depth -= 1
        if (depth === 0) {
          close = index
          break
        }
      }
    }
    results.push({ name: match[1], params: source.slice(open + 1, close) })
  }

  return results
}

function firstParameterName(params: string): string {
  const trimmed = params.trim()
  if (!trimmed) return ''
  return trimmed.split(/[:,=]/)[0]?.trim() ?? ''
}

const serviceFiles = walk(join(ROOT, 'features'))
  .filter(
    (path) =>
      /[\\/](service|submit)\.ts$/.test(path) ||
      /submissions[\\/](queries|sheet|import)\.ts$/.test(path),
  )
  .concat([join(ROOT, 'mcp', 'token-store.ts')])

describe('authorization coverage', () => {
  it('finds the service surface (guards against an empty scan)', () => {
    expect(serviceFiles.length).toBeGreaterThanOrEqual(15)
  })

  it('every stateful service function takes a server-side TeamScope', () => {
    const offenders: string[] = []

    for (const file of serviceFiles) {
      const source = readFileSync(file, 'utf8')
      for (const { name, params } of exportedFunctionSignatures(source)) {
        if (PURE_FUNCTIONS.has(name) || SYSTEM_SCOPED_FUNCTIONS.has(name)) continue
        const first = firstParameterName(params)

        if (USER_SCOPED_FUNCTIONS.has(name)) {
          if (first !== 'userId') offenders.push(`${name} takes '${first}', expected userId`)
          continue
        }

        if (first !== 'scope') offenders.push(`${name} takes '${first}', expected scope`)
      }
    }

    expect(offenders).toEqual([])
  })

  it('no service accepts teamId or ownerId from a caller', () => {
    const offenders: string[] = []

    for (const file of serviceFiles) {
      const source = readFileSync(file, 'utf8')
      for (const { name, params } of exportedFunctionSignatures(source)) {
        // Switching between a user's own teams is the one explicit target team id.
        if (USER_SCOPED_FUNCTIONS.has(name)) continue
        if (/\b(teamId|ownerId)\s*:/.test(params)) offenders.push(name)
      }
    }

    expect(offenders).toEqual([])
  })

  it('MCP tools never touch the database or a repository directly', () => {
    // The catalogue is split per actor module; the guard must cover every file.
    const toolsDir = join(ROOT, 'mcp', 'tools')
    const tools = readdirSync(toolsDir)
      .filter((file) => file.endsWith('.ts'))
      .map((file) => readFileSync(join(toolsDir, file), 'utf8'))
      .join('\n')
    expect(tools).not.toMatch(/from ['"].*\/db['"]/)
    expect(tools).not.toMatch(/\bdb\.(select|insert|update|delete)\b/)
  })

  it('provenance has no delete service and no updatedAt column', () => {
    const schema = readFileSync(join(ROOT, 'db', 'schema.ts'), 'utf8')
    const provenanceTable = schema.slice(
      schema.indexOf("export const provenanceEvent = pgTable"),
      schema.indexOf('/** Bearer tokens'),
    )
    expect(provenanceTable).not.toMatch(/updatedAt/)
    expect(provenanceTable).not.toMatch(/\.delete\(/)

    const service = readFileSync(join(ROOT, 'features', 'provenance', 'service.ts'), 'utf8')
    expect(service).not.toMatch(/delete\(provenanceEvent\)/)
  })
})

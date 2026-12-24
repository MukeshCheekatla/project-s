import { requireAdmin, requireMember, type TeamScope } from '@/features/teams/server'

import { MCP_ROLES, type McpRole } from './roles'
import { issueMcpTokenRecord, listMcpTokenRecords, revokeMcpTokenRecord } from './token-store'

/**
 * Local administrative CLI for MCP credentials. It does not bypass company
 * authorization: the issuing user must be an admin or the owner of the company.
 *
 *   pnpm mcp:token -- --team <teamId> --user <userId> --role employer --label "ChatGPT"
 *   pnpm mcp:token -- --team <teamId> --user <userId> --list
 *   pnpm mcp:token -- --team <teamId> --user <userId> --revoke <tokenId>
 */

function flag(name: string): string | undefined {
  const index = process.argv.indexOf('--' + name)
  return index === -1 ? undefined : process.argv[index + 1]
}

function has(name: string): boolean {
  return process.argv.includes('--' + name)
}

function fail(message: string): never {
  process.stderr.write(message + '\n')
  process.exit(1)
}

async function managerScope(teamId: string, userId: string): Promise<TeamScope> {
  let member: Awaited<ReturnType<typeof requireMember>>
  try {
    member = await requireMember({ teamId, userId, role: 'member' }, userId)
  } catch {
    fail('That user is not a member of team ' + teamId)
  }
  const scope: TeamScope = { teamId, userId, role: member.role }
  try {
    requireAdmin(scope)
  } catch {
    fail('Only a company admin or the owner can issue or revoke MCP tokens')
  }
  return scope
}

async function main(): Promise<void> {
  const teamId = flag('team')
  const userId = flag('user')
  if (!teamId || !userId) fail('Usage: pnpm mcp:token -- --team <teamId> --user <userId> [--role <role>] [--label text] [--list] [--revoke <tokenId>] (default role: employer)')

  const scope = await managerScope(teamId, userId)

  if (has('list')) {
    const rows = await listMcpTokenRecords(scope)
    if (rows.length === 0) {
      process.stdout.write('No MCP tokens for this team.\n')
      return
    }
    for (const row of rows) {
      process.stdout.write(
        [
          row.id,
          row.role,
          row.revokedAt ? 'revoked ' + row.revokedAt.toISOString() : 'active',
          row.label ?? '',
          'created ' + row.createdAt.toISOString(),
        ]
          .filter(Boolean)
          .join('  ') + '\n',
      )
    }
    return
  }

  const revokeId = flag('revoke')
  if (revokeId) {
    const revoked = await revokeMcpTokenRecord(scope, revokeId)
    process.stdout.write('Revoked MCP token ' + revoked.id + '\n')
    return
  }

  const role = (flag('role') ?? 'employer') as McpRole
  if (!MCP_ROLES.includes(role)) fail('Role must be one of: ' + MCP_ROLES.join(', '))

  const issued = await issueMcpTokenRecord(scope, { role, label: flag('label') })
  process.stdout.write(
    [
      'Issued MCP token (shown once):',
      issued.token,
      'id: ' + issued.id,
      'role: ' + issued.role,
      'Use it as: Authorization: Bearer <token>',
      '',
    ].join('\n'),
  )
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error))
})

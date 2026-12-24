import { pathToFileURL } from 'node:url'
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { McpServer } from "@modelcontextprotocol/server";
import { registerResources } from './resources'
import { registerTools, type McpToolContext } from './tools/index'
import { resolveToolActor } from './tools/shared'
import { registerPrompts } from './prompts'

export const MCP_SERVER_INFO = { name: 'projects', version: '0.1.0' }

/**
 * Tool callbacks receive a validated actor from the same token path as resources.
 * Stdio carries the token in the process environment; it is converted to a
 * bearer header before resolveMcpActor sees it. Tool arguments never carry it.
 */
export const toolContext: McpToolContext = { resolveMcpActor: resolveToolActor }

/** Build the gateway; tool registration owns role allowlists and service calls. */
export function createMcpServer(): McpServer {
  const server = new McpServer(MCP_SERVER_INFO, {
    instructions:
      'Project S staffing workspace. Company, company role and MCP role come only from the bearer token, never from arguments. ' +
      'An employer token works both desks (bench sales and technical recruiting); the holder company membership role (owner/admin/member) still decides company powers. ' +
      'Before create_submission call record_authorization, and confirm_rate when the job has no rate; ' +
      'an unauthorized submission is refused. Duplicate answers are in-firm only unless an opt-in registry hit is returned, ' +
      'and that hit is a warning, not global protection. Provenance is append-only: no tool can delete it. ' +
      'post_requirement (alias post_job) and post_consultant accept raw JD/resume text and extract the schema; use them instead of asking for fields. ' +
      'BSRs can find_requirements_for_consultant (alias find_jobs_for_consultant) and submit_to_open_requirement (alias submit_to_open_job) across companies; TRs review with ' +
      'list_incoming_submissions and get_submission_resume, and revise a JD with update_requirement (alias update_job), which writes a new immutable version. ' +
      'get_profile returns the connected profile (stable id, display name/email/company), ' +
      'used to tell connected accounts apart. ' +
      'search_public_jobs/search_public_requirements find published jobs across companies, get_public_job reads one in full detail, ' +
      'list_job_applicants shows individual applicants to your own jobs, and calculate_c2c_rate/calculate_w2_salary convert rates. ' +
      'Read tools are safe; ask the user before consequential writes.',
  })
  registerResources(server)
  registerPrompts(server)
  registerTools(server, toolContext)
  return server
}

/**
 * Serve over stdio (SDK v2 entry point; serves 2025-era clients by default).
 * The token arrives in MCP_AUTH_TOKEN / MCP_AUTHORIZATION.
 */
export async function startMcpServer(): Promise<void> {
  await serveStdio(createMcpServer)
}

const entry = process.argv[1]
if (entry && import.meta.url === pathToFileURL(entry).href) {
  startMcpServer().catch((error: unknown) => {
    process.stderr.write(`Project S MCP server failed to start: ${String(error)}\n`)
    process.exitCode = 1
  })
}

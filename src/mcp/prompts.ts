import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod'

/**
 * Workflow prompts are the MCP equivalent of a runbook. They do not call tools
 * themselves; they tell the model the order that keeps a staffing action
 * compliant (authorization -> rate -> conflicts -> submission).
 */
export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    'compliant_submission',
    {
      title: 'Run a compliant submission',
      description:
        'Walk the authorization, rate and conflict checks in order before submitting a consultant.',
      argsSchema: z.object({
              candidateId: z.string().min(1),
              requirementId: z.string().min(1),
              clientName: z.string().min(1).optional(),
            }),
    },
    ({ candidateId, requirementId, clientName }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Prepare a compliant submission for candidate ' + candidateId + ' to job ' + requirementId + '.',
              '',
              '1. Call list_authorizations for the candidate. A valid authorization must cover ' +
                (clientName ?? 'the client') +
                ' and the submission date. If none exists, stop and call record_authorization with the ' +
                'scope and evidence the user provides; never invent consent.',
              '2. Check the job rate and call confirm_rate for any missing or unconfirmed rate, ' +
                'recording its source. Do not estimate a rate.',
              '3. Call query_conflicts. Treat an in-firm warning as a real hold; treat a registry result ' +
                'as an opt-in warning, never as proof of global duplicate protection.',
              '4. Call create_submission. If it refuses, report the exact refusal reason and what evidence ' +
                'would unblock it. Do not work around the gate.',
              '5. Summarize what was recorded and the next action for the recruiter.',
            ].join('\n'),
          },
        },
      ],
    }),
  )

  server.registerPrompt(
    'bench_shortlist',
    {
      title: 'Build a bench shortlist',
      description: 'Search the bench, screen duplicates and score candidates before shortlisting.',
      argsSchema: z.object({
              roleQuery: z.string().min(1),
              clientName: z.string().min(1).optional(),
            }),
    },
    ({ roleQuery, clientName }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Build a shortlist for: ' + roleQuery + '.',
              '1. Call search_consultants with the role keywords and availability.',
              '2. For each promising candidate call check_duplicate with benchId and fullName.',
              '3. Call request_resume for the top candidates against the job to get a score payload; ' +
                'present the score factors, not just a number.',
              '4. Present the shortlist with each candidate’s evidence and gaps. Ask before changing any ' +
                'submission status.',
              clientName ? 'This shortlist is for ' + clientName + '; check authorizations before any submission.' : '',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        },
      ],
    }),
  )

  server.registerPrompt(
    'onboarding',
    {
      title: 'Set up a company workspace',
      description:
        'Go from a fresh company-email signup to a usable client, job and bench through chat.',
      argsSchema: z.object({}),
    },
    () => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Help me set up Project S for my staffing work.',
              '1. Call whoami to show my account, company, company role, product role and MCP role.',
              '2. Confirm the company came from my work email. Do not create a team or ask for an ' +
                'invite code: company membership is created only at company-email signup.',
              '3. Call list_company_members. If a teammate needs their own token, call ' +
                'issue_access_token as a company admin; tokens are shown once, so tell me to store it safely.',
              '4. Create the first client with create_client, then the first job with create_requirement (alias create_job).',
              '5. Add one consultant with upsert_consultant, then call whoami and dashboard_summary to confirm.',
              'Ask for the real names, rates and consent evidence; do not fill gaps with plausible data.',
            ].join('\n'),
          },
        },
      ],
    }),
  )

  server.registerPrompt(
    'pipeline_review',
    {
      title: 'Review the pipeline',
      description: 'Read the dashboard, upcoming interviews and stale submissions, then propose next actions.',
      argsSchema: z.object({}),
    },
    () => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Review this team’s staffing pipeline.',
              '1. Call dashboard_summary and interview_funnel for the last 30 days.',
              '2. Call upcoming_interviews and list_submissions with status submitted.',
              '3. Call list_activity for the busiest submission to see what actually happened last.',
              '4. Give me: the bottleneck, the three next actions, and any submission that needs a ' +
                'renewed authorization or a confirmed rate.',
            ].join('\n'),
          },
        },
      ],
    }),
  )

  server.registerPrompt(
    'daily_employer_briefing',
    {
      title: 'Daily employer briefing',
      description:
        'Start the day: scoreboard vs last month, new alerts, open pipeline and expiring jobs in one pass.',
      argsSchema: z.object({
              month: z
                .string()
                .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM')
                .optional(),
            }),
    },
    ({ month }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Give me today’s employer briefing' + (month ? ' for ' + month : '') + '.',
              '1. Call get_scoreboard' +
                (month ? ' with month ' + month : ' for the current month') +
                ' and dashboard_summary. Lead with totals versus the previous month and call out ' +
                'any member whose activity dropped.',
              '2. Call list_notifications and summarize anything new that needs action (alerts that ' +
                'matched new requirements, interview changes).',
              '3. Call list_submissions with status submitted and reviewing to see the open pipeline ' +
                'waiting on decisions; flag anything stale.',
              '4. Call list_requirements with status open (or search_jobs) and flag the requirements ' +
                'expiring soonest; check upcoming_interviews for today’s schedule.',
              '5. Close with the top three actions for today, with owners attached. Do not change any ' +
                'status without asking.',
            ].join('\n'),
          },
        },
      ],
    }),
  )

  server.registerPrompt(
    'provenance_audit',
    {
      title: 'Audit provenance',
      description: 'Verify the chain and produce a portable, root-hashed bundle without deleting anything.',
      argsSchema: z.object({
              subjectId: z.string().min(1).optional(),
            }),
    },
    ({ subjectId }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Audit this team’s provenance.',
              '1. Call verify_integrity and verify_chain_all. Report chain validity and event volume first.',
              '2. Call retention_report and list_legal_holds. Never delete or rewrite provenance; a hold ' +
                'always wins over retention.',
              '3. Call export_team_bundle' +
                (subjectId ? ' for subject ' + subjectId : '') +
                ' and give the checksum and how to verify it offline.',
              '4. State clearly that an opt-in registry match is not global duplicate protection.',
            ].join('\n'),
          },
        },
      ],
    }),
  )
}

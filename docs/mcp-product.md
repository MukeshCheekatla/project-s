# Project S MCP product notes

Project S is a C2C staffing workspace operated through MCP: versioned
consultants and requirements, workspace records for consent info and rates,
submissions, interviews, responses, reporting, and an append-only workspace
history. Project S controls nothing about RTR/submissions/placements;
it's one shared C2C workspace: bench side drops spreadsheets/Drive, TR
side posts/uploads/searches/connects here. We cannot change how firms do
RTR, submissions or placements. The web UI serves the same MCP surface as
the standalone backend. Plugin packaging and the OpenAI submission audit
live in `docs/openai-plugins-audit.md`; this file is the product/auth
model both deployments share.

## Surfaces

| Surface | Endpoint | Auth |
| --- | --- | --- |
| Web app (TanStack Start) | `POST/GET/DELETE /mcp` on the app origin | Bearer (below) |
| Standalone backend | `MCP_HTTP_PORT=3002 pnpm start:mcp` (default :3002/mcp) | Bearer (below) |
| Stdio | `pnpm start:mcp:stdio` | Token in `MCP_AUTH_TOKEN` / `MCP_AUTHORIZATION` env |
| Public read API | `GET /api/public/jobs` (alias: `GET /api/public/requirements`, same handler) | None; published rows only, rate limited |
| Liveness | `GET /healthz` | None |
| Plugin docs | `GET /docs/mcp-plugin` (plain text) | None |
| Domain verification | `GET /.well-known/openai-apps-challenge` | Exact env token as plain text |
| OAuth resource metadata | `GET /.well-known/oauth-protected-resource` | Advertised when base URL + issuer are set |

MCP tool results are scoped to the caller company. Tools never accept a
company, team, user or role as an argument; identity always comes from
the validated token. Shared-account/registry answers stay in-firm unless
an opt-in hashed registry hit is returned, and a hit is a warning, never
global duplicate protection. Provenance is append-only: no tool deletes it.

## Authentication

Two credential kinds, never downgraded into each other:

1. **Opaque Project S tokens** (default). Per-company, hashed at rest,
   revocable (`pnpm mcp:token`). The token row carries team, user, company
   role and MCP functional role (`employer` / `bsr` / `tr` / `consultant` /
   `seeker` / `registry_peer` / `operator`). Company admins may use both
   functional sides. Used by OpenCode, Codex local, and MCP Inspector.
2. **OAuth 2.1 access tokens** (ChatGPT/Claude connectors). Project S is a
   resource server only: it verifies RS256 JWTs from the configured external
   authorization server (JWKS by `kid`; issuer, audience, expiry and scope
   checks; audience fails closed when unconfigured). Claims mapped:
   `sub` = actor, `team_id` (configurable) = company, `mcp_role`/`role` = MCP
   role (absent/unrecognized resolves to least-privileged `seeker`).

Per-tool `_meta.securitySchemes` advertise `projects.read` for read-only
tools and `projects.write` for mutating tools; when a JWT carries those
managed scopes they are enforced on every call. Unauthenticated calls get
a 401 with `WWW-Authenticate: Bearer resource_metadata=...` so ChatGPT can
start the OAuth flow; tool-level auth errors carry the same challenge in
`mcp/www_authenticate` _meta.

## Employer token

Project S has ONE Employer account type; there is no separate bench or
recruiting product, login or subscription. The `employer` MCP role is the
one-account token: it works both desks (bench sales and technical
recruiting), exactly like every member in the web app.

- **Membership role still decides company powers.** Owner/admin/member
  comes from the membership row, never from the MCP token role. Only
  owners/admins can issue or revoke tokens, create members or teams, and
  use the other admin-gated tools; an `employer` token held by a plain
  member gets no extra powers.
- **Legacy desk tokens keep working.** Existing `bsr` (bench-sales) and
  `tr` (technical-recruiting) tokens are unchanged; owner/admin desk
  tokens may work both sides, and `employer` tokens pass every desk tool.
- **First signup token is `employer`.** Signup issues the first MCP token
  as `employer`, covering both desks (an account with a stored legacy
  desk `productRole` keeps that desk token instead). `pnpm mcp:token`
  likewise defaults `--role` to `employer`; pass `--role bsr` or
  `--role tr` explicitly for a desk-scoped token.
- `productRole` (legacy `bsr`/`tr` values) is only a person's desk inside
  the employer; null means every desk. Never gate tool access on it beyond
  the per-tool role allowlist.

## Tool catalogue

130 registered tools, grouped by desk/module as composed in
`src/mcp/tools/index.ts` (`TOOLS`). `*_job` names are aliases sharing the
`*_requirement` originals; the deferred campaign tools under
`src/mcp/tools/deferred/` are not registered. Twin tools (same service,
different desk allowlist) name each other in their descriptions — pick by
your token desk, never call both for one request.

- **Bench-sales desk:** `upsert_vendor_contact`, `list_vendor_contacts`,
  `get_hotlist`, `prepare_hotlist_email` (creates draft rows — a write),
  `find_bench_opportunities`, `daily_bench_briefing`
- **Recruiting helpers:** `match_consultants_for_requirement`,
  `match_consultants_for_job`, `check_submission_eligibility`,
  `prepare_submission_package`
- **Company & team:** `whoami`, `get_profile`, `list_company_members`,
  `list_team_members`, `get_team_profile`, `issue_access_token`,
  `list_access_tokens`, `revoke_access_token`, `create_member`
  (`productRole` optional — omit for an all-desk employer member),
  `create_team`, `list_my_teams`, `list_invitations`,
  `create_invitation` (`desk: bsr|tr` labels the invitee's desk),
  `revoke_invitation`, `resend_invitation`
- **Clients:** `create_client`, `list_clients`
- **Marketplace:** `post_requirement`, `post_job`, `update_requirement`,
  `update_job`, `post_consultant`, `find_requirements_for_consultant`,
  `find_jobs_for_consultant`, `submit_to_open_requirement`,
  `submit_to_open_job`, `list_incoming_submissions`, `get_submission_resume`,
  `update_incoming_submission_status`
- **Bench desk (bsr):** `upsert_consultant`, `attach_resume`,
  `record_authorization`, `revoke_authorization`, `create_submission`,
  `check_duplicate`, `log_response`, `export_provenance`, `confirm_rate`,
  `record_identity_claim`, `list_consultants`, `list_authorizations`,
  `list_rates`, `get_consultant`, `update_consultant`, `assign_consultant`,
  `list_consultant_versions`, `list_benches`, `create_bench`
- **Recruiting desk (tr):** `create_requirement`, `create_job`,
  `search_consultants`, `request_resume`, `shortlist`,
  `update_submission_status`, `get_requirement`, `get_job`,
  `close_requirement`, `close_job`, `list_requirement_versions`,
  `list_job_versions`, `query_conflicts`
- **Consultant self-service:** `grant_consent`, `revoke_consent`,
  `view_my_provenance`
- **Registry:** `publish_fingerprint`, `withdraw_fingerprint`,
  `list_registry_shares`
- **Interviews:** `schedule_interview`, `list_interviews`,
  `upcoming_interviews`, `update_interview`, `cancel_interview`
- **Alerts & notifications:** `create_alert`, `list_alerts`,
  `update_alert`, `set_alert_active`, `delete_alert`,
  `list_notifications`, `mark_notification_read`,
  `mark_all_notifications_read`
- **Reporting:** `dashboard_summary`, `submission_trend`,
  `interview_funnel`, `get_scoreboard`, `get_vendor_matrix`
- **Activity:** `list_activity`
- **Operator/governance:** `health`, `backup_manifest`, `verify_chain_all`,
  `verify_integrity`, `place_legal_hold`, `release_legal_hold`,
  `set_retention`, `retention_report`, `export_team_bundle`,
  `list_legal_holds`, `list_retention`
- **Provenance:** `verify_provenance_bundle`, `import_provenance_bundle`
- **Client exports:** `set_client_export_template`, `export_client_submissions`
- **Workbook imports:** `preview_consultant_import`,
  `import_consultant_workbook`, `preview_submissions_import`,
  `import_submissions_workbook`, `preview_interviews_import`,
  `import_interviews_workbook` (previews are dry-runs; imports are
  bulk writes capped at 800k base64 chars)
- **Team reads & discovery:** `list_requirements`, `list_jobs`,
  `list_submissions`, `search_jobs`, `search_requirements_by_resume`
  (paste a résumé, get scored open requirements with reasons/gaps),
  `suggest_rate` (team-scoped rate distribution from your own records —
  never cross-team, empty pool returns honest nulls)
- **Public search:** `search_public_requirements`, `search_public_jobs`,
  `get_public_job`, `search_public_consultants`
- **Individual applicants:** `list_job_applicants` (applications to your own
  team's jobs)
- **Rate calculators:** `calculate_c2c_rate`, `calculate_w2_salary`

## Resources

Read-only resources mirror the tools for clients that prefer resources
over calls. All return JSON text (`application/json`).

| URI | Content | Roles |
| --- | --- | --- |
| `projects://consultants` | Team consultants (first page) | bsr, tr, employer |
| `projects://requirements` | Team requirements (first page) | bsr, tr, employer |
| `projects://pending-approvals` | Pending submission approvals | bsr, tr, employer |
| `projects://benches` | Bench tables with field schemas (≤100) | bsr, tr, employer |
| `projects://notifications` | Caller's notifications, first page + `nextCursor` | bsr, tr, employer, consultant, operator |
| `projects://alerts` | Caller's alerts with match stats (≤100) | bsr, tr, employer, consultant, operator |
| `projects://profile` | Caller's profile (`get_profile` projection) | all roles |
| `projects://team` | Caller's team profile (`get_team_profile` projection) | bsr, tr, employer, operator |

Seeker/registry tokens are refused on every kind except `profile`
(their own profile). Resources never expose résumé text or private
notes beyond the sibling tool projections.

## Prompts

Runbooks are prompt templates, not tools — they call nothing themselves
and carry no role check (the tools they steer you to enforce auth):

- `compliant_submission` — submit a consultant compliantly (consent first)
- `bench_shortlist` — shortlist the bench against a requirement
- `onboarding` — first-session setup walkthrough
- `pipeline_review` — review submissions/interviews state
- `daily_employer_briefing` — optional `{month}`: scoreboard vs previous
  month, new alert notifications, open pipeline, soonest-expiring jobs,
  top actions with owners
- `provenance_audit` — verify workspace history integrity

## Token lifecycle, billing gate, limits, errors

- **Token TTL:** opaque tokens expire 90 days after issue (signup, CLI
  and `issue_access_token` all stamp expiry). Expired/unknown/revoked
  tokens fail identically (`Invalid bearer token`) — no oracle about
  which. `whoami` surfaces `tokenExpiresAt`/`tokenLastUsedAt` on opaque
  tokens (omitted for JWT actors). `lastUsedAt` refreshes at most hourly.
  Legacy tokens issued before expiry existed have no expiry and keep
  working until revoked — rotate them.
- **Billing gate:** write tools (everything not classified read-only)
  are rejected for read-only workspaces (trial lapsed on 6+ member
  teams, lapsed/revoked subscriptions). Reads always pass. Teams of
  ≤5 members keep full access free after trial. `create_team` is exempt
  by design (a new team starts a fresh trial). The web UI enforces the
  identical rule.
- **Rate limits:** public search and MCP endpoints are rate limited at
  the edge (429 `rate_limited`); auth attempts are limited too. Keep
  retries exponential.
- **Errors:** tool failures return structured results, never stack
  traces. Common codes in messages: forbidden (role), cross-team
  (record belongs to another team), read-only (billing), invalid token.

## Worked examples

**Bench sales: hotlist to submission.** `list_benches` → pick/create a
bench → `upsert_consultant` per profile (or `import_consultant_workbook`
after `preview_consultant_import`) → `search_requirements_by_resume` or
`find_bench_opportunities` → `record_authorization` (consent note) →
`create_submission` records the emailed submission.

**Technical recruiting: intake to shortlist.** `post_requirement` with
raw JD text (creates client + publishes) or `create_requirement` with
structured fields → `match_consultants_for_requirement` →
`check_submission_eligibility` → `list_incoming_submissions` →
`update_incoming_submission_status`.

**Employer weekly review (prompt).** Run the `daily_employer_briefing`
prompt: scoreboard deltas per member, unread alert notifications,
stale submitted pipeline, soonest-expiring open jobs, then act on the
top three with owners named.

## Authorization-server prerequisites (public ChatGPT submission)

Project S does not run its own authorization server. Before a public
submission, the deployment's IdP must provide:

- OIDC/OAuth discovery (`/.well-known/openid-configuration` or
  `/.well-known/oauth-authorization-server`) with `code_challenge_methods_supported`
  including `S256` (authorization-code + PKCE).
- `authorization_response_iss_parameter_supported: true` (RFC 9207) with the
  same issuer string in discovery and in our protected-resource metadata,
  so ChatGPT uses the stable callback
  `https://chatgpt.com/connector_platform_oauth_redirect` — register that exact
  redirect URI with the IdP (per-connection callback IDs otherwise).
- Echo of the `resource` parameter into the token audience; our verifier
  rejects tokens without the expected audience.
- Client identification: preferably CIMD (stable client metadata document
  URL as `client_id`), else DCR, else a pre-registered client. The plugin
  manifests declare `cimd` preference; change `client.mode` if the IdP differs.
- For Enterprise workspace domain restrictions: `openid` + `email` scopes
  enabled for the client and a UserInfo endpoint returning `email` and
  `email_verified: true`.
- Scopes `projects.read` / `projects.write` issued per the user's grant.

## Environment

| Variable | Purpose |
| --- | --- |
| `MCP_PUBLIC_BASE_URL` | Public HTTPS base of the MCP server (PRM + 401 challenges) |
| `MCP_JWT_ISSUER` / `OAUTH_ISSUER` | Authorization server issuer; enables JWT verification + PRM |
| `MCP_JWT_AUDIENCE` | Expected token audience (defaults to public base URL) |
| `MCP_JWT_JWKS_URL` | JWKS URL (defaults to issuer + `/.well-known/jwks.json`) |
| `MCP_JWT_REQUIRED_SCOPE` | Scope that must be present on every JWT |
| `MCP_JWT_TEAM_CLAIM` | Team claim name (default `team_id`) |
| `MCP_RESOURCE_POLICY_URI` / `MCP_RESOURCE_TOS_URI` | Optional PRM policy/terms URIs |
| `OPENAI_APPS_CHALLENGE_TOKEN` | Domain-verification challenge response |
| `REGISTRY_SALT` | Shared salt for opt-in registry fingerprints |

## Data and operations posture

- Least privilege: resources return PII-safe summaries only (no resume
  text, contact details or notes); tool inputs are strict Zod objects that
  deliberately exclude company/owner/role fields.
- Logs carry request ids, paths, status and durations — no tokens, no raw
  prompts, no result payloads.
- Rate limit 120 requests/min/IP and a 1 MB body cap on `/mcp`; every tool
  call is recorded in the team activity/provenance trail server-side.
- Public submission needs a stable public HTTPS endpoint (not a tunnel or
  localhost), the domain-verification challenge above, and a demo account
  with sample data and no MFA for reviewers. See the audit doc checklist.

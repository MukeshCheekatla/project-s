# OpenAI Plugins docs — page-by-page audit & application

Date: 2026-12-07. Source: https://developers.openai.com/plugins (landing).
Method: every linked page was fetched (HTTP 200 for all), text-extracted,
read, and checked against the Project S plugin bundle
(`plugins/projects/`) and MCP server (`src/mcp/`). Universe = 54 pages:
34 under `/plugins/` (sitemap) + Agents-API/commerce/SIWC/learn plugin
pages + Codex plugin pages (build/plugins/skills-and-plugins, 11 Codex
Security plugin pages, enterprise admin/plugin-management). Verdicts:

- **compliant** — already satisfied by existing code/package.
- **fixed** — gap found and fixed in the accompanying change.
- **blocked** — needs owner/external inputs (domain, IdP, verification);
  exact checklist below. Nothing was invented (no fake URLs, accounts or
  identities).
- **deferred** — optional capability (UI, events) with the doc-prescribed
  implementation pattern recorded for when it is built.
- **n/a** — page targets other products/business models; reason recorded.

Note on SDK: migrated from @modelcontextprotocol/sdk v1 to the v2
packages (@modelcontextprotocol/server 2.4.0) via the official codemod
plus manual transport work — createMcpHandler (stateless, default legacy
posture serves 2025-era ChatGPT/Codex clients; 2026-07-28 clients also
served) for HTTP and serveStdio for stdio. The migration smoke also caught
and fixed a pre-existing bug: the bundled stdio entry never started (argv
guard vs shared-chunk import.meta.url); src/mcp/stdio.ts is now a dedicated
entry. Verification: lint/typecheck clean, MCP suites 66/66, full suite
342 pass (3 pre-existing fixture suites fail on missing local data),
build clean, stdio JSON-RPC smoke (initialize/tools/list/prompts) passes.

## Page-by-page verdicts

| # | Page | Verdict | Applied / gap summary |
| --- | --- | --- | --- |
| 1 | `/plugins/` landing | informational | Doc map used as the crawl seed; shape = skills + MCP server, UI optional. |
| 2 | `/plugins/quickstart/` | compliant | Custom-MCP connect + test flow already supported: streamable HTTP at `/mcp`, headless tool call works without UI. |
| 3 | concepts/plugins (architecture) | compliant | Chosen shape (skills + MCP server, no UI) is an explicitly valid smallest shape; shared ChatGPT/Codex directory noted. |
| 4 | concepts/skills | fixed | Skills already name+description+workflow; added explicit Expected-output and incomplete-input rules to all skills (workflow boundary). |
| 5 | concepts/mcp-server | compliant | Tools + 3 resources + 5 prompts + server instructions over streamable HTTP exist; production = stable HTTPS (deployment, see checklist). |
| 6 | plan/use-case | fixed | No use-case inventory existed. Added: get-started skill covering the empty-workspace expectation, golden prompt set as manifest review cases, intentional exclusions recorded in this doc (commerce, UI, events, company-knowledge search/fetch). |
| 7 | plan/tools | fixed | Tool contracts existed; annotation *values* were wrong for several tools (see §6.3 table below) — reclassified. Output schemas remain a deliberately loose object (rationale below). |
| 8 | build/app-quickstart | informational | Example (server + single-file UI). Patterns already followed: stateless JSON responses, structuredContent, UI strictly optional. |
| 9 | build/mcp-server | fixed | Added designated profile tool (`get_profile`, `openai/profile`) for multi-account; annotations corrected. Deferred: elicitation (model asks user instead — acceptable), company-knowledge `search`/`fetch` pair (staffing records are not citable documents). Text content stays JSON alongside structuredContent. |
| 10 | build/auth | fixed + blocked | Resource side was strong (PRM, WWW-Authenticate, JWT verify). Fixed: audience now fails closed when unconfigured; projects.read/write scopes enforced per call when present; PRM gained optional policy/terms URIs. Blocked: authorization-server side (discovery, PKCE S256, RFC 9207 iss + stable callback, CIMD/DCR/provided client, UserInfo email) — Project S verifies external IdP tokens, it does not issue them. Checklist in docs/mcp-product.md. |
| 11 | build/skills | fixed | Skills lacked agents/openai.yaml MCP dependencies — added for all 4 skills with required interface block; bodies strengthened (expected output, stop-and-ask). |
| 12 | build/chatgpt-ui | deferred | No UI built (optional per concepts). Recorded pattern for later: MCP Apps standard first (_meta.ui.resourceUri, ui/* bridge), ChatGPT extensions only after; decoupled data vs render tools; business data stays server-side; narrow CSP. Current tools are headless-complete, which the decoupled pattern requires anyway. |
| 13 | build/examples | informational | Example gallery pointer; no action. |
| 14 | build/extensions | deferred | Sidebar/composer/file-viewer extensions require a UI app first; same future pattern as #12. |
| 15 | build/mcp-events | deferred | Optional event subscriptions (events/list|subscribe|unsubscribe + signed webhooks + persistent storage). Project S already has alert/notification domain concepts, so a future mapping is natural, but it is a feature, not a compliance fix. |
| 16 | build/monetization | n/a | Checkout for physical goods / payment sheet. Project S sells no plugin checkout; manifests declare review.commerce=false with explanation (guidelines §5). |
| 17 | build/plugins (packaging) | fixed | Was legacy-only (.codex-plugin + .mcp.json type http). Added portable root plugin.json ($schema, extensions.com.openai interface/onboarding/review/publication) + root mcp.json (streamable-http, oauth auth block, CIMD preference, base scopes); repo marketplace at .agents/plugins/marketplace.json for local install. Legacy files kept for Codex compatibility. |
| 18 | changelog (plugin UI) | informational | Applied what touches a server-only plugin: profile-tool designation, declare outputSchema (loose object — see rationale), CIMD stable callbacks into the IdP checklist. Widget-origin/host-style/tool-lifecycle items are UI-only. |
| 19 | concepts/ui-guidelines | deferred | Applies only with UI (#12). Captured: narrow CSP per-domain allowlists, accessibility, display modes. |
| 20 | deploy/app-review | blocked | External: org identity verification, api.apps.write/read permissions, public HTTPS endpoint, reviewer demo account without MFA, demo recording URL. Server-side ready: tool scan imports names/descriptions/schemas/securitySchemes/_meta/annotations/instructions — annotation justifications are tabled below. Daily hosted-tool scans + continuous review noted for updates. |
| 21 | deploy/connect-chatgpt | fixed | Test procedure adopted (MCP Inspector → connect custom MCP → golden prompts → refresh metadata). Local complete-plugin test unblocked by adding the repo marketplace entry (#17). |
| 22 | deploy/desktop-only | n/a (documented) | Submission path here is remote HTTPS, not desktop-only. The stdio server (pnpm start:mcp:stdio) already exists should a desktop-only stdio package ever be wanted; hooks make a package directory-ineligible and we ship none. |
| 23 | deploy/submission | fixed + blocked | Fixed: review test cases (5+/3−), release notes, commerce declaration, icons, domain-challenge endpoint already existed. Blocked: website/support/privacy/terms HTTPS URLs, demo-recording URL, reviewer credentials, production URL — owner inputs, listed below. |
| 24 | deploy/submission-errors | fixed | Hard limits checked: shortDescription was 45 chars (>30) — shortened to 24; logo/composerIcon required square ≥48px — generated 512×512 PNGs (light+dark); agents/openai.yaml interface requirements met; manifest/skill/ZIP limits verified (name ≤64, capabilities ≤20, prompts ≤3 × ≤128 chars, description ≤1024). Test-case counts exact. |
| 25 | deploy/troubleshooting | informational | Triage order (endpoint → auth discovery → tool selection) matches existing /healthz + JSON request logs; no code change. |
| 26 | guides/local-services-request-quote-conversion-spec | n/a | Beta partner program for local-services quote widgets (contract: request_service tool + business feed). Staffing backend, not a local-business listing. |
| 27 | guides/optimize-metadata | fixed | Golden prompt set now exists as manifest review cases; tool-selection procedure (direct/indirect/negative + precision on negatives) recorded here. Production monitoring already exists via per-call activity/provenance logging. Description style (purpose + limits) was already the house style; no blanket rewrites. |
| 28 | guides/product-checkout-conversion-spec | n/a | Beta physical-goods checkout contract (checkout_session tool/widget). No commerce in Project S (#16). |
| 29 | guides/restaurant-reservation-conversion-spec | n/a | Beta restaurant Reserve contract + business feed. Not applicable. |
| 30 | guides/security-privacy | fixed | Already: least-privilege inputs (no chat-history/location fields), PII-safe resources, redacted logs, server-side authZ. Fixed: scope enforcement + fail-closed audience (#10). Privacy-policy *publication* (URL) is blocked-external. |
| 31 | guides/submit-claude-plugin | n/a | Conversion path for Claude plugins; Project S bundle is native (no hooks, commands, artifacts or Claude-specific skill text to strip — verified). |
| 32 | guides/widget-origin-migration | n/a | Explicitly does not apply without widget UI. Revisit with #12 (generated origins derived from MCP URL; update CORS/frame-ancestors; tolerate empty storage). |
| 33 | plugin-guidelines | fixed + blocked | Fixed §6.3 annotations (below). Compliant already: clear purpose, verbatim tool behavior, no hidden side effects (destructive flags + instructions), no successor/preference manipulation in metadata, no secrets in inputs. Blocked: developer verification, support contact, published privacy policy (§2/§4) — portal/owner items. |
| 34 | reference (window.openai) | informational | Legacy UI bridge — n/a without UI. Confirmed _meta keys we rely on: openai/profile, securitySchemes, mcp/www_authenticate; prefer ui.visibility over deprecated openai/visibility when UI exists. |
| 35 | api guides: agents-api/tools/plugins | informational | Validates the legacy Codex format we keep (.codex-plugin/plugin.json + .mcp.json type http) for agent-sandbox packaging; portable format added alongside (#17). |
| 36 | commerce/guides/build-a-plugin | n/a | Retail discovery/cart/checkout tool design. Its headless-true-tool principle is already followed; no commerce surface. |
| 37 | siwc/chatgpt-plugin (Sign in with ChatGPT) | blocked | Limited-trial partner program requiring our own OAuth authorization endpoints. Revisit only with an owned AS (#10) and OpenAI partner approval. |
| 38 | learn/developers-codex-plugin | informational | OpenAI's own plugin page; pattern reference (skills + docs MCP) only. |
| 39 | codex/skills-and-plugins | compliant | Skills = repeatable workflows, plugin = installable bundle; Project S matches. Invocation: @ in ChatGPT, $ in Codex. |
| 40 | codex/build-plugins | informational | Conversation-first Plugin Creator flow. We package manually per build/plugins (#17), which the same docs support; creator remains an option for scaffolding variants. |
| 41 | codex/plugins (using) | compliant | Permission model matches design: host sandbox/approvals in Codex, workspace permissions + service auth in ChatGPT; bundle install ≠ MCP connection (disconnect is separate) — noted for support docs. |
| 42 | codex/security/plugin (quickstart) | informational | Operational: install Codex Security, run read-only scans before submission. Security scans of bundled skills are also a portal requirement (#24). |
| 43 | codex/security/plugin/scans | informational | Standard scan workflow; run pre-submission, keep report with release materials. |
| 44 | codex/security/plugin/deep-scans | informational | Deep scan for sensitive surfaces (auth, provenance, registry) before public release. |
| 45 | codex/security/plugin/code-changes | informational | Review changes for security in CI/manual flow; aligns with existing server-side authZ/Zod rules. |
| 46 | codex/security/plugin/workbench | informational | Findings UI/workbench usage; no repo change. |
| 47 | codex/security/plugin/triage-backlog | informational | Read-only triage procedure for scan backlogs; pair with #46 results. |
| 48 | codex/security/plugin/fix-findings | informational | Fix + verify loop; keep fixes minimal and re-run pnpm checks per AGENTS.md. |
| 49 | codex/security/plugin/security-hardening | informational | Hardening proposals from scan evidence; candidate for future review. |
| 50 | codex/security/plugin/vulnerability-reports | informational | Report-writing from verified findings only. |
| 51 | codex/security/plugin/export-findings | informational | Export/track findings (SARIF etc.) into the tracker of record. |
| 52 | codex/security/plugin/changelog | informational | Version notes for the *Security* plugin itself; no Project S action. |
| 53 | codex/enterprise/admin-plugin | n/a | OpenAI's Admin plugin for ChatGPT Work (workspace roles/usage). A different product; no endpoint of ours is involved. |
| 54 | codex/enterprise/plugin-management | fixed + n/a | Marketplace file format adopted (#17: .agents/plugins/marketplace.json, local source, path relative to marketplace root). GitHub sync/workspace installation policies/.app.json app references are workspace-admin operations: add .app.json only after a ChatGPT-registered app id (asdk_app_…) exists for this server. |

## Annotation justifications (guidelines §6.3, for the portal scan)

Every tool advertises explicit readOnlyHint/destructiveHint/openWorldHint.
openWorldHint is false across the board: every tool is bounded to the
caller's company workspace (externally hosted ≠ open-world); no tool
searches the public web. readOnlyHint=true only for retrieval/compute
tools that cannot change state (incl. check_submission_eligibility,
match_consultants_for_requirement, prepare_submission_package —
explicitly writes nothing — track_campaign_responses, backup_manifest,
export_provenance, get_profile). destructiveHint=true for deletion
(delete_alert), revocation (revoke_access_token, withdraw_fingerprint),
release of a legal hold, cancellation (cancel_interview), closing
(close_requirement), irreversible sends/transactions (create_submission,
submit_to_open_requirement, send_campaign, approve_campaign) and
overwriting writes (update_*, upsert_*, set_*, attach_resume,
assign_consultant, mark_notification_read, shortlist,
import_consultant_workbook) — per §6.3 undoability alone does not justify
false. Deliberate exception: update_requirement writes a new immutable
version and preserves history, so it stays false. Additive creates
(create_*/record_*/post_*, confirm_rate, log_response, grant_consent,
schedule_interview, place_legal_hold, publish_fingerprint) stay false.
prepare_hotlist_email stays readOnly=false: it persists per-vendor drafts
(it does not send mail).

Output schemas: one shared loose object schema guarantees structured
results without rejecting service fields; precise per-tool output schemas
for 90+ tools were judged higher-risk (runtime rejection on unmodelled
fields) than the metadata benefit. Revisit if the portal scan flags it.

## Web ↔ MCP interaction: consent & revocation (post-audit fix)

Web and MCP are two adapters over the same feature services
(features/*/service.ts) with the same scope rule: team/actor come from the
Better Auth session on web and from the validated token on MCP — never from
arguments. Consent state therefore lives in one place and is enforced
identically on both surfaces at submission time (authorization active-window
check + consent holds in the shared submit service, with provenance events
appended either way). Plugin rules bind the MCP surface and the data
practices behind it (guidelines §4 user control/withdrawal; Security &
Privacy consent/retention), so revocation must exist wherever grant does.
Found asymmetries, now fixed:

- Authorization: grant existed on web (recordAuthorization fn) and MCP
  (record_authorization), but revokeAuthorizationRecord (service-tested)
  was exposed on neither. Added MCP revoke_authorization (bsr) and the
  web revokeAuthorization server fn.
- Consent proofs: grant on both (createConsentProof / grant_consent),
  revoke web-only (revokeConsentProof fn + my-candidates UI). Added MCP
  revoke_consent (consultant).
- Already symmetric: registry fingerprint publish/withdraw (MCP; web has
  no share UI), MCP token issue/revoke (admin MCP tool + CLI + signup;
  revocation checked on every token resolution, web sessions unaffected),
  legal holds (operator MCP tools only; no web surface).

Both new tools are destructiveHint:true (revocation, §6.3) and keep
history — revokedAt is set, rows are never deleted, and list tools still
show the record with its revokedAt timestamp.

## Blocked-external submission checklist (owner inputs)

1. Production HTTPS deployment of the MCP server at a stable /mcp URL;
   replace https://example.com/mcp in plugins/projects/mcp.json and in
   each skill's agents/openai.yaml; set MCP_PUBLIC_BASE_URL + issuer env.
2. Authorization server meeting docs/mcp-product.md prerequisites
   (discovery, PKCE S256, RFC 9207 iss, stable redirect registration,
   CIMD/DCR-or-provided client, read/write scopes, UserInfo email).
3. Domain verification: OPENAI_APPS_CHALLENGE_TOKEN at
   /.well-known/openai-apps-challenge on the MCP hostname (already served).
4. Public HTTPS pages: website, support, privacy policy, terms
   (remote-MCP submissions require all four; set MCP_RESOURCE_POLICY_URI /
   MCP_RESOURCE_TOS_URI for PRM mirrors). Privacy policy must cover data
   categories, purposes, recipients, retention, user controls.
5. Demo recording URL exercising the 5 positive cases; reviewer-ready
   demo account (sample data, no MFA/SMS/magic links), kept current.
6. OpenAI Platform: organization verification for Project S,
   api.apps.write/read permissions; global (non-EU) data-residency project.
7. ZIP the plugin root (plugin.json at ZIP root for portable format, or
   .codex-plugin layout; ≤100 MB) and submit With MCP; then Scan Tools,
   resolve findings, submit for review, publish when approved. Hosted-tool
   changes after that flow through daily scans/continuous review; package
   changes need a new version + review.

## Intentional exclusions (from plan/use-case)

- No UI widgets yet (#12 pattern recorded); headless workflows are complete.
- No plugin checkout/commerce (#16, #26, #28, #29, #36) — staffing records
  are actions in the customer's workspace, not goods.
- No MCP Events subscriptions yet (#15); alerts/notifications stay pull-based.
- No standard search/fetch company-knowledge pair (#9).
- No SIWC (#37) until an owned authorization server exists.
- Desktop-only stdio submission (#22) not pursued; remote HTTPS is the path.

Re-running this audit: fetch the landing page, extract /plugins/ links plus
the Codex/commerce/SIWC/Agents-API plugin links, diff against this table.

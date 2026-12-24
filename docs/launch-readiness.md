# Project S — launch readiness (read-only verification)

Date: 2026-12-15 (live responses show Tue, 15 Dec 2026 GMT). Repo: C:\Users\krish\Downloads\Projects\staff. Production: https://projects.mailchecker.workers.dev. Method: local file/git inspection, one pnpm lint:boundaries run, and GET requests only to production (plus one unauthenticated POST /mcp expecting 401). No code edits, commits, deploys, or production writes were made. This file is the only file written.

Product framing (verbatim): "Project S controls nothing about RTR/submissions/placements; it's one shared C2C workspace: bench side drops spreadsheets/Drive, TR side posts/uploads/searches/connects here."

## Verdict

Not ready for real people yet — the deployed core flows respond correctly, but three launch gates are open: (1) the initial git commit has not been made and a local identifier file is currently staged, (2) four public pages exist in local code but return 404 in production because they are untracked/not yet deployed, and (3) backup/PITR status and external uptime alerting are unverified in-repo. Fix the blockers below, redeploy, then run the founder manual steps with a real account.

## Blockers

### B1. No initial commit yet; one file already staged should not ship as-is

- Evidence: git log returns "fatal: your current branch 'main' does not have any commits yet". Branch is main.
- git status --porcelain total 471 lines: 449 "A " (staged additions), 14 "AM" (staged + unstaged modifications), 8 "??" (untracked). git ls-files --cached = 463 files.
- Untracked (8): src/features/reporting/index.ts, src/lib/email.test.ts, src/lib/email.ts, src/routes/_app/dashboard.tsx, src/routes/_public/contact.tsx, src/routes/_public/how-to.tsx, src/routes/_public/privacy.tsx, src/routes/_public/terms.tsx.
- Staged+modified (14 AM): .env.example, .issues/README.md, src/features/reporting/{aggregate.ts,charts.tsx,functions.ts,service.ts}, src/features/shell/nav.ts, src/features/teams/invitations.ts, src/lib/auth.ts, src/routeTree.gen.ts, src/routes/_app/_bench/candidates_.$id.tsx, src/routes/_app/_bench/matches.tsx, src/routes/_app/interviews.tsx, src/routes/_app/submissions.tsx.
- Must NOT be in the initial commit: .neon is already staged (A .neon; git ls-files --cached .neon returns .neon). It is a 109-byte file whose top-level keys are only orgId, projectId, branch (values not recorded here). No API key was observed among its keys, but it is a machine-local Neon project pointer and should be unstaged and gitignored before committing.
- Everything else secret-like is correctly excluded (see Verified-good).

Exact safe initial-commit sequence for the founder (not executed here):

    git status --porcelain
    git add -n .                         # dry-run; inspect every line
    git rm --cached .neon                # keep the local file, unstage it
    # add a line ".neon" to .gitignore, then re-check:
    git check-ignore -v .neon
    git add -A                           # respects .gitignore; stages the 8 untracked + 14 AM edits
    git status --porcelain
    git diff --cached --name-only        # then filter for ^\.env$ ^\.dev\.vars backup-before-neon ^\.neon$ ^dump/ ^dist/ ^\.output/ node_modules — expect no matches
    git diff --cached --stat
    git commit -m "chore: initial commit"

Note on this document: .gitignore line 10 is /docs/* with exceptions only for docs/mcp-product.md, docs/openai-plugins-audit.md, docs/b2b-c2c-marketplace-landscape.md (verified: git check-ignore -v docs/launch-readiness.md returns .gitignore:10:/docs/*). The same applies to e.g. docs/deployment-cloudflare.md. To version this file, either add a !/docs/launch-readiness.md exception or run git add -f docs/launch-readiness.md.

### B2. Four public pages are 404 in production (present in local code, not deployed)

- /privacy — live 404 (8383 bytes). Local: src/routes/_public/privacy.tsx exists, untracked (??).
- /terms — live 404 (8383 bytes). Local: src/routes/_public/terms.tsx exists, untracked (??).
- /contact — live 404 (8383 bytes). Local: src/routes/_public/contact.tsx exists, untracked (??); linked from privacy.tsx:88 and terms.tsx:93 (Link to="/contact").
- /how-to — live 404 (8383 bytes). Local: src/routes/_public/how-to.tsx exists, untracked (??).
- /docs/how-to — live 404 (8383 bytes). No route file (src/routes/docs/ contains only mcp-plugin.ts); no src/ references to /docs/how-to found. Previously reported 404 is confirmed still correct — there is no such route in code either.

These pages must be committed and redeployed (or links to them removed) before sending real users to legal/contact/how-to pages.

### B3. Backup / PITR status unknown (not configured in repo evidence)

- .neon (above) is the only Neon artefact in the repo root; it contains identifiers only (keys: orgId, projectId, branch).
- Grep of docs/*.md, root *.md, src/**/*.ts for PITR, point-in-time, backup found no backup/PITR runbook. Only hits: docs/openai-plugins-audit.md:98 mentioning a backup_manifest tool name, and src/mcp/tools.test.ts:139 listing 'backup_manifest' as a tool name. Neither describes database backups.
- Unknown / unverified: Neon plan tier, point-in-time-recovery/history retention window, branch backup/snapshot settings, and whether a restore has ever been drilled. Nothing was changed. Founder must check in the Neon console (project backups/PITR/branches) and record: plan, retention window, latest restorable timestamp, last restore test. Do not invite real user data until this is known.

### B4. No external uptime monitoring found in repo

- What exists is in-app only: GET|HEAD /healthz (src/routes/healthz.ts, handler healthResponse in src/mcp/http-adapter.ts) returning {"status":"ok","name":"projects","version":"0.1.0"} (53 bytes live), and observability enabled=true in wrangler.jsonc (Worker logs/traces in Cloudflare).
- No uptime-checker config, ping URL, or alert routing was found in the repo. If the founder configured one outside the repo, that is not visible here — verify and record it; otherwise set it up (steps in Founder manual steps) before real users depend on the site.

## Should-fix

- .neon handling (part of B1): unstage + gitignore, as above. .env.backup-before-neon is correctly ignored by .env* (.gitignore:15, confirmed by git check-ignore -v), so it would not stage — verified, no action needed beyond keeping it that way.
- src/routeTree.gen.ts is AM — ensure the committed version is regenerated after the 8 untracked route files are added, so /privacy, /terms, /contact, /how-to, /dashboard are in the tree that gets deployed.
- /pricing was not in the requested sweep list but was checked: live 200. Its route file src/routes/_public/pricing.tsx is staged. No action.
- MCP tool-name note: backup_manifest appearing in a tool list (src/mcp/tools.test.ts:139) is a reporting/export-style tool name per the audit doc reference; do not rely on it as a database backup mechanism. No evidence found that it backs up Postgres.

## Verified-good

### Git hygiene (secrets and large dirs)

- .gitignore contents (verified by reading the file): node_modules/, .env, .env.local, .output/, .vinxi/, dist/, *.log, .DS_Store, research-archive/, /docs/* (3 exceptions), dump/, .env*, .wrangler/, .dev.vars, .dev.vars.*, !.dev.vars.example.
- git check-ignore -v confirms: .env, .env.local, .env.backup-before-neon map to .gitignore:15 (.env*); .dev.vars to line 18; .dev.vars.local to line 19 (.dev.vars.*); dist to line 6; .output to line 4; node_modules to line 1; .wrangler to line 17; dump/foo.txt to line 14 (dump/).
- Local directory sizes (all correctly ignored): dump/ absent; dist/ 45 files / 10.9 MB; .output/ 216 files / 9.4 MB; node_modules/ 87,064 files / 882 MB; .wrangler/ present / ~0 MB.
- git add -n . dry-run would stage 22 paths (the 14 AM edits + the 8 untracked). Secret-pattern filter over the dry-run matched only .env.example. Filter over git ls-files --cached matched only .dev.vars.example, .env.example, .neon (B1), and source files with "token" in the name (src/lib/token-hash.ts, src/mcp/signup-token.ts, src/mcp/token-cli.ts, src/mcp/token-store.ts, src/routes/_public/invite/$token.tsx) — code, not credentials.
- .env.example / .dev.vars.example: every non-empty secret-shaped value is placeholder-like (matches replace/change/example/your-/localhost/127.0.0.1 patterns; e.g. BETTER_AUTH_SECRET len 33, DATABASE_URL len 61/65, REGISTRY_SALT len 35); RESEND_API_KEY and all POLAR_* secrets are empty; remaining non-empty values are non-secrets (MCP_HTTP_PORT, MAIL_PROVIDER, POLAR_ENVIRONMENT len 7). No real credential was identified in either example file. Values were not printed in this document.

### Boundary gate

- .dependency-cruiser.cjs exists (2,980 bytes).
- pnpm lint:boundaries (script: depcruise src, per package.json) exited 0: "no dependency violations found (517 modules, 1487 dependencies cruised)".

### Live GET sweep (https://projects.mailchecker.workers.dev, 2026-12-15)

Sequential curl requests; arrow shows first status and, where relevant, followed final status:

- / : 200 (25,377 bytes)
- /healthz : 200 — {"status":"ok","name":"projects","version":"0.1.0"}
- /login : 200
- /signup : 200
- /all-jobs : 307 to canonical query URL, then 200 after 1 redirect — now `GET /jobs` (public list renamed from `/all-jobs`; detail `/jobs/<slug>`)
- /onboarding : 307 to /login, then 200 (unauthenticated users sent to login — correct)
- /matches : 307 to /matches?candidateId=&requirementId=&q=, then 307 to /login?returnTo=..., then 200 after 2 redirects
- /docs/mcp-plugin : 200 (988 bytes)
- /privacy, /terms, /contact, /how-to, /docs/how-to : 404 (see B2)
- /pricing (extra check) : 200
- /api/public/requirements?limit=1 (twice) : 200 both times, 349 bytes, identical shape {"data":[{...one requirement...}],"count":1} — visible record titled "React Engineer", employmentType c2c, publishedAt 2026-12-12T16:47:16.382Z. Canonical now `GET /api/public/jobs?limit=1` (alias `/api/public/requirements`, same handler).
- POST /mcp without token (the one non-GET, per instructions): 401 Unauthorized, body {"error":"unauthorized","error_description":"Missing or invalid MCP bearer token"}, WWW-Authenticate Bearer with resource_metadata https://projects.mailchecker.workers.dev/.well-known/oauth-protected-resource and scope "projects.read projects.write"

### Authenticated E2E map (traced from code; not executed against production)

1. Signup — company email only. src/routes/_public/signup.tsx renders LoginPage mode="sign-up" from src/features/shell (with redirectIfAuthed). Server side in src/lib/auth.ts: Better Auth databaseHooks.user.create.before calls assertCompanySignupAllowed(email) + assertSignupProductRole(user.productRole), then after calls ensureFirstCompanyMembership. The rule lives in src/features/tenancy/company-email.ts: assertCompanyEmail/isCompanyEmail reject any address whose domain is in FREE_EMAIL_DOMAINS (gmail.com, googlemail.com, yahoo.com, yahoo.co.in, ymail.com, outlook.com, hotmail.com, live.com, msn.com, icloud.com, me.com, aol.com, proton.me, protonmail.com, gmx.com, mail.com, yandex.com, zoho.com, rediffmail.com, 163.com, qq.com) and malformed addresses; tests in company-email.test.ts assert gmail/yahoo/outlook/proton.me throw. Product role must be exactly bsr or tr (assertSignupProductRole in src/features/tenancy/company-signup.ts; productRole is a required Better Auth additional field in src/lib/auth.ts). Domain-derived company: companyNameFromDomain + stable companyIdForDomain — first signup for a domain creates that workspace; later same-domain users join by invite (per src/lib/auth.ts comment).
2. First MCP token (issued once, at signup). src/lib/auth.ts hooks.after middleware: only for ctx.path === '/sign-up/email', calls issueFirstCompanyToken(userId) from src/mcp/signup-token.ts, which loads the company via getCompanyProfileForUser, throws if no company membership or no productRole, then issueMcpTokenRecord({teamId, userId, role}, {role: productRole, label: 'First MCP token'}) from src/mcp/token-store.ts; only the hash is persisted. The token is attached to that single signup response as firstMcpToken. Founder implication: capture it during signup — it is not re-shown later; later tokens come from the issue_access_token MCP tool / src/mcp/token-cli.ts.
3. Onboarding gate. src/routes/onboarding.tsx: beforeLoad redirects to /login without a session; if getTeamContext().profileComplete is already true it redirects to the role home. The form (websiteUrl + linkedinUrl, both required) calls updateCompanyProfile, then navigates: bsr to /my-candidates, tr to /requirements (with default search params) [route renamed: `/requirements` → `/jobs/manage`]. Same gate in app shell: src/features/shell/login-page.tsx:215 and src/routes/_app.tsx redirect incomplete profiles to /onboarding.
4. Publish a requirement publicly. TR route src/routes/_app/_recruiter/my-jobs.tsx: create form (line 814) and JD-import form (line 937) have a "Publish to public listing" checkbox bound to isPublic (create-form default useState(true), line 135). Server: src/features/requirements/service.ts — createRequirementRecord stores isPublic ?? false and sets publishedAt only when public (update path lines 390-412 similar); Zod input src/features/requirements/functions.ts:44 (isPublic boolean default false). MCP create_requirement flows through the same record layer (src/mcp/tools.test.ts expects createRequirementRecord called).
5. Public listing. src/api/public.ts publicRequirementConditions requires isPublic=true AND status=open AND (no expiry or not yet expired); DB partial index at src/db/schema.ts:465-466. Surfaces: /all-jobs (src/routes/_public/all-jobs.tsx), /requirements/$id detail, GET /api/public/requirements (verified live; renamed surfaces: public list `/jobs`, detail `/jobs/<slug>`, canonical API `GET /api/public/jobs` with alias `/api/public/requirements`, same handler). Default is NOT public, so a requirement appears publicly only when explicitly set isPublic=true.

Broken-link check (code): systematic extraction of every href=/to=/to:/navigate target under src/ found 20 distinct targets (/, /activity, /all-jobs, /billing, /candidates, /candidates/$id, /contact, /dashboard, /interviews, /login, /matches, /my-candidates, /my-jobs, /onboarding, /requirements, /requirements/$id, /signup, /submissions, /team). Every target has a corresponding route file under src/routes/ (verified by directory listing). Only mismatches are deployment-state: /contact (and linkers /privacy, /terms) and /how-to have route files locally but 404 live (B2); /docs/how-to has neither a route file nor any src/ reference, and 404s live — consistent, not a broken in-app link. Header Candidates link renders only when authed (src/components/site-header.tsx). Rename update: `/all-jobs` → `/jobs`, `/requirements/$id` → `/jobs/<slug>`, workspace `/requirements` → `/jobs/manage`.

### Monitoring present in config

- GET|HEAD /healthz returns {"status":"ok","name":"projects","version":"0.1.0"} (src/routes/healthz.ts, healthResponse in src/mcp/http-adapter.ts).
- wrangler.jsonc: observability enabled=true (Cloudflare Worker logs/traces); worker name projects, workers_dev=true, assets from .output/public, Hyperdrive binding HYPERDRIVE (id present; localConnectionString points to 127.0.0.1 for local dev only — no production credential in file), rate limiters PUBLIC_RATE_LIMITER 60/60s and MCP_RATE_LIMITER 120/60s, queue producer ALERT_QUEUE to projects-alerts. Vars BETTER_AUTH_URL and MCP_PUBLIC_BASE_URL both set to production origin. compatibility_date 2026-04-01, nodejs_compat enabled.

### CI

.github/workflows/ci.yml (name ci; triggers: push to main, pull_request; concurrency ci-<ref> cancel-in-progress):

- Job verify (ubuntu-latest): checkout v4, pnpm/action-setup v4 (pnpm 10.34.7), setup-node v4 (Node 24, pnpm cache), pnpm install --frozen-lockfile, pnpm lint, pnpm lint:boundaries, pnpm typecheck, pnpm test:unit.
- Job integration (ubuntu-latest, postgres:18 service on 5432, DATABASE_URL postgresql://postgres:postgres@localhost:5432/projects_test, REGISTRY_SALT ci-registry-salt): same setup, pnpm db:migrate, pnpm test:integration, pnpm build.
- No deploy job: no wrangler deploy, no Cloudflare credentials/secrets, no publish step. Deploys remain manual via deploy:cf script (package.json: clean-output + vite build --config vite.cloudflare.config.ts + wrangler deploy --config .output/server/wrangler.json).

## Founder manual steps

In order; steps 1-3 close blockers, step 4 is real-account verification, step 5 sets up monitoring (service-agnostic; no account created during this verification).

1. Commit safely. Follow B1 exactly: inspect git add -n ., git rm --cached .neon, add .neon to .gitignore, git add -A, confirm secret-pattern filter over git diff --cached --name-only returns nothing, confirm src/routeTree.gen.ts staged version includes new public routes, then commit. Decide /docs/* ignore rule for this file (git add -f docs/launch-readiness.md or .gitignore exception).
2. Verify backups in Neon console. Open project identified by local .neon file; record plan tier, PITR/history retention, latest restorable point, branch backups. Perform/schedule restore drill into throwaway branch. Record answers in runbook (respecting /docs/* ignore). Do not onboard real customer data until retention known and acceptable.
3. Redeploy and re-check 404s. After committing, deploy (pnpm deploy:cf per package.json / docs/deployment-cloudflare.md runbook — Hyperdrive + Queue + Worker secrets must already exist) and re-run curl status checks for /privacy, /terms, /contact, /how-to — expect 200 each. Keep /docs/how-to out of published links (no such route; use /how-to).
4. Real-account E2E (founder clicks, in order):
   a. /signup: try free-domain email (e.g. gmail.com) — expect company-email rejection. Then sign up with company-domain email, role TR first.
   b. Capture firstMcpToken from that signup response (shown once only). Confirm MCP tools/list POST /mcp with Authorization Bearer token succeeds; without token expect 401 (already verified live).
   c. Complete /onboarding: website + LinkedIn URLs (both required). Expect redirect to /dashboard (Jobs workspace desk: `/jobs/manage`). Sign out/in — no onboarding loop.
   d. Create requirement via My Jobs with "Publish to public listing" checked, and a second unchecked. Confirm published one appears on /jobs and GET /api/public/jobs?limit=5 (alias GET /api/public/requirements?limit=5, same handler), unpublished in neither.
   e. Second account, role BSR, different company domain; complete onboarding; expect /my-candidates. Confirm bench visibility only within that workspace.
   f. Click every footer/header/nav link logged-out and logged-in; confirm no 404s (especially /contact from /privacy and /terms footers).
   g. Test logout/login persistence; confirm /matches, /onboarding, /jobs/manage redirect unauthenticated visits to /login (verified logged-out; re-verify logged-in pages load).
5. External uptime check (free, ~10 min, any provider — UptimeRobot, Healthchecks.io, Better Stack free tier, etc.):
   a. Create account on a free monitoring service (founder action; not done here).
   b. HTTP monitor: URL https://projects.mailchecker.workers.dev/healthz, GET, interval 5 minutes (free-tier typical), expected 200.
   c. Keyword check: body contains "status":"ok".
   d. Alert contacts: founder email minimum; enable down + recovery alerts.
   e. Optional secondary monitors: / expecting 200, and /api/public/jobs?limit=1 expecting 200 (alias /api/public/requirements?limit=1, same handler).
   f. Test alert: point throwaway monitor at wrong URL, confirm alert arrives, fix it. Record provider, monitor names/IDs, intervals, recipients in runbook.
   g. Keep Cloudflare Worker logs (observability enabled) as log source; note review location; set weekly check reminder.
6. After steps 1-5 pass: re-run live sweep, update Verdict/Blockers here with dates/evidence, only then invite first real users.
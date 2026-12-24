# B2B C2C Staffing Marketplaces — Landscape & Project S Verdict

Saved: 2026-12-12. Source list: user research (ChatGPT-assisted, pasted in session)
plus spot-verification fetches of every homepage on 2026-12-12 (all HTTP 200).
Companion docs: `docs/openai-plugins-audit.md` (OpenAI plugin pages),
`docs/mcp-product.md` (auth model).

## Project S's three tests (user criteria)

1. The application should not exist in the current world (novelty).
2. The problem must still be unsolved — if already solved, building is wasted time.
3. Every corner of the app must be addiction-grade (daily habit loops),
   not just a place users occasionally visit.

## 1. Dedicated B2B C2C marketplaces (user list, verified live)

### 1. CompanyBench — India + US — Strong B2B match per user list
- https://companybench.com/ · Vendor portal: https://companybench.com/us/vendors
- Verified homepage: "Hire contract & C2C developers in India… one contract,
  one GST invoice", "Contract starts in 48 hours", "We go to the vendors".
- Model: managed aggregator / single contracting counterparty, NOT self-serve
  exchange software. Different business from Project S: useful supply partner
  or buyer-side competitor, not a copyable product.

### 2. BenchXchange — India
- https://www.benchxchange.in/home
- Verified homepage: "India's only verified B2B platform where IT staffing
  firms, delivery organizations, and GCCs trade bench talent directly —
  company to company. No middlemen. No job boards." Claims: 75+ verified
  companies, 24-48h match, 95% success (self-reported, unverified).
- Closest India positioning to Project S cross-company flow. Its own copy
  ("Not Naukri. Not WhatsApp. Not LinkedIn") is evidence the problem is
  still unsolved: the incumbent workflow is WhatsApp/email.

### 3. ZignalTalent — US — closest feature overlap
- https://www.zignaltalent.com/
- Verified homepage: "Post C2C, W2 and 1099 IT requirements and bench
  consultants, get matched with a screening report, and share resumes only
  with approval." Company email verification; "Email blasts and forwarded
  resumes, replaced."
- Overlap: paste-in matching + consent-gated resume sharing.
- Difference: document-sharing approval is not Project S's bundle —
  client-scoped authorization records (scope + validity window), sourced
  rate confirmation, conflict gates, append-only provenance export, and
  MCP/agent-native operation (submit from ChatGPT/Codex/Claude).

## 2. US C2C staffing / bench marketing platforms (user list, verified live)

### 4. StaffEarn — US + India
- https://staffearn.com/ — "AI-powered C2C IT recruitment platform…
  connect US IT recruiters with pre-vetted bench sales consultants",
  hotlists, H1B/GC/USC/OPT. Portal + hotlist distribution model.

### 5. Hiring42 — US
- https://www.hiring42.com/ — "Bench sales recruiters get alerts the moment
  a C2C requirement fits one of their consultants." Free; claims 2,000+ new
  C2C jobs daily (unverified). Habit lesson: instant match alerts are
  their entire pitch — Project S has alerts/notifications in the backend
  and MCP tools, but no web notification surface today (see §5).

### 6. BenchZero — US
- https://www.benchzero.com/ — job portal + vendor lists; claims 10K+ jobs /
  1M+ profiles (unverified marketing figures).

### 7. Benchinfo — US
- https://www.benchinfo.com/ — free C2C/IT job portal for consultants,
  bench sales and employers; free posts, job alerts, hotlists.
  Free-board economics compete on volume, not compliance.

### 8. ActiveJobs.us — US
- https://www.activejobs.us/ — "bench consultants meet live US IT
  requirements", role dashboards, bulk apply, job alerts, app download.

### 9. NomadicTek — US
- https://www.nomadictek.com/ — C2C/W2/1099/FT jobs, resume upload,
  requirement posting, vendor management. Own copy: recruiters "lose hours
  copying job descriptions, chasing vendors over email" — again, the pain
  is workflow, not listings.

### 10. HireDock — US (hiredock.in)
- https://hiredock.in/ — free posting, bench marketing, recruiter/vendor
  networking. Thin/static presence relative to the US portals above.

## 3. Added by user 2026-12-12 — verified live

### 11. IT Connect — India — https://itconnect.in/
- Title: "IT Connect — IT jobs, freelance work and C2C bench staffing".
- Verified snapshot 2026-12-12: 8 open roles, 78 job seekers/freelancers,
  13 bench consultants listed. Sections: Jobs / Candidates / Bench talent /
  Companies. Jobs dated Nov 2026 (Thane/Mumbai/Bangalore/Delhi/remote).
- Model: India job board + freelance + a bench section. NOT a closed B2B
  exchange (public listings, candidate-side focus). Very thin bench
  liquidity (13) — shows how hard the supply side is. Name/scope overlap
  risk for SEO/"bench" in India, not a feature competitor yet.

### 12. OnBenchMark — India — https://www.onbenchmark.com/
- Title: "Hire Developers from 20,000+ Vendors | OnBenchMark".
- Verified homepage claims: 20,697 registered vendors, 15,914 developer
  profiles, 9,200 jobs posted; "Post a job free, first profiles in
  24-48 hours" / "hire in ONE day"; work-order example ₹2,35,000/month.
- Pricing shown on homepage banner: Premium ₹7,500/month,
  Enterprise ₹20,000/month (50% offer). /pricing and /for-vendors 404
  at fetch time.
- Model: buyer-posts-job → vendor profiles marketplace/VMS-light.
  This is the strongest India DISTRIBUTION threat to a listings-first
  Project S (vendor count + paid plans already commercialized).
  Numbers above are the company's own claims — unverified. No homepage
  evidence of consent-authorization ledgers, rate-source proof,
  duplicate-submission protection, provenance export, or agent/MCP access.

## 4. User's shortlist + buying criteria (preserved verbatim in substance)

Worth testing first: CompanyBench (vendor-to-client supply), BenchXchange
(India company-to-company), ZignalTalent (matching + controlled submissions),
StaffEarn (requirements + hotlists), Hiring42 (automated matching),
BenchZero (bench marketing), Benchinfo (C2C requirements/matching).

Caution (user's own, endorsed): newer platforms/portals ≠ mature closed B2B
exchanges; advertised membership/activity figures are NOT independently
verified. Test live listings and company verification before paying.

Look-for-beyond list: company registration + GST/EIN verification;
separate Supplier/Vendor and Requirement/Buyer accounts; private consultant
database; requirement posting with rates + duration; direct vendor-to-vendor
submissions; duplicate resume protection; commission/margin negotiation;
placement and payment tracking. "These features matter much more than
simply having thousands of job listings."

Project S today already covers: company-email-verified accounts, private
company-scoped bench, requirements with rates/duration, direct cross-company
submissions (BSR to TR), duplicate warnings (in-firm + opt-in hashed
registry), consent/authorization + rate-source gates, placement status +
provenance. NOT yet covered: GST/EIN verification, margin/commission
negotiation, payment tracking/escrow, public vendor discovery depth.

## 5. Addiction audit — every corner of Project S today

Honest baseline: Project S is currently a work-necessity tool (users come
because work is stored there), not a designed habit product. Backend loop
pieces exist (alerts/notifications, daily_bench_briefing, pipeline_review);
the web UI surface for timely triggers does not (no notification inbox UI,
no polling/realtime found in routes; no PWA/push in deps).

| Corner | Hook today | Missing hook | Now → potential |
|---|---|---|---|
| Home / public requirements | Fresh requirement feed | Personalized "fits your bench" digest | 3 → 8 |
| Bench / Candidates | Search, import, hotlist data | Idle-days counter ("₹X/day idle"), match alerts | 5 → 8 |
| My Jobs / Requirements (TR) | Post + match scores | "3 consultants fit this, 1 needs consent" nudge | 5 → 8 |
| Submissions | Status pipeline, consent/rate proof | Status-change push, expiring-consent warning | 4 → 8 |
| Interviews | Calendar list | Morning-of reminder, feedback-pending chase | 4 → 7 |
| Activity | Audit trail feed | Daily briefing as home (who did what, money moved) | 3 → 7 |
| Alerts / Notifications | MCP tools only | Web inbox + email digest (Hiring42-style instant match alert) | 2 → 9 |
| MCP / Chat (agents) | Submit/shortlist/audit by chat, prompts | Scheduled morning briefing into their existing AI chat | 6 → 9 |
| Provenance / Export | Dispute-grade proof bundle | "Submission-proof" share page vendors forward instead of resume blasts | 4 → 8 (lock-in, not daily) |
| Team | Members/tokens | Nothing needed; low-frequency by nature | 2 → 3 |

Addiction here must mean professional habit (timely, money-linked triggers
+ zero typing), never consumer streaks/gimmicks. Highest-leverage loops:
(1) instant match alert when a requirement fits your bench, (2) morning
briefing (bench idle cost + expiring consents + today's interviews),
(3) paste-anything ingestion (JD/resume → structured record, already in MCP),
(4) proof bundle as the artifact that replaces resume blasts.

## 6. Rating against the three tests

| Test | Score | Evidence |
|---|---|---|
| 1. Does not exist in current world | 6/10 | Strictly false at category level: 12 live competitors, several with matching. True only for the exact bundle: closed company-scoped bench + client-scoped authorization ledger + sourced-rate & conflict gates + append-only provenance + cross-company BSR/TR flow + MCP/agent-native submission. No fetched homepage showed that combination. Pitching Project S as "another bench marketplace" = 6/10 becoming 2/10. |
| 2. Problem still unsolved | 8/10 | Competitors' own copy is the proof: BenchXchange vs WhatsApp, Zignal vs email blasts, NomadicTek vs copying JDs/chasing email. Duplicate submissions, consent ambiguity, and idle-bench cost remain daily pain. Caveat: the unsolved core is workflow/trust/compliance, not listing supply. |
| 3. Addiction in every corner | 4/10 today, 7-8/10 potential | See §5. Loop machinery partially exists (alerts, briefings, MCP prompts) but timely triggers are not surfaced in web; no push/digest/realtime. Buildable without re-platforming. |
| Market proof someone pays | 7/10 | OnBenchMark sells ₹7.5k-20k/mo plans on its homepage; US portals monetize subscriptions. Demand for the category is proven; willingness to pay for compliance/proof specifically is NOT yet proven (liquidity does that proving). |
| Liquidity risk (inverse) | 3/10 confidence | Two-sided verified-company liquidity is the graveyard: IT Connect shows 13 bench consultants; BenchXchange claims 75+ companies. Vendor-count claims (20k / 1M profiles) across this landscape are unverified. |

## 7. Verdict: MOVE — 7/10, conditional

Move, but NOT as a bench listings marketplace (that race is crowded and
OnBenchMark/Zignal already lead on supply). Move as the compliance-and-proof
+ agent-native workflow layer for C2C staffing — the corner none of the 12
owns. Conditions / kill criteria:

1. Liquidity proof in 60-90 days: 10-20 real staffing companies actually
   submitting cross-company through Project S. No flow = pivot or stop;
   two-sided supply is make-or-break.
2. Ship the habit triggers in §5 (match alerts, morning briefing surface,
   expiring-consent + interview nudges) before any marketplace marketing.
3. Lead every screen with proof artifacts (authorization, rate source,
   provenance) — that, plus MCP/chat submission, is the 6/10 novelty;
   listings volume is not.
4. Do not fight OnBenchMark on vendor counts or free job boards (Benchinfo)
   on volume; fight on trust/compliance where they are silent.
5. Test (don't buy blind): CompanyBench supply, BenchXchange access,
   ZignalTalent matching quality, OnBenchMark vendor responsiveness —
   with live requirements, per the user's own caution.

## 8. ZignalTalent MCP — verified live (2026-12-12) + Project S live MCP test

Zignal ships a real remote MCP at https://www.zignaltalent.com/api/mcp
(unauthenticated tools/list returns JSON-RPC -32001 sign-in message with
proper PRM /.well-known/oauth-protected-resource pointing at their OWN
authorization server; OAuth or personal API key, revocable in
Settings → Integrations). 21 documented tools: whoami, search_jobs,
search_consultants, list_my_posts, get_updates (cursor feed since last
check), post_job, post_consultant, import_from_ats (30 named ATSs +
generic/schema.org; re-send updates, incomplete records become drafts),
update_post (pause/resume/close/extend), get_matches (score + screening
checks), request_resume/list_requests/answer_request (owner-approved
resume sharing), list_my_consultants, submit_consultant (one-firm
submission hold), list_submissions, get_pipeline, update_submission
(two-sided accept/withdraw semantics), list/read/send conversations.
OnBenchMark/BenchXchange/CompanyBench /mcp probes returned 404 — no
public MCP found.

Project S live test (stdio client, real token, 2026-12-12): 95 tools,
5 prompts, 3 resources all answered; instructions named only real tools;
anon call correctly errored; strict-arg errors were clean. Loopholes
found and fixed same day:

1. Unbounded lists: list_consultants {} returned 120 rows / 265 KB;
   most list/search schemas had no limit. Fixed: pageLimit/pageOffset on
   the big list schemas + central pagination in tools/index.ts
   (default 50, max 200, totalCount/hasMore/nextOffset) + resource caps.
   Remaining: services silently cap fetches at 200 rows (candidates,
   requirements, clients) — totalCount can understate beyond 200.
2. Thin/confusable descriptions: 24 tools under 60 chars, 1 of 95 said
   when to use it. Fixed: 21 rewrites + list/search desk-twin wording
   (list_consultants BSR vs search_consultants TR are the same query).
3. Internal ids leaked in results (teamId, createdById on rows).
   Fixed: central trimInternalIds in the dispatcher.

Built-so-far-that-people-can-use (Project S vs Zignal, shipped today):
breadth TL 9 (95 tools incl. provenance/operator depth) vs Z 6 (21);
core loop polish TL 6 vs Z 8 (resume request/answer pair, get_updates,
conversations, post pause/extend TL lacks or differs on);
cross-company network TL 5 (public requirements + cross submits;
consultant discovery stays in-firm by design) vs Z 8;
compliance/provenance TL 9 (authorization ledger, rate source,
append-only export) vs Z 5 (screening + one-firm hold);
integrations TL 4 (workbook import) vs Z 8 (ATS import + webhooks);
auth UX TL 5 (opaque tokens or external IdP) vs Z 8 (own OAuth AS +
API keys + revoke UI). Overall shipped usability: TL 6.5/10, Z 8/10 —
TL foundation is broader/harder (consent, provenance, MCP depth);
Zignal loop polish/integrations are the gap to close, in that order:
get_updates-style change feed, resume request/answer between firms,
ATS/webhook import, notification surface (see audit §5).

Re-check triggers to re-rate: measurable cross-company liquidity,
a competitor shipping consent/provenance or MCP submission, OnBenchMark
vendor quality proving real at scale.
## 9. Exhaustive sweep 2026-12-12 (22 search angles, 78 new domains)

What Project S solves (from GLOSSARY.md): BSRs market consultants to TRs.
Bench work today lives in spreadsheets/Google Drive/email; TR work is
scattered across inboxes and tools (post here, resumes there, search by
hand). Project S is one shared C2C workspace: bench maintained here
instead of sheets/Drive, requirements posted here, candidates
uploaded/searched/filtered here, both sides connected here — operable from
web and from AI assistants via MCP. Project S controls nothing about
RTR/submissions/placements; it's one shared C2C workspace: bench side
drops spreadsheets/Drive, TR side posts/uploads/searches/connects here.

Direct applications found (verified live unless noted):

- **Zapplic Vendor Marketplace** (zapplic.com/marketplace) — NEAREST direct:
  private network between staffing agencies; share jobs/bench with names,
  clients, rates hidden; approve each introduction; lock the split; log every
  disclosure; bench sales with availability/visa/rate, hotlists, RTRs signed
  online, duplicate-to-end-client flag. No MCP evidenced (/mcp probe 405),
  no hash-chained provenance bundle on homepage evidence.
- **BenchBee** (benchbee.io) — verified IT consultancies list consultants +
  open roles; agencies post jobs; direct match, no commission. No MCP (406).
- **StaffSync360** (staffsync360.com) — bench sales software: consultants,
  hotlists, vendor submissions, reverse job search, ATS+CRM+bench in one.
- **Knuckler AI** (knuckler.app) — bench sales for IT staffing: tailored
  resumes, hotlists, submission pipeline + follow-up reminders + duplicate
  warnings. By invitation.
- **Conrep** (conrep.com/products/bench-sales; fetch timed out, search
  evidence) — hotlist submission from Outlook without requisitions, matching,
  interviews.
- **TeckApps** (teckapps.com; pricing-page search evidence) — bench sales
  hotlist tracking consultant bench time, prevent duplicate submissions.
- **Varajen** (varajen.com; DNS dead at fetch) — bench-sales workspace:
  availability, hotlists, submissions, follow-up, placements.
- **MetaIntuit** (metaintuit.com; bot-check at fetch) — consultants, bench
  submissions, hotlists, timesheets end-to-end.
- **PeerHire.ai** (403 at fetch; search evidence) — agency coordination over
  ATS: clients, shortlists, submissions, representation, placements.
- **OpeningsPortal** (openingsportal.com) — candidate submission platform for
  EU staffing agencies: ownership rules, commission visibility.
- **Grapphen** (grapphen.com) — CRM + portals: partner agencies submit via
  their own portal, first submitter owns candidate 180 days; messaging incl.
  WhatsApp.
- **OpusHire** (opushire.me) — multi-vendor management: share requisitions
  with approved agencies, stop duplicate submissions at upload.
- **TAP Recruiter** (taprecruiter.com) — agency-to-agency job sharing and
  split placements with permission-based candidate introduction.
- **Velorona** (velorona.com/subvendors) — subvendor portal (invoice/hour
  auto-matching focus). **RMT Portal** (rmtportal.com; connection reset) —
  prime-vendor contact consolidation.

MCP-first recruiting wave (competitor tooling context): 100Hires MCP (130
API tools), Pin MCP (pin.com/mcp), RightMatch MCP (37 tools), Workable MCP,
Spott MCP (mcp.spott.io), GigHQ MCP, Kalent MCP (recruiting firms/staffing),
The Cognitive MCP, HiringThing ATS+MCP. WorkInsiders list notes first-party
MCPs at Greenhouse (beta), Workday (early access), Loxo, Recruit CRM,
PCRecruiter, Ashby, Zoho Recruit; Bullhorn has no first-party MCP found —
community/partner servers exist (Vinkius Bullhorn MCP partner, Osher).
None of these is a C2C bench/consent/provenance network; they expose ATS
records to agents.

Adjacent giants via queries: Beeline / SAP Fieldglass / Workday VNDLY /
Magnit (enterprise VMS — client-side contingent workforce, not firm-to-firm
bench exchange); Bullhorn/Loxo/Pinpoint/Dynamics 365 agency portals
(ATS-side submission intake).

Existence verdict update: every pillar exists somewhere — intra-firm bench
sales software (6+), cross-firm private sharing (Zapplic, BenchBee),
duplicate prevention (TeckApps, Knuckler, OpusHire, Grapphen ownership),
online RTR (Zapplic), ATS MCPs (many). No fetched product combines:
cross-firm bench/requirement exchange + client-scoped authorization ledger
+ sourced-rate/conflict gates + append-only verifiable provenance +
agent/MCP submission. Novelty 6/10 -> 5/10; problem-unsolved stays 8/10
(fragmentation across 78 domains is itself the evidence).

## 10. Core-idea correction (owner, 2026-12-12) — read before re-framing

Earlier sections framed Project S as in-app submission/marketplace. Owner
correction, now canonical in AGENTS.md + GLOSSARY.md (Submission) + README:

- **Submissions happen by email only.** No app — Project S or any
  competitor — submits inside the product. Email + confirmation is the
  firms' existing process. Bench tracks their work, TR tracks theirs;
  Project S is only the shared workspace around that flow and never
  sends or replaces the emailed submission. create_submission = record
  a workspace note that a team emailed a submission, nothing more.
- **Project S is WhatsApp for bench + TR** (coordination/messaging
  between firms), **LinkedIn for their work** (professional work identity
  and reputation), **ChatGPT to chat and work** (MCP agent does the work
  in chat). Project S controls nothing about RTR/submissions/placements;
  it's one shared C2C workspace: bench side drops spreadsheets/Drive, TR
  side posts/uploads/searches/connects here.
- Gap this exposes vs the core idea: cross-firm conversations/messaging
  (WhatsApp leg) do not exist in Project S yet — Zignal has
  list/read/send conversations; Project S has submissions/interviews
  records but no firm-to-firm thread. Work-identity/reputation (LinkedIn
  leg) is only consultant profiles today, no firm/person reputation graph.
  ChatGPT leg (MCP) is built. See AGENTS.md Core product idea.

## 11. Reference builds checked 2026-12-12: OpenSEO + FresherFlow MCPs

User direction: use these two production MCPs as the proper-build reference.
Checked: OpenSEO connected MCP (60+ tools via catalog) + local repo
FresherFlow/.repos/open-seo/src/server/mcp/ (68 tool files, own OAuth
provider, transport, instrumentation, output-schema contract tests);
FresherFlow live MCP https://mcp.fresherflow.in/mcp (unauthenticated
tools/list -> 401 JSON-RPC -32001 with PRM at /.well-known/oauth-
protected-resource/mcp, scope mcp; tool list itself is auth-gated) and
its portable plugin manifest (DCR OAuth, real website/support/privacy/
terms URLs, 512px icon, capabilities/defaultPrompt).

OpenSEO patterns Project S adopts (in priority order):

1. Shaped output schemas, not one loose {}: list outputs declare
   {rows/items, totalCount, hasMore, page/pageSize} with passthrough;
   core object fields typed, extras allowed. Contract-tested
   (their output-schema-contract.test.ts). Project S paginateList
   already returns exactly that shape — schema now declares it.
2. Field-level .describe() on every input (limits, examples, units):
   the only param documentation the model sees. Project S has this
   only on pageLimit/pageOffset so far — P0 backlog for core tools
   (authorization, submission, rates, imports).
3. Descriptions carry behavior + sequencing: pass-returned-id guidance,
   call-list-first duplicate avoidance, cost/credit notes, undo
   semantics (archive can be undone), expiry consequences. Backlog:
   upgrade create_* workflow descriptions the same way.
4. One catalog, many adapters: registerOpenSeoTools(register) feeds
   both their MCP server and EveryApp gateway. Project S TOOLS array
   already is a single catalog (stdio + HTTP + web route). Keep it so.
5. Web/MCP parity by construction: handlers call the same permission
   gate + same Zod schema as the dashboard server function (their
   requireOrgPermission + createProjectSchema reuse). Project S:
   shared feature services + contracts — already aligned.
6. Per-tool instrumentation wrapper (timing/errors) and optional _meta
   in outputs. Project S appends activity per call; duration in _meta
   is the cheap add. Backlog.
7. Own OAuth AS + API keys + connections UI (OpenSEO oauth-provider.ts,
   api-key-auth.ts, connections.ts; FresherFlow DCR in manifest).
   Project S remains external-IdP JWT / opaque tokens — the standing
   blocked-external item; DCR manifest mode is the FF-proven shortcut
   if the chosen IdP supports it.
8. Human-readable text formatters/tables alongside structuredContent.
   Project S sends JSON text today — acceptable for models; revisit
   only if transcripts show readability problems.
9. Preview/estimate-before-commit tools (their estimate_*_cost;
   Project S already has preview_consultant_import +
   prepare_submission_package writes-nothing pattern). Keep expanding
   previews instead of guarding writes by refusal alone.

FresherFlow plugin-manifest pattern (submission-ready, already mirrored):
portable plugin.json + mcp.json with OAuth DCR, all listing URLs filled,
icon asset, capabilities, defaultPrompt, longDescription stating
limitations explicitly (draft-vs-live, applies on employer site).
Project S manifests match this shape; URLs remain owner-blocked.

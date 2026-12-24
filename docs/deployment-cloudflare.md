# Cloudflare deployment runbook — Project S

Status: **setup complete, NOT deployed.** Deploy only on the founder's call.
Target: Workers Paid ($5/mo), one Worker, Hyperdrive to PostgreSQL.

## What is wired

| Piece | Where |
|---|---|
| Worker config (bindings, vars, assets, observability) | `wrangler.jsonc` (source), merged by Nitro into `.output/server/wrangler.json` (generated) |
| Cloudflare build (Nitro `cloudflare-module` preset, entry pinned) | `vite.cloudflare.config.ts`, `pnpm build:cf` |
| DB driver duality | `src/db/index.ts`: Hyperdrive + postgres.js (`prepare: false`) on Workers, `pg` Pool on Node. Lazy proxy; switches to Hyperdrive whenever the binding appears |
| Alert queue producer | `createRequirement` enqueues `{teamId,userId,requirementId}` when `ALERT_QUEUE` exists, else inline dispatch (unchanged locally) |
| Alert queue consumer | `src/plugins/alert-queue.ts` (`cloudflare:queue` Nitro hook) |
| Rate limiting | `PUBLIC_RATE_LIMITER` 60/min/IP, `MCP_RATE_LIMITER` 120/min/IP bindings; checked in `src/routes/api/public/jobs.ts` (alias `src/routes/api/public/requirements.ts`, same handler) + `src/routes/mcp.ts` via `src/lib/cloudflare-env.ts`. In-process limiters remain the Node fallback |
| MCP over fetch | Existing `src/mcp/http-adapter.ts` + thin routes — no `node:http` on Workers. Stdio MCP stays local Node only |
| Scripts | `build:cf`, `dev:cf`, `deploy:cf`, `deploy:cf:dry`, `cf:types`, `cf:smoke` |

Verified locally (2026-12-12): lint ok, typecheck ok, 355 tests ok,
`wrangler deploy --dry-run` ok (6.48 MB / 1.48 MB gzip, all bindings),
Miniflare smoke (`pnpm cf:smoke`): `/healthz` 200, `/` SSR 200,
`/api/public/requirements` 200 with real DB row via Hyperdrive-local (canonical now `GET /api/public/jobs`, alias `/api/public/requirements`, same handler),
`/mcp` unauthenticated 401 — see the local-proxy caveat below.

## Known local-emulation caveat (read before deploy day)

Miniflare / `wrangler dev` (the local Hyperdrive proxy + Windows workerd)
drops a reused postgres.js connection: the first DB query per isolate
succeeds, a second DB-touching request can reset the socket
(`ECONNRESET`). Production Hyperdrive is a managed pooling proxy built
for connection reuse, so this is expected to be a local-only emulation
limit — but it is **not proven** until deploy. The post-deploy smoke
below therefore sends **two sequential DB-backed requests** as a
go/no-go gate. If the second fails on the real edge, roll back (below)
and debug the driver there; the Node/Cloud Run build is untouched.

## Deploy day — ordered steps

Prereqs: Workers Paid plan on the account; `pnpm install`; a
**publicly reachable PostgreSQL** (Hyperdrive cannot reach your laptop).
Fastest: create a free Neon or Supabase Postgres, then either
`pg_dump` the local DB and restore, or point a scratch env at it and run
`pnpm db:migrate` there first (creates fresh schema; copy data after).

1. Login: `pnpm exec wrangler login`
2. Queue: `pnpm exec wrangler queues create projects-alerts`
3. Hyperdrive:
   `pnpm exec wrangler hyperdrive create projects-db --connection-string="postgres://USER:PASS@HOST:5432/DB?sslmode=require"`
   Put the returned id into `wrangler.jsonc` under `hyperdrive[0].id`
   (replace `REPLACE_WITH_HYPERDRIVE_ID`).
4. Vars: edit `wrangler.jsonc` vars — `BETTER_AUTH_URL` and
   `MCP_PUBLIC_BASE_URL` = the real `https://` origin (the workers.dev URL
   works for the first deploy: `https://projects.<subdomain>.workers.dev`).
5. Secrets (never in git):
   - `pnpm exec wrangler secret put BETTER_AUTH_SECRET`
   - `pnpm exec wrangler secret put REGISTRY_SALT`
   - optional, only if used: `OAUTH_ISSUER` / `MCP_JWT_*`, `OPENAI_APPS_CHALLENGE_TOKEN`
6. Dry run: `pnpm deploy:cf:dry` — must pass with the real hyperdrive id.
7. Deploy: `pnpm deploy:cf`
8. Post-deploy smoke (go/no-go):
   - `GET /healthz` → 200
   - `GET /api/public/jobs?limit=1` (alias `GET /api/public/requirements?limit=1`, same handler) → 200, then **again** → 200 (connection-reuse gate above)
   - `GET /` → 200 HTML
   - `POST /mcp` initialize without token → 401 `unauthorized`
   - `POST /mcp` initialize with a real bearer token → 200
   - Sign in via the web UI (checks Better Auth + DB session)
9. Custom domain (when ready): add the domain to the account, then set
   the `vars` origins to it and redeploy; or add a `routes` entry in
   `wrangler.jsonc`. Update `BETTER_AUTH_URL` / `MCP_PUBLIC_BASE_URL` to match.

## Rollback

- `pnpm exec wrangler rollback` (previous Worker version), or
- redeploy the Node build elsewhere: `pnpm build` + `pnpm start` /
  `pnpm start:mcp` — the Node paths were not changed by this setup.
- Hyperdrive/queue resources can stay; they are inert without deploys.

## Local development

- Node dev (default): `pnpm dev` — unchanged, pg driver, in-process limits.
- Worker preview of the production bundle: `pnpm dev:cf`
  (clean build + `wrangler dev --local`; uses `localConnectionString`).
- In-process smoke without a server: `pnpm cf:smoke`
  (`scripts/cf-smoke.mjs`, Miniflare + local Hyperdrive; see caveat).
- After changing `wrangler.jsonc`: `pnpm cf:types` (regenerates
  `worker-configuration.d.ts`).
- `.env` (gitignored) holds local Worker secrets; copy from `.env.example`. `dev:cf` loads it with `--env-file .env`.

## Watch items after deploy

- Workbook import CPU (hotlist up to 20 MB base64 in-request): Workers Paid
  CPU is generous but watch `wrangler tail` / dashboard for CPU-limit
  errors. Breakout path if hit: Cloud Run for that route, or a Queue + chunking.
- Bundle size: currently ~1.5 MB gzip of the 10 MB Paid limit.
- `compatibility_date` is pinned to 2026-04-01 for the locally installed
  workerd; raise it when the installed wrangler/workerd is newer.
- The stale-`.output` trap: `build:cf` / `deploy:cf` clean `.output` first
  (`scripts/clean-output.mjs`). If the default Node build ran last, the
  Cloudflare scripts still clean before building — keep using the scripts.
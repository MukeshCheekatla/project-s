# Email bridge worker — setup runbook

Cloudflare **Email Worker** (`email-bridge.ts`, same folder) that connects real
mail to the app endpoint `POST /api/email-ingest`
(`src/features/requirements/email-ingest.ts`, `handleEmailIngestRequest`).

Flow: someone emails a team's secret address `req-<token>@<EMAIL_INGEST_DOMAIN>`
-> Cloudflare Email Routing (catch-all on a dedicated domain/subdomain) delivers
to this worker -> the worker parses the MIME message and POSTs normalized JSON
`{to, from?, subject?, text, messageId?}` with `Authorization: Bearer
<EMAIL_INGEST_SECRET>` -> the app resolves the team from the token hash,
dedupes on message-id, parses the JD, and creates a **private** requirement
(the team reviews and publishes explicitly).

## Env contract (bridge worker)

| Var | Kind | Value |
| --- | --- | --- |
| `EMAIL_INGEST_ENDPOINT_URL` | plain var | Full app endpoint URL, e.g. `https://projects.mailchecker.workers.dev/api/email-ingest` (no trailing path guessing — it must include `/api/email-ingest`). |
| `EMAIL_INGEST_SECRET` | **secret** (`wrangler secret put`) | Long random value, **identical** to the app worker's `EMAIL_INGEST_SECRET`. Never put it in toml/jsonc or git. |

The app side also needs `EMAIL_INGEST_DOMAIN` (the routed domain below) and the
same `EMAIL_INGEST_SECRET` secret on the main app worker (`wrangler.jsonc`
project) — those are app config, not this worker's.

## Wrangler config (this worker only)

Save the snippet below as `workers/wrangler.toml` (it is intentionally not
committed as part of the bridge source; create it during deploy). It is a
standalone worker — separate from the app's root `wrangler.jsonc`.

```toml
name = "project-s-email-bridge"
main = "./email-bridge.ts"
compatibility_date = "2026-04-01"

[vars]
EMAIL_INGEST_ENDPOINT_URL = "https://projects.mailchecker.workers.dev/api/email-ingest"
# EMAIL_INGEST_SECRET is a secret, set out-of-band:
#   pnpm exec wrangler secret put EMAIL_INGEST_SECRET --config workers/wrangler.toml
```

No routes/bindings are needed: Email Workers are invoked by Email Routing
rules, not by URL routes.

## One-time setup / deploy (manual, Cloudflare dashboard + CLI)

1. **Pick a dedicated inbound domain/subdomain** (recommended: `jobs.` or
   `inbound.` + your domain), e.g. `jobs.example.com`. A catch-all there must
   not swallow normal mailboxes — that is why a dedicated subdomain is the
   safe choice. Set the app's `EMAIL_INGEST_DOMAIN` to this domain and
   redeploy the app worker (`pnpm deploy:cf`) so Team settings shows the
   per-team `req-<token>@jobs.example.com` addresses.
2. **Set the shared secret on both workers**: app worker
   (`pnpm exec wrangler secret put EMAIL_INGEST_SECRET`, root config) and this
   bridge (`--config workers/wrangler.toml` per the snippet). Same value.
3. **Create `workers/wrangler.toml`** from the snippet (adjust
   `EMAIL_INGEST_ENDPOINT_URL` to the deployed app origin + `/api/email-ingest`),
   then deploy: `pnpm exec wrangler deploy --config workers/wrangler.toml`.
4. **Enable Email Routing** for the domain in the Cloudflare dashboard
   (Email → Email Routing → enable; accept the suggested MX/SPF/DKIM DNS
   records). Free-plan routing works on a zone in the same account.
5. **Add the routing rule**: Routing rules → Catch-all rule →
   Action: **Send to Worker** → `project-s-email-bridge`. (A wildcard custom
   address `req-*@jobs.example.com` also works if present; catch-all is the
   documented, simplest option. The worker itself drops any recipient whose
   localpart is not `req-<16+ token chars>@…`, so stray mail is ignored.)
6. **Smoke test**: as a team admin, copy the team's auto-post address from
   Team settings, email it a plain JD (include a `Subject:` and a body with
   the role/skills), then confirm a **private** requirement appears under
   Jobs with `Auto-posted from email` in its notes. Re-send/forward the same
   mail (same `Message-ID:`) and confirm no duplicate row is created
   (endpoint answers 200 duplicate). Check the bridge worker's logs
   (Workers → `project-s-email-bridge` → Logs): they must contain only
   status lines — never the recipient, body, or secret.

## Security notes

- The per-team `req-<token>` localpart **is a capability**: anyone who knows
  it can create private requirements in that team (never public ones —
  app-side). The bridge never logs `to`, the body, or the secret; log lines
  are fixed strings plus the HTTP status.
- `EMAIL_INGEST_SECRET` authenticates the bridge to the app. Rotate it by
  setting a new value on **both** workers (app first, then bridge, or expect
  a brief 401 window). If a team's token address leaks, rotate that team's
  token via the app's admin flow; the bridge needs no change.
- The bridge does **not** verify the sender/From (Email Routing does the
  SMTP/DKIM handling upstream; From is spoofable in principle). Created
  requirements are private for team review, and the app rate-limits ingest
  per team — do not wire this to a public catch-all on a general mailbox
  domain.
- Endpoint must be HTTPS (Worker-to-Worker fetch to the deployed app URL).

## Failure behaviour & limits

- **Never throws**: non-2xx from the app, missing config, oversized mail, or
  parse/read errors are logged and the mail is dropped (Email Routing will
  not retry — deliberate, to avoid retry loops on permanent rejections).
  Redelivery is manual (resend the mail). App-side message-id dedupe makes
  a manual resend safe.
- Raw message cap **1 MiB**: the stream is cancelled and the mail dropped
  past that (log: `dropped oversized message`).
- Text cap **200,000 chars** (app schema limit): longer bodies are truncated
  before POST.
- **Attachments are ignored** (PDF/Word JDs): the JD must be in the mail
  body (text/plain preferred; HTML-only mail is stripped to text as a
  fallback).
- Parser is intentionally minimal (no `postal-mime` dependency): header
  unfolding, RFC 2047 encoded-word subjects (B/Q, utf-8 default), nested
  multipart walking, base64/quoted-printable part decoding, recursive depth
  cap 10. Exotic charsets/encodings outside TextDecoder labels, malformed
  boundaries, and header `Content-Type` oddities may lose body text — the
  mail is then dropped as "no text body" rather than posted garbled.
- Tests: `workers/email-bridge.test.ts` (pure helpers, 20 tests), included
  in the unit project in `vitest.config.ts` — run
  `pnpm vitest run workers/email-bridge.test.ts`.

## Relationship to bridge/ dir

Safeguards ported to `bridge/email-ingest/` on 2026-12-16: the `req-<token>@` recipient gate and the 1 MiB raw cap from this worker now run in `bridge/email-ingest/src/index.js` ahead of its existing throw-on-transient / `setReject`-on-permanent policy (its `APP_ORIGIN` contract, parser, `wrangler.toml`, and `node --test` suites unchanged, plus new gate/cap cases). `workers/` is retained pending the owner's deletion decision at integration — **deploy `project-s-email-ingest` only**; do not deploy this duplicate.

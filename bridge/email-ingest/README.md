# Project S email-ingest bridge

Cloudflare Email Worker that turns inbound mail into Project S requirements.

Flow: sender emails a team's secret address (`req-<token>@<EMAIL_INGEST_DOMAIN>`, shown once in Team settings) -> Email Routing delivers to this worker -> worker silently drops non-`req-<token>@` recipients and raw mail over 1 MiB -> worker parses the MIME message (src/parse.js: headers incl. folded/encoded-word, text/plain preferred, HTML stripped as fallback, base64/quoted-printable decoded; attachments ignored) -> POST `{to, from, subject, text, messageId}` to the app's `/api/email-ingest` with `Authorization: Bearer <EMAIL_INGEST_SECRET>` -> app resolves the team by token hash, dedupes redeliveries, parses the JD and creates a **private** requirement (team reviews and publishes explicitly). The payload `to` is the envelope recipient (`message.to`); the To header is only a fallback.

## Setup (one-time, per environment)

App side (existing worker, `wrangler.jsonc` project):
1. `pnpm exec wrangler secret put EMAIL_INGEST_SECRET` - long random value (>= 32 chars recommended).
2. Set var `EMAIL_INGEST_DOMAIN` (a dedicated inbound subdomain, e.g. `jobs.example.com`) in the app's wrangler config and redeploy. Team settings generates/reveals a secret address only when **both** a valid `EMAIL_INGEST_DOMAIN` and `EMAIL_INGEST_SECRET` are set on the app; if either is missing or malformed it reports "not configured" and reveals no address. The bridge secret alone does not enable it.
3. Apply migrations incl. 0033 (dedupe unique index `requirement_team_source_unique`).

Bridge side (run from this folder so this folder's `wrangler.toml` / worker name `project-s-email-ingest` is used, distinct from the app worker):
4. `pnpm exec wrangler secret put EMAIL_INGEST_SECRET` - exactly the same value as the app worker's secret.
5. `APP_ORIGIN` in wrangler.toml is already set to the live app origin (no trailing slash) - change it only if the app moves origins. Deploy with `pnpm exec wrangler deploy` from this folder (operator action).
6. Cloudflare dashboard -> Email Routing for the ingest domain: enable routing, create a rule matching recipient addresses at that domain (a dedicated subdomain such as `*@jobs.example.com` - a catch-all `*` is appropriate only on a domain dedicated to ingest, not a domain that receives other mail) -> send to Worker `project-s-email-ingest`.
7. Smoke test: as a team admin, open Team settings -> auto-post address (copy it on first generation), email a labelled JD to it (the address is `req-<token>@<EMAIL_INGEST_DOMAIN>`), confirm a private requirement appears under Jobs with `Auto-posted from email` in notes, and redelivering (forward again with same Message-ID) returns duplicate without a second row. Mail to a non-`req-` address at the same domain should produce only an ignored-recipient log line and no requirement. Also check Worker logs (Logpush/Tail): they must show only status + domain (and duplicate flag; the oversized-drop line carries a byte count only) - never the `to` localpart, body, or secret. Verify the failure-policy behavior below end-to-end before relying on it.

## Failure policy

Cloudflare Email Worker semantics (see the Email Service handler docs, "Error handling" / "Reject emails"): calling `message.setReject(reason)` returns a permanent 5xx SMTP error the sending server should not retry; letting an exception propagate returns a temporary 4xx SMTP response so the sending server can retry per its own policy.

- Intake safeguards (permanent drops, before forwarding - never thrown, no bounce): only recipients whose localpart matches `req-<token>@...` (16+ token chars; envelope recipient, or the To header when the envelope is empty) are forwarded - anything else is silently dropped with a domain-only log line, and the body is not read where the envelope recipient already decides it. Raw messages over 1 MiB are likewise dropped permanently (stream cancelled past the cap; the log line carries the byte count only).
- Transient (network error calling the app, missing bridge config, app 429/5xx, or app 401): worker logs status + domain (or error name) only and throws/rethrows. A 401 means the bridge/app secrets mismatch - that is our configuration error, not the sender's, so it is treated as transient rather than bouncing the sender. Retries are controlled by the sending mail server: Cloudflare does not redeliver on a schedule we control, and retry count/timing are not guaranteed - the operator must verify sender retry behavior at deploy time (step 7) and monitor logs. If the sender exhausts its retries the mail is lost except for its eventual bounce. App-side dedupe makes an eventual successful redelivery safe (same Message-ID or same from/subject/full-text fingerprint returns the original requirement, no second row or duplicate alert fan-out).
- Permanent (other app 4xx, e.g. 400 invalid payload / 404 unknown address): worker logs status + domain only and calls `message.setReject()` with a generic reason when the runtime provides it - a permanent 5xx bounce, no retry. If `setReject` is unavailable the mail is dropped after the log line. The reject reason never contains the address/token or body.
- The worker never calls `reply()` or `forward()` on the original mail: there is no auto-reply to the sender (avoids loops and secret leakage). The success signal is the private requirement in the app plus the accepted log line.
- Never log the `to` localpart (a secret token), the body, or the secret. Logs carry status, domain, duplicate flag, an error name, or (for oversized-mail drops) a byte count only.

## Limits

- Attachments (PDF/Word JDs) are ignored here; the JD must be in the mail body (text or HTML). Forwarded attachments need a human to paste the JD instead.
- Hard intake limits (see Failure policy): non-`req-<token>@` recipients and raw mail over 1 MiB are dropped permanently, not truncated or bounced.
- Tests: `npm test` in this folder (runs `node --test test/parse.test.js test/index.test.js`: parser fixtures + handler failure-policy/gate/cap cases with mocked fetch/message; no Cloudflare needed). Real SMTP retry/reject behavior still needs the deploy-time smoke verification in step 7.

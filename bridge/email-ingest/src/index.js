/**
 * Project S email-ingest bridge (Cloudflare Email Worker).
 *
 * Receives mail addressed to team secret addresses (req-<token>@<domain>)
 * via Email Routing, parses it, and POSTs a compact JSON payload to the
 * app's /api/email-ingest endpoint with the shared ingest secret.
 * The app resolves the tenant from the token hash, dedupes redeliveries,
 * parses the JD and creates a private requirement.
 *
 * Failure policy (Cloudflare Email Worker semantics):
 * - Transient (network fetch error, 429 or 5xx from the app, a 401 from a
 *   bridge-secret mismatch, or missing bridge config): log status/domain
 *   only and rethrow. Per Cloudflare docs, an exception propagating out of
 *   the email handler produces a temporary 4xx SMTP response to the sending
 *   server, which may retry per its own policy - retry timing/count is
 *   sender-controlled and must be verified by the operator at deploy time
 *   (see README.md), never assumed.
 * - Permanent (other 4xx from the app, e.g. 400 invalid payload / 404
 *   unknown address): message.setReject() with a generic reason when the
 *   runtime provides it, i.e. a permanent 5xx bounce the sender should not
 *   retry; otherwise the mail is logged (status + domain only) and dropped.
 * - Intake safeguards (permanent drops, never thrown): recipients that
 *   are not req-<token>@ addresses, and raw messages over 1 MiB, are
 *   dropped before forwarding. The recipient gate runs on the envelope
 *   recipient before the body is read where possible.
 * The "to" localpart is a secret token: never log it, the body, or the secret.
 */
import { parseRawEmail } from './parse.js';

const MAX_RAW_BYTES = 1_048_576;
const TOKEN_ADDRESS_PATTERN = /^req-[A-Za-z0-9_-]{16,}@/i;

/** True for team token addresses: req-<16+ token chars>@<domain> (display name allowed). */
function isTokenAddress(value) {
  const match = /<([^>]+)>/.exec(value || '');
  const address = (match?.[1] ?? value ?? '').trim();
  if (!TOKEN_ADDRESS_PATTERN.test(address)) return false;
  const domain = address.slice(address.indexOf('@') + 1);
  return domain.length > 0 && !/\s/.test(domain) && !domain.includes('@');
}

/**
 * Read a raw message to text under a byte cap. Returns { oversized: true,
 * bytes } (stream cancelled, or declared Blob size over the cap) instead
 * of the text past the cap; callers drop oversized mail permanently.
 */
async function readRawLimited(raw, maxBytes = MAX_RAW_BYTES) {
  if (typeof raw?.size === 'number' && raw.size > maxBytes) {
    return { oversized: true, bytes: raw.size };
  }
  const stream = typeof raw?.getReader === 'function'
    ? raw
    : typeof raw?.stream === 'function'
      ? raw.stream()
      : null;
  if (!stream || typeof stream.getReader !== 'function') {
    const text = await new Response(raw).text();
    const bytes = new TextEncoder().encode(text).byteLength;
    return bytes > maxBytes ? { oversized: true, bytes } : { oversized: false, text };
  }
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { oversized: true, bytes: total };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { oversized: false, text: new TextDecoder().decode(all) };
}

export default {
  async email(message, env) {
    // Intake gate (permanent drop, never thrown): when the envelope
    // recipient is present it must be a team token address. Checking here
    // avoids reading the body of catch-all misdeliveries at all. When the
    // envelope is empty, the To header is gated after parsing below.
    const envelopeTo = (message.to || '').trim();
    if (envelopeTo && !isTokenAddress(envelopeTo)) {
      console.log('email-ingest bridge ignored non-token recipient', envelopeTo.split('@')[1] ?? '(no-domain)');
      return;
    }

    const rawResult = await readRawLimited(message.raw);
    if (rawResult.oversized) {
      console.error('email-ingest bridge dropped oversized message bytes=' + rawResult.bytes);
      return;
    }
    const parsed = parseRawEmail(rawResult.text);
    // Envelope recipient is the routing identity; the To header can be
    // absent or name a different address on forwarded mail.
    const to = message.to || parsed.to || '';
    if (!isTokenAddress(to)) {
      console.log('email-ingest bridge ignored non-token recipient', to.split('@')[1] ?? '(no-domain)');
      return;
    }
    const from = parsed.from || message.from || '';
    const domain = to.split('@')[1] ?? '(no-domain)';

    const appOrigin = env?.APP_ORIGIN?.trim().replace(/\/$/, '');
    if (!appOrigin || !env?.EMAIL_INGEST_SECRET?.trim()) {
      console.error('email-ingest bridge not configured', domain);
      throw new Error('email-ingest bridge not configured');
    }

    let response;
    try {
      response = await fetch(appOrigin + '/api/email-ingest', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + env.EMAIL_INGEST_SECRET,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ ...parsed, to, from }),
      });
    } catch (error) {
      console.error('email-ingest bridge fetch failed', domain, error instanceof Error ? error.name : 'unknown');
      throw error;
    }

    if (response.ok) {
      const body = await response.json().catch(() => ({}));
      console.log('email-ingest bridge accepted', response.status, 'duplicate=' + Boolean(body.duplicate), domain);
      return;
    }
    if (response.status === 429 || response.status >= 500) {
      console.error('email-ingest bridge retryable failure', response.status, domain);
      throw new Error('email-ingest retryable status ' + response.status);
    }
    if (response.status === 401) {
      // Our credential, not the sender, is wrong: a permanent rejection
      // would bounce mail we may still deliver once the operator fixes the
      // secret inside the sender's retry window.
      console.error('email-ingest bridge secret rejected', response.status, domain);
      throw new Error('email-ingest bridge secret rejected');
    }
    console.error('email-ingest bridge rejected mail', response.status, domain);
    if (response.status >= 400 && response.status < 500 && typeof message.setReject === 'function') {
      try {
        message.setReject('The recipient address or message was not accepted.');
      } catch {
        // fall through to the logged drop above
      }
    }
  },
};

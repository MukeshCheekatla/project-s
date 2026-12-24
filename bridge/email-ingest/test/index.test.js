import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import handler from '../src/index.js';

const SECRET = 'bridge-secret-value-for-tests';
const ENVELOPE_TOKEN = 'envtoken1234567890abcdef';
const HEADER_TOKEN = 'headertoken1234567890abc';
const BODY_MARKER = 'BODY-MARKER-MUST-NOT-BE-LOGGED';

function rawEmail(overrides = {}) {
  return [
    'To: req-' + (overrides.headerToken ?? HEADER_TOKEN) + '@jobs.example.com',
    'From: Talent <talent@globex.example>',
    'Subject: Platform Engineer',
    'Message-ID: <handler-test@globex.example>',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Platform Engineer',
    'Skills: AWS, Terraform',
    BODY_MARKER,
  ].join('\r\n');
}

function makeMessage(overrides = {}) {
  const rejected = [];
  const message = {
    to: overrides.to ?? 'req-' + ENVELOPE_TOKEN + '@jobs.example.com',
    from: 'talent@globex.example',
    raw: overrides.raw ?? new Blob([rawEmail(overrides)]),
    ...(overrides.withoutSetReject ? {} : { setReject: (reason) => rejected.push(reason) }),
  };
  return { message, rejected };
}

function httpResponse(status, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

/** Invoke the handler with fetch/console stubbed; always restores globals. */
async function invoke({ message, env, fetchImpl }) {
  const logs = [];
  let payload;
  let url;
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const originalError = console.error;
  globalThis.fetch = async (calledUrl, init) => {
    url = calledUrl;
    payload = JSON.parse(init.body);
    return fetchImpl(calledUrl, init);
  };
  console.log = (...args) => logs.push(args.map(String).join(' '));
  console.error = (...args) => logs.push(args.map(String).join(' '));
  let threw = null;
  try {
    await handler.email(message, env);
  } catch (error) {
    threw = error;
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
    console.error = originalError;
  }
  return { logs: logs.join('\n'), payload, url, threw };
}

function assertNoSecretsLogged(logs) {
  assert.doesNotMatch(logs, new RegExp(ENVELOPE_TOKEN));
  assert.doesNotMatch(logs, new RegExp(HEADER_TOKEN));
  assert.doesNotMatch(logs, new RegExp(SECRET));
  assert.doesNotMatch(logs, new RegExp(BODY_MARKER));
}

const env = { APP_ORIGIN: 'https://app.example/', EMAIL_INGEST_SECRET: SECRET };

describe('email-ingest bridge handler', () => {
  it('posts the envelope recipient and accepts a created requirement', async () => {
    const { message, rejected } = makeMessage();
    const result = await invoke({ message, env, fetchImpl: async () => httpResponse(201, { duplicate: false }) });
    assert.equal(result.threw, null);
    assert.equal(result.url, 'https://app.example/api/email-ingest');
    assert.equal(result.payload.to, 'req-' + ENVELOPE_TOKEN + '@jobs.example.com');
    assert.match(result.logs, /accepted 201/);
    assert.deepEqual(rejected, []);
    assertNoSecretsLogged(result.logs);
  });

  it('rethrows on a network error and on 429/5xx so the sender can retry', async () => {
    for (const fetchImpl of [
      async () => { throw new TypeError('fetch failed'); },
      async () => httpResponse(429),
      async () => httpResponse(503),
    ]) {
      const { message, rejected } = makeMessage();
      const result = await invoke({ message, env, fetchImpl });
      assert.ok(result.threw instanceof Error);
      assert.deepEqual(rejected, []);
      assertNoSecretsLogged(result.logs);
    }
  });

  it('permanently rejects other 4xx mail via setReject with a generic reason', async () => {
    for (const status of [400, 404]) {
      const { message, rejected } = makeMessage();
      const result = await invoke({ message, env, fetchImpl: async () => httpResponse(status) });
      assert.equal(result.threw, null);
      assert.equal(rejected.length, 1);
      assert.doesNotMatch(rejected[0], new RegExp(ENVELOPE_TOKEN));
      assertNoSecretsLogged(result.logs);
    }
  });

  it('drops permanent rejections without throwing when setReject is unavailable', async () => {
    const { message } = makeMessage({ withoutSetReject: true });
    const result = await invoke({ message, env, fetchImpl: async () => httpResponse(404) });
    assert.equal(result.threw, null);
    assertNoSecretsLogged(result.logs);
  });

  it('treats a 401 secret mismatch as transient instead of bouncing the sender', async () => {
    const { message, rejected } = makeMessage();
    const result = await invoke({ message, env, fetchImpl: async () => httpResponse(401) });
    assert.ok(result.threw instanceof Error);
    assert.deepEqual(rejected, []);
    assertNoSecretsLogged(result.logs);
  });

  it('throws without calling the app when bridge config is missing', async () => {
    const { message, rejected } = makeMessage();
    let called = false;
    const result = await invoke({
      message,
      env: { APP_ORIGIN: 'https://app.example/' },
      fetchImpl: async () => { called = true; return httpResponse(201); },
    });
    assert.ok(result.threw instanceof Error);
    assert.equal(called, false);
    assert.equal(result.payload, undefined);
    assert.deepEqual(rejected, []);
    assertNoSecretsLogged(result.logs);
  });

  it('silently drops non-token envelope recipients without forwarding', async () => {
    for (const to of ['jobs@jobs.example.com', 'req-short@jobs.example.com']) {
      const { message, rejected } = makeMessage({ to });
      let called = false;
      const result = await invoke({
        message,
        env,
        fetchImpl: async () => { called = true; return httpResponse(201); },
      });
      assert.equal(result.threw, null);
      assert.equal(called, false);
      assert.equal(result.payload, undefined);
      assert.deepEqual(rejected, []);
      assert.match(result.logs, /ignored non-token recipient/);
      assertNoSecretsLogged(result.logs);
    }
  });

  it('gates the To header when the envelope recipient is empty', async () => {
    const { message, rejected } = makeMessage({ to: '', headerToken: 'x' });
    let called = false;
    const result = await invoke({
      message,
      env,
      fetchImpl: async () => { called = true; return httpResponse(201); },
    });
    assert.equal(result.threw, null);
    assert.equal(called, false);
    assert.equal(result.payload, undefined);
    assert.deepEqual(rejected, []);
    assert.match(result.logs, /ignored non-token recipient/);
    assertNoSecretsLogged(result.logs);
  });

  it('drops oversized raw messages by declared size without forwarding', async () => {
    const { message, rejected } = makeMessage({ raw: new Blob(['x'.repeat(1_048_577)]) });
    let called = false;
    const result = await invoke({
      message,
      env,
      fetchImpl: async () => { called = true; return httpResponse(201); },
    });
    assert.equal(result.threw, null);
    assert.equal(called, false);
    assert.equal(result.payload, undefined);
    assert.deepEqual(rejected, []);
    assert.match(result.logs, /dropped oversized message bytes=1048577/);
    assertNoSecretsLogged(result.logs);
  });

  it('drops raw messages that exceed the cap while streaming', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('x'.repeat(600_000)));
        controller.enqueue(encoder.encode('x'.repeat(600_000)));
        controller.close();
      },
    });
    const { message, rejected } = makeMessage({ raw: stream });
    let called = false;
    const result = await invoke({
      message,
      env,
      fetchImpl: async () => { called = true; return httpResponse(201); },
    });
    assert.equal(result.threw, null);
    assert.equal(called, false);
    assert.equal(result.payload, undefined);
    assert.deepEqual(rejected, []);
    assert.match(result.logs, /dropped oversized message bytes=1200000/);
    assertNoSecretsLogged(result.logs);
  });
});

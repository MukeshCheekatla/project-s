import { Miniflare } from 'miniflare'
import fs from 'node:fs'

const envText = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : ''
const get = (k) => envText.split(/\r?\n/).find((l) => l.startsWith(k + '='))?.slice(k.length + 1).trim()
function listModules(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = dir + '/' + e.name
    if (e.isDirectory()) out.push(...listModules(p))
    else if (e.name.endsWith('.mjs')) out.push({ type: 'ESModule', path: p })
  }
  return out
}

// Post-deploy mode: CF_SMOKE_URL=https://<worker-origin> checks the live
// Worker over HTTP and exits 1 on assertion failures. Unset = legacy
// local Miniflare mode against .output/server: assertions are logged as
// PASS/FAIL but never fail the process (existing behavior).
const targetUrl = process.env.CF_SMOKE_URL?.trim().replace(/\/+$/, '') || null

const probes = [
  ['HEALTHZ', '/healthz', {}],
  ['HOME', '/', {}],
  ['PUBLIC', '/api/public/requirements?limit=1', {}],
  ['LOGIN', '/login', {}],
  ['DOCS', '/how-to', {}],
  ['MCP_NO_AUTH', '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) }],
  ['HEALTHZ2', '/healthz', {}],
  ['READY', '/healthz?ready=1', {}],
]

const results = new Map()
async function runProbe(name, url, init, fetchFn) {
  try {
    const res = await fetchFn(url, init)
    const text = await res.text()
    console.log(name, 'STATUS=' + res.status, 'BODY=' + text.slice(0, 180).replace(/\s+/g, ' '))
    results.set(name, { status: res.status, headers: res.headers, text })
  } catch (e) {
    console.log(name, 'ERROR=' + String(e && e.message ? e.message : e).slice(0, 300))
    results.set(name, { error: String(e && e.message ? e.message : e) })
  }
}

if (targetUrl) {
  for (const [name, url, init] of probes) {
    await runProbe(name, url, init, (u, i) => fetch(targetUrl + u, i))
  }
} else {
  const mf = new Miniflare({
    modules: listModules('.output/server'),
    script: 'index.mjs',
    compatibilityDate: '2026-04-01',
    compatibilityFlags: ['nodejs_compat'],
    ...(process.env.SMOKE_NO_HYPERDRIVE ? {} : { hyperdrives: { HYPERDRIVE: get('DATABASE_URL') } }),
    bindings: {
      BETTER_AUTH_SECRET: get('BETTER_AUTH_SECRET') || 'local-dev-secret-change-me-32chars!!',
      REGISTRY_SALT: get('REGISTRY_SALT') || 'local-dev-salt',
      BETTER_AUTH_URL: 'http://localhost:8787',
      MCP_PUBLIC_BASE_URL: 'http://localhost:8787',
    },
  })
  for (const [name, url, init] of probes) {
    await runProbe(name, url, init, (u, i) => mf.dispatchFetch('http://localhost:8787' + u, i))
  }
  await mf.dispose()
}

let failures = 0
function check(name, ok, detail = '') {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' ' + detail : ''))
  if (!ok) failures++
}
function headerOf(result, name) {
  try {
    return result?.headers?.get(name) ?? null
  } catch {
    return null
  }
}
function jsonBodyOf(result) {
  try {
    return JSON.parse(result.text)
  } catch {
    return null
  }
}

const home = results.get('HOME')
const csp = headerOf(home, 'content-security-policy') || ''
check('headers.csp', csp.includes("default-src 'self'"), csp ? '' : '(missing)')
check('headers.hsts', Boolean(headerOf(home, 'strict-transport-security')))
check('headers.nosniff', headerOf(home, 'x-content-type-options') === 'nosniff')
check('headers.referrer-policy', Boolean(headerOf(home, 'referrer-policy')))
check('headers.x-frame-options', headerOf(home, 'x-frame-options') === 'DENY')

const docs = results.get('DOCS')
check(
  'docs.how-to',
  docs?.status === 200 && (headerOf(docs, 'content-security-policy') || '').includes("default-src 'self'"),
  'STATUS=' + (docs?.status ?? 'none'),
)

const healthz = results.get('HEALTHZ')
check('healthz.liveness', healthz?.status === 200 && jsonBodyOf(healthz)?.ok === true, 'STATUS=' + (healthz?.status ?? 'none'))

// Readiness tolerates DB-down by design: 503 with { ok: false, ready: false }
// is a healthy probe answer; anything else (crash, shape drift) fails.
const ready = results.get('READY')
const readyBody = jsonBodyOf(ready)
check(
  'healthz.readiness-shape',
  (ready?.status === 200 || ready?.status === 503) &&
    typeof readyBody?.ready === 'boolean' &&
    typeof readyBody?.ok === 'boolean' &&
    readyBody.ready === (ready.status === 200) &&
    readyBody.ok === readyBody.ready,
  'STATUS=' + (ready?.status ?? 'none'),
)

console.log('MF_SMOKE_DONE', 'FAILURES=' + failures)
if (targetUrl && failures > 0) process.exitCode = 1

// The audit harness server: the built site under /vigo-uy/ and a mock of the Supabase REST + Auth APIs with fictional rows.
//   node server.mjs <dist dir>     ports: AUDIT_SITE_PORT (4273), AUDIT_API_PORT (54421); AUDIT_PIDFILE: where to write the pid
// (Other tools in the same machine use 4173 / 54321 and `pkill -f "node serve.mjs"`: this one avoids both.)
// The scenario comes per request from the `x-audit-scenario` header (the capture scripts set it), so scans of different scenarios
// can share one server. For browsing by hand: POST /__scenario {"name": "in"|"out"|"new"|"mod"|"err"} sets the default.
//   GET /__seen: the tables and RPCs requested so far, and those the mock has no fixture for.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { U1, SCENARIOS } from './lib/session.mjs'
import { fixtures, rpcFixture, knownRpc, knownTables } from './lib/fixtures.mjs'

const DIST = path.resolve(process.argv[2] || 'dist')
const SITE_PORT = Number(process.env.AUDIT_SITE_PORT || 4273)
const API_PORT = Number(process.env.AUDIT_API_PORT || 54421)
let defaultScenario = 'in'
const seen = { tables: {}, rpc: {} }
const known = knownTables()

function send(req, res, code, body, headers = {}) {
  res.writeHead(code, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    // `*` does not cover Authorization, so echo what the preflight asks for.
    'access-control-allow-headers': req.headers['access-control-request-headers'] || '*',
    'access-control-allow-methods': '*',
    'access-control-expose-headers': 'content-range',
    ...headers,
  })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const scenario = SCENARIOS.includes(req.headers['x-audit-scenario']) ? req.headers['x-audit-scenario'] : defaultScenario
  const reply = (code, body, headers) => send(req, res, code, body, headers)
  if (req.method === 'OPTIONS') return reply(204)
  if (url.pathname === '/__scenario') {
    let b = ''
    req.on('data', (d) => (b += d))
    req.on('end', () => {
      const name = JSON.parse(b || '{}').name
      if (!SCENARIOS.includes(name)) return reply(400, { error: `scenario must be one of ${SCENARIOS.join(', ')}` })
      defaultScenario = name
      reply(200, { ok: true, scenario: name })
    })
    return
  }
  if (url.pathname === '/__seen') {
    return reply(200, { ...seen, unmocked: { tables: Object.keys(seen.tables).filter((t) => !known.has(t)), rpc: Object.keys(seen.rpc).filter((f) => !knownRpc(f)) } })
  }
  if (url.pathname.startsWith('/auth/v1/')) {
    if (url.pathname.endsWith('/user')) {
      return scenario === 'out'
        ? reply(401, { message: 'no session' })
        : reply(200, { id: U1, aud: 'authenticated', role: 'authenticated', email: 'ana@example.invalid', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() })
    }
    if (url.pathname.includes('passkey')) return reply(200, [])
    return reply(200, {})
  }
  if (url.pathname.startsWith('/rest/v1/')) {
    const name = url.pathname.slice('/rest/v1/'.length)
    if (scenario === 'err') return reply(500, { code: '500', message: 'Fallo simulado de la auditoría' })
    if (name.startsWith('rpc/')) {
      const fn = name.slice(4)
      seen.rpc[fn] = (seen.rpc[fn] || 0) + 1
      return reply(200, rpcFixture(fn))
    }
    seen.tables[name] = (seen.tables[name] || 0) + 1
    const rows = fixtures(scenario)[name] ?? []
    const wantsObject = /vnd\.pgrst\.object/.test(req.headers.accept || '')
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(201, wantsObject ? rows[0] ?? {} : [])
    if (wantsObject) return rows.length ? reply(200, rows[0]) : reply(406, { code: 'PGRST116', message: 'The result contains 0 rows' })
    return reply(200, rows, { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` })
  }
  reply(200, [])
}).listen(API_PORT)

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' }
http.createServer((req, res) => {
  const raw = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const rel = raw.replace(/^\/vigo-uy/, '') || '/'
  let f = path.join(DIST, rel)
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html') // single-page app fallback
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
}).listen(SITE_PORT)
if (process.env.AUDIT_PIDFILE) fs.writeFileSync(process.env.AUDIT_PIDFILE, String(process.pid))
console.log(`harness up: site http://localhost:${SITE_PORT}/vigo-uy/  mock http://localhost:${API_PORT}  (dist ${DIST})`)

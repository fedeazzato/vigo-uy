// @vitest-environment node
// specs/installer-reports.md test plan: the request parser (every refusal), the handler (what it asks the database, how it answers, that
// the secret is hashed and never stored or logged), the follow-up after the reply, and the private issue (inert text, once, nothing
// without the secrets, no log, name or id). A fake database and a fake GitHub; the key pair is generated here. Fixtures are synthetic.
import { describe, it, expect, beforeAll } from 'vitest'
import {
  MAX_BODY_BYTES,
  handleInstallerReport,
  installerIssueText,
  pairSource,
  parseInstallerRequest,
  publishInstallerIssue,
  secretHash,
  sourceAddress,
  sourceId,
  type InstallerReportDeps,
} from './installerReport'
import type { DiagIssueConfig } from './diagIssues'

const UPLOAD = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
const SECRET = 'A'.repeat(43)
const SECRET_HASH = '8b0f2b5c1d6e9a3f4c7d8e0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e' // replaced in beforeAll
const NOW = Date.UTC(2026, 11, 9, 12)
let pkcs1 = ''
let realHash = SECRET_HASH

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
const pem = (label: string, der: Uint8Array) =>
  [`-----BEGIN ${label}-----`, ...(toBase64(der).match(/.{1,64}/g) ?? []), `-----END ${label}-----`, ''].join('\n')

beforeAll(async () => {
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }
  const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])
  // the function reads the PKCS#8 form too; one PEM of each kind is exercised in diagIssues.test.ts, this file uses PKCS#8
  pkcs1 = pem('PRIVATE KEY', new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)))
  realHash = await secretHash(SECRET)
})

const config = (): DiagIssueConfig => ({ appId: '123', installationId: '456', privateKey: pkcs1, repo: 'owner/reports' })

interface Call {
  method: string
  url: string
  body: Record<string, unknown>
}

/** A database answering by function name, a GitHub answering by status, and a record of everything asked. */
function world(
  answers: Record<string, unknown> = {},
  options: { noConfig?: boolean; github?: (c: Call) => number | Error; claim?: boolean } = {}
) {
  const state = {
    rpcs: [] as { fn: string; args: Record<string, unknown> }[],
    calls: [] as Call[],
    logs: [] as string[],
    after: [] as Promise<unknown>[],
    closed: 0,
    claimed: false,
  }
  const deps: InstallerReportDeps = {
    config: options.noConfig ? null : config(),
    now: () => NOW,
    log: (m) => state.logs.push(m),
    rpc: (fn, args) => {
      state.rpcs.push({ fn, args })
      if (fn === 'installer_claim_report_issue') {
        if (state.claimed || options.claim === false) return Promise.resolve({ data: { claimed: false }, error: null })
        state.claimed = true
        return Promise.resolve({
          data: { claimed: true, bundle: '20261208-abcdef01', step: 'instalar', ok: false, windows: '10.0.26300.0', note: 'Se trabó. Llamar al 099 123 456' },
          error: null,
        })
      }
      if (fn === 'installer_release_report_issue') state.claimed = false
      const a = answers[fn]
      if (a instanceof Error) return Promise.resolve({ data: null, error: a.message })
      return Promise.resolve({ data: a === undefined ? { ok: true } : a, error: null })
    },
    fetch: (url, init) => {
      const call = { method: String(init.method), url, body: JSON.parse(init.body as string) as Record<string, unknown> }
      state.calls.push(call)
      const answer = options.github?.(call) ?? 201
      if (answer instanceof Error) return Promise.reject(answer)
      return Promise.resolve(new Response(JSON.stringify(url.endsWith('/access_tokens') ? { token: 't' } : { number: 7 }), { status: answer }))
    },
    after: (work) => state.after.push(work),
    closeRemoved: () => {
      state.closed++
      return Promise.resolve()
    },
  }
  const issues = () => state.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/repos/owner/reports/issues'))
  return { state, deps, issues }
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://x.example/functions/v1/installer-report', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const goodReport = (extra: Record<string, unknown> = {}) => ({
  v: 1,
  action: 'report',
  secret: SECRET,
  upload_id: UPLOAD,
  part: 0,
  parts: 1,
  data: 'H4sIAAAAAAAA/wMAAAAAAAAAAAA=',
  summary: { bundle: '20261208-abcdef01', step: 'instalar', ok: false, windows: '10.0.26300.0', note: 'se trabó' },
  ...extra,
})

describe('parseInstallerRequest', () => {
  it('reads the three actions', () => {
    expect(parseInstallerRequest({ v: 1, action: 'pair', secret_hash: 'a'.repeat(64) })).toEqual({ action: 'pair', secretHash: 'a'.repeat(64) })
    expect(parseInstallerRequest({ v: 1, action: 'status', code: 'K7Q2M9', secret: SECRET })).toEqual({ action: 'status', code: 'K7Q2M9', secret: SECRET })
    const r = parseInstallerRequest(goodReport({ upload_id: UPLOAD.toUpperCase() }))
    expect(r).toMatchObject({ action: 'report', uploadId: UPLOAD, part: 0, parts: 1, summary: { ok: false, step: 'instalar' } })
  })

  it('refuses anything that is not the contract', () => {
    const bad = (b: unknown) => expect(parseInstallerRequest(b)).toBeNull()
    bad(null)
    bad([])
    bad('pair')
    bad({ action: 'pair', secret_hash: 'a'.repeat(64) }) // no v
    bad({ v: 2, action: 'pair', secret_hash: 'a'.repeat(64) })
    bad({ v: 1, action: 'delete' })
    bad({ v: 1, action: 'pair', secret_hash: 'A'.repeat(64) }) // upper case
    bad({ v: 1, action: 'pair', secret_hash: 'a'.repeat(63) })
    bad({ v: 1, action: 'status', code: 'K7Q2M', secret: SECRET })
    bad({ v: 1, action: 'status', code: 'K7Q2MI', secret: SECRET }) // I is not in the alphabet
    bad({ v: 1, action: 'status', code: 'k7q2m9', secret: SECRET })
    bad({ v: 1, action: 'status', code: 'K7Q2M9', secret: 'short' })
    bad({ v: 1, action: 'status', code: 'K7Q2M9', secret: `${'A'.repeat(42)}=` })
    bad(goodReport({ secret: undefined }))
    bad(goodReport({ upload_id: 'not-a-uuid' }))
    bad(goodReport({ parts: 0 }))
    bad(goodReport({ parts: 41 }))
    bad(goodReport({ parts: 1.5 }))
    bad(goodReport({ parts: '1' }))
    bad(goodReport({ part: -1 }))
    bad(goodReport({ part: 1, parts: 1 }))
    bad(goodReport({ data: '' }))
    bad(goodReport({ data: 'abc' })) // not a multiple of 4
    bad(goodReport({ data: 'ab!d' }))
    bad(goodReport({ data: '=abc' }))
    bad(goodReport({ data: 'A'.repeat(24004) })) // over 24000
    bad(goodReport({ data: 7 }))
  })

  it('takes a part of 24000 characters and refuses 24004', () => {
    expect(parseInstallerRequest(goodReport({ data: 'A'.repeat(24000) }))).not.toBeNull()
    expect(parseInstallerRequest(goodReport({ data: 'A'.repeat(24004) }))).toBeNull()
  })

  it('needs the summary with part 0, valid, and none with a later part', () => {
    const ok = { bundle: 'b', step: 's', ok: true, windows: 'w', note: '' }
    expect(parseInstallerRequest(goodReport({ summary: ok }))).not.toBeNull()
    for (const summary of [
      undefined,
      null,
      'x',
      { ...ok, bundle: 7 },
      { ...ok, bundle: 'x'.repeat(81) },
      { ...ok, step: 'x'.repeat(41) },
      { ...ok, windows: 'x'.repeat(41) },
      { ...ok, note: 'x'.repeat(501) },
      { ...ok, ok: 'yes' },
      { bundle: 'b', step: 's', ok: true, windows: 'w' },
    ]) {
      expect(parseInstallerRequest(goodReport({ summary }))).toBeNull()
    }
    // the limits count characters, not bytes: 500 accented letters are fine
    expect(parseInstallerRequest(goodReport({ summary: { ...ok, note: 'ñ'.repeat(500) } }))).not.toBeNull()
    expect(parseInstallerRequest(goodReport({ part: 1, parts: 2, summary: undefined }))).toMatchObject({ part: 1, summary: null })
    expect(parseInstallerRequest(goodReport({ part: 1, parts: 2, summary: ok }))).toBeNull()
  })

  it('drops fields it does not know', () => {
    const r = parseInstallerRequest(goodReport({ extra: 'x', summary: { bundle: 'b', step: 's', ok: true, windows: 'w', note: '', user: 'someone' } }))
    expect(r && 'summary' in r ? Object.keys(r.summary ?? {}).sort() : []).toEqual(['bundle', 'note', 'ok', 'step', 'windows'])
  })
})

describe('secretHash', () => {
  it('is the SHA-256 of the secret text, in lower-case hex', async () => {
    expect(await secretHash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})

describe('the function: pair', () => {
  it('asks for a sign-in with the hash and answers the code', async () => {
    const { state, deps } = world({ request_installer_sign_in: { code: 'K7Q2M9', expires_in: 600 } })
    const res = await handleInstallerReport(post({ v: 1, action: 'pair', secret_hash: 'a'.repeat(64) }), deps)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ code: 'K7Q2M9', expires_in: 600 })
    expect(state.rpcs).toEqual([{ fn: 'request_installer_sign_in', args: { p_secret_hash: 'a'.repeat(64) } }])
    expect(res.headers.get('access-control-allow-origin')).toBeNull() // no CORS: not callable from a web page
  })

  it('maps the database refusals and its oddities', async () => {
    const run = async (data: unknown) => {
      const { deps } = world({ request_installer_sign_in: data })
      const res = await handleInstallerReport(post({ v: 1, action: 'pair', secret_hash: 'a'.repeat(64) }), deps)
      return [res.status, (await res.json()) as unknown]
    }
    expect(await run({ error: 'rate_limited' })).toEqual([429, { error: 'rate_limited', limit: 'hour' }])
    expect(await run({ error: 'rate_limited', limit: 'day' })).toEqual([429, { error: 'rate_limited', limit: 'day' }])
    expect(await run({ error: 'bad_request' })).toEqual([400, { error: 'bad_request' }])
    expect(await run({ error: 'weird' })).toEqual([500, { error: 'server' }])
    expect(await run({ code: 'k7q2m9', expires_in: 600 })).toEqual([500, { error: 'server' }])
    expect(await run({ code: 'K7Q2M9', expires_in: 5 })).toEqual([500, { error: 'server' }])
    expect(await run(null)).toEqual([500, { error: 'server' }])
    expect(await run(new Error('db down'))).toEqual([500, { error: 'server' }])
  })
})

describe('sourceAddress', () => {
  it('keeps an IPv4 address as it is and drops a port and leading zeros', () => {
    expect(sourceAddress('203.0.113.7')).toBe('203.0.113.7')
    expect(sourceAddress(' 203.0.113.7 ')).toBe('203.0.113.7')
    expect(sourceAddress('203.0.113.7:51234')).toBe('203.0.113.7')
    expect(sourceAddress('203.000.113.007')).toBe('203.0.113.7')
  })

  it('counts an IPv6 address per /64, however it is written', () => {
    const net = '2001:db8:1:2::/64'
    expect(sourceAddress('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(net)
    expect(sourceAddress('2001:DB8:1:2::1')).toBe(net)
    expect(sourceAddress('[2001:db8:1:2::1]')).toBe(net)
    expect(sourceAddress('2001:0db8:0001:0002:0000:0000:0000:0001')).toBe(net)
    expect(sourceAddress('2001:db8:1:2::1%eth0')).toBe(net)
    expect(sourceAddress('2001:db8:1:3::1')).toBe('2001:db8:1:3::/64') // the next network is another source
    expect(sourceAddress('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(sourceAddress('::1')).toBe('0:0:0:0::/64')
  })

  it('reads an IPv4-mapped IPv6 address as the IPv4 address', () => {
    expect(sourceAddress('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(sourceAddress('0:0:0:0:0:ffff:203.0.113.7')).toBe('203.0.113.7')
  })

  it('refuses anything that is not an address', () => {
    for (const bad of ['', ' ', 'unknown', 'abc', '256.1.1.1', '1.2.3', '1.2.3.4.5', '2001:db8::1::2', '2001:db8:1:2:3:4:5:6:7', '2001:db8:1:2:3:4:5', 'g::1', '<script>', 'a'.repeat(80)]) {
      expect(sourceAddress(bad), bad).toBeNull()
    }
  })
})

describe('pairSource', () => {
  const req = (headers: Record<string, string>) => post({ v: 1 }, headers)

  it('reads the headers in order of trust: cf-connecting-ip, x-real-ip, then the first x-forwarded-for entry', () => {
    expect(pairSource(req({ 'cf-connecting-ip': '203.0.113.7', 'x-real-ip': '198.51.100.1', 'x-forwarded-for': '192.0.2.9' }))).toEqual({ header: 'cf-connecting-ip', address: '203.0.113.7' })
    expect(pairSource(req({ 'x-real-ip': '198.51.100.1', 'x-forwarded-for': '192.0.2.9' }))).toEqual({ header: 'x-real-ip', address: '198.51.100.1' })
    expect(pairSource(req({ 'x-forwarded-for': '192.0.2.9, 10.0.0.1, 10.0.0.2' }))).toEqual({ header: 'x-forwarded-for', address: '192.0.2.9' })
  })

  it('skips a header that holds no address and goes to the next one', () => {
    expect(pairSource(req({ 'cf-connecting-ip': 'garbage', 'x-forwarded-for': '192.0.2.9' }))).toEqual({ header: 'x-forwarded-for', address: '192.0.2.9' })
  })

  it('is null when no header holds an address', () => {
    expect(pairSource(req({}))).toBeNull()
    expect(pairSource(req({ 'x-forwarded-for': 'unknown', 'x-real-ip': '' }))).toBeNull()
  })
})

describe('sourceId', () => {
  it('is 32 hex characters, stable, keyed and different per address', async () => {
    const a = await sourceId('key-one', '203.0.113.7')
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(await sourceId('key-one', '203.0.113.7')).toBe(a)
    expect(await sourceId('key-one', '203.0.113.8')).not.toBe(a)
    expect(await sourceId('key-two', '203.0.113.7')).not.toBe(a)
    expect(a).not.toContain('203')
  })

  it('works with an empty key (the hash is still 32 hex)', async () => {
    expect(await sourceId('', '203.0.113.7')).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('the function: pair, per source (R10)', () => {
  const body = { v: 1, action: 'pair', secret_hash: 'a'.repeat(64) }
  const ok = { request_installer_sign_in: { code: 'K7Q2M9', expires_in: 600 } }

  it('sends the keyed hash of the address as p_source, never the address, and logs only the header name', async () => {
    const { state, deps } = world(ok)
    deps.sourceSecret = 'service-key'
    const res = await handleInstallerReport(post(body, { 'cf-connecting-ip': '203.0.113.7' }), deps)
    expect(res.status).toBe(200)
    const expected = await sourceId('service-key', '203.0.113.7')
    expect(state.rpcs).toEqual([{ fn: 'request_installer_sign_in', args: { p_secret_hash: 'a'.repeat(64), p_source: expected } }])
    const everything = JSON.stringify(state.rpcs) + state.logs.join('\n')
    expect(everything).not.toContain('203.0.113.7')
    expect(state.logs).toEqual(['installer-report: pair source from cf-connecting-ip'])
  })

  it('counts two devices of one IPv6 network as one source and two networks as two', async () => {
    const sent = async (ip: string) => {
      const { state, deps } = world(ok)
      deps.sourceSecret = 'k'
      await handleInstallerReport(post(body, { 'cf-connecting-ip': ip }), deps)
      return state.rpcs[0].args.p_source
    }
    expect(await sent('2001:db8:1:2::10')).toBe(await sent('2001:db8:1:2:ffff::20'))
    expect(await sent('2001:db8:1:2::10')).not.toBe(await sent('2001:db8:1:3::10'))
    expect(await sent('203.0.113.7')).not.toBe(await sent('203.0.113.8'))
  })

  it('asks for no per-source limit when no header holds an address, and says so in the log', async () => {
    const { state, deps } = world(ok)
    deps.sourceSecret = 'service-key'
    const res = await handleInstallerReport(post(body), deps)
    expect(res.status).toBe(200)
    expect(state.rpcs).toEqual([{ fn: 'request_installer_sign_in', args: { p_secret_hash: 'a'.repeat(64) } }])
    expect(state.logs).toEqual(['installer-report: pair without a usable source address'])
  })

  it('asks for no per-source limit when the function has no key configured at all', async () => {
    const { state, deps } = world(ok)
    await handleInstallerReport(post(body, { 'cf-connecting-ip': '203.0.113.7' }), deps)
    expect(state.rpcs[0].args).toEqual({ p_secret_hash: 'a'.repeat(64) })
  })

  it('answers the refusal of a source as 429 rate_limited / hour with Retry-After', async () => {
    const { deps } = world({ request_installer_sign_in: { error: 'rate_limited', limit: 'hour', retry_after: 1234 } })
    deps.sourceSecret = 'service-key'
    const res = await handleInstallerReport(post(body, { 'cf-connecting-ip': '203.0.113.7' }), deps)
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'rate_limited', limit: 'hour' })
    expect(res.headers.get('retry-after')).toBe('1234')
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('sends Retry-After only for a sane number of seconds, and only on a 429', async () => {
    const retry = async (data: unknown) => {
      const { deps } = world({ request_installer_sign_in: data })
      const res = await handleInstallerReport(post(body), deps)
      return [res.status, res.headers.get('retry-after')]
    }
    expect(await retry({ error: 'rate_limited', retry_after: 1 })).toEqual([429, '1'])
    expect(await retry({ error: 'rate_limited', retry_after: 3600 })).toEqual([429, '3600'])
    expect(await retry({ error: 'rate_limited', retry_after: 0 })).toEqual([429, null])
    expect(await retry({ error: 'rate_limited', retry_after: 3601 })).toEqual([429, null])
    expect(await retry({ error: 'rate_limited', retry_after: 1.5 })).toEqual([429, null])
    expect(await retry({ error: 'rate_limited', retry_after: '60' })).toEqual([429, null])
    expect(await retry({ error: 'rate_limited' })).toEqual([429, null]) // the older database function: no number
    expect(await retry({ error: 'bad_request', retry_after: 60 })).toEqual([400, null])
  })

  it('the other actions do not ask for a source and do not read the address', async () => {
    const { state, deps } = world({ installer_sign_in_status: { status: 'pending' } })
    deps.sourceSecret = 'service-key'
    await handleInstallerReport(post({ v: 1, action: 'status', code: 'K7Q2M9', secret: SECRET }, { 'cf-connecting-ip': '203.0.113.7' }), deps)
    expect(state.rpcs).toHaveLength(1)
    expect(Object.keys(state.rpcs[0].args).sort()).toEqual(['p_code', 'p_secret_hash'])
    expect(state.logs).toEqual([])
  })

  it('a simulated flood: the 21st call of one source is refused, another source goes on (the database counts, the function maps)', async () => {
    // a fake of the database's rule (20 per source per hour), to prove the whole path from the header to the answer
    const used = new Map<string, number>()
    const { deps } = world()
    deps.sourceSecret = 'service-key'
    deps.rpc = (_fn, args) => {
      const source = String(args.p_source)
      const n = (used.get(source) ?? 0) + 1
      if (n > 20) return Promise.resolve({ data: { error: 'rate_limited', limit: 'hour', retry_after: 90 }, error: null })
      used.set(source, n)
      return Promise.resolve({ data: { code: 'K7Q2M9', expires_in: 600 }, error: null })
    }
    const call = async (ip: string) => handleInstallerReport(post(body, { 'cf-connecting-ip': ip }), deps)
    for (let i = 0; i < 20; i++) expect((await call('203.0.113.7')).status).toBe(200)
    const refused = await call('203.0.113.7')
    expect(refused.status).toBe(429)
    expect(refused.headers.get('retry-after')).toBe('90')
    expect((await call('203.0.113.8')).status).toBe(200)
  })
})

describe('the function: status', () => {
  const ask = async (data: unknown) => {
    const w = world({ installer_sign_in_status: data })
    const res = await handleInstallerReport(post({ v: 1, action: 'status', code: 'K7Q2M9', secret: SECRET }), w.deps)
    return { res, body: (await res.json()) as unknown, w }
  }

  it('sends the code and the HASH of the secret, never the secret', async () => {
    const { w } = await ask({ status: 'pending' })
    expect(w.state.rpcs).toEqual([{ fn: 'installer_sign_in_status', args: { p_code: 'K7Q2M9', p_secret_hash: realHash } }])
    expect(JSON.stringify(w.state.rpcs)).not.toContain(SECRET)
  })

  it('answers pending, expired and claimed (the date in whole seconds)', async () => {
    expect((await ask({ status: 'pending' })).body).toEqual({ status: 'pending' })
    expect((await ask({ status: 'expired' })).body).toEqual({ status: 'expired' })
    expect((await ask({ status: 'claimed', token_expires_at: '2027-01-08T12:00:00.123456+00:00' })).body).toEqual({
      status: 'claimed',
      token_expires_at: '2027-01-08T12:00:00Z',
    })
  })

  it('never answers something it did not check', async () => {
    expect((await ask({ status: 'claimed' })).res.status).toBe(500)
    expect((await ask({ status: 'claimed', token_expires_at: 'yesterday' })).res.status).toBe(500)
    expect((await ask({ status: 'maybe' })).res.status).toBe(500)
  })
})

describe('the function: report', () => {
  it('hands the part to the database with the secret hashed and only the checked fields', async () => {
    const { state, deps } = world({ installer_submit_report_part: { ok: true, received: 1, parts: 2, complete: false } })
    const res = await handleInstallerReport(post(goodReport({ parts: 2 })), deps)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, complete: false })
    expect(state.rpcs).toHaveLength(1)
    expect(state.rpcs[0].fn).toBe('installer_submit_report_part')
    expect(state.rpcs[0].args).toEqual({
      p_secret_hash: realHash,
      p_upload_id: UPLOAD,
      p_part: 0,
      p_parts: 2,
      p_summary: { bundle: '20261208-abcdef01', step: 'instalar', ok: false, windows: '10.0.26300.0', note: 'se trabó' },
      p_data: 'H4sIAAAAAAAA/wMAAAAAAAAAAAA=',
    })
    expect(JSON.stringify(state.rpcs)).not.toContain(SECRET)
    expect(state.logs.join(' ')).not.toContain(SECRET)
  })

  it('maps the refusals to the contract\'s statuses', async () => {
    const run = async (data: unknown) => {
      const { deps } = world({ installer_submit_report_part: data })
      const res = await handleInstallerReport(post(goodReport()), deps)
      return [res.status, (await res.json()) as unknown]
    }
    expect(await run({ error: 'unauthorized' })).toEqual([401, { error: 'unauthorized' }])
    expect(await run({ error: 'expired' })).toEqual([410, { error: 'expired' }])
    expect(await run({ error: 'rate_limited' })).toEqual([429, { error: 'rate_limited', limit: 'hour' }])
    expect(await run({ error: 'rate_limited', limit: 'hour' })).toEqual([429, { error: 'rate_limited', limit: 'hour' }])
    expect(await run({ error: 'rate_limited', limit: 'day' })).toEqual([429, { error: 'rate_limited', limit: 'day' }])
    expect(await run({ error: 'rate_limited', limit: '<b>' })).toEqual([429, { error: 'rate_limited', limit: 'hour' }])
    expect(await run({ error: 'bad_request' })).toEqual([400, { error: 'bad_request' }])
    expect(await run({ error: 'revoked' })).toEqual([500, { error: 'server' }])
    expect(await run({ ok: true })).toEqual([500, { error: 'server' }])
    expect(await run(new Error('db down'))).toEqual([500, { error: 'server' }])
  })

  it('refuses a bad request before the database is asked', async () => {
    const { state, deps } = world()
    for (const body of ['{', 'null', '[]', JSON.stringify(goodReport({ parts: 99 }))]) {
      const res = await handleInstallerReport(post(body), deps)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'bad_request' })
    }
    expect(state.rpcs).toEqual([])
  })

  it('refuses a body over 32 KB, by its declared size and by its real size', async () => {
    const { state, deps } = world()
    const big = JSON.stringify(goodReport({ pad: 'x'.repeat(MAX_BODY_BYTES) }))
    expect((await handleInstallerReport(post(big), deps)).status).toBe(413)
    expect((await handleInstallerReport(post('{}', { 'content-length': String(MAX_BODY_BYTES + 1) }), deps)).status).toBe(413)
    expect(state.rpcs).toEqual([])
  })

  it('takes only POST', async () => {
    const { deps } = world()
    for (const method of ['GET', 'OPTIONS', 'PUT']) {
      const res = await handleInstallerReport(new Request('https://x.example/', { method }), deps)
      expect(res.status).toBe(400)
      expect(res.headers.get('allow')).toBe('POST')
    }
  })

  it('does not put the secret, the logs or a user id in an answer', async () => {
    const { deps } = world({ installer_submit_report_part: { ok: true, complete: true, user_id: 'u1', secret: SECRET } })
    const text = await (await handleInstallerReport(post(goodReport()), deps)).text()
    expect(JSON.parse(text)).toEqual({ ok: true, complete: true })
  })
})

describe('the follow-up after the reply', () => {
  it('runs after the first part and after the completing part, not in between', async () => {
    const run = async (part: number, parts: number, complete: boolean) => {
      const w = world({ installer_submit_report_part: { ok: true, complete } })
      await handleInstallerReport(post(goodReport({ part, parts, ...(part > 0 ? { summary: undefined } : {}) })), w.deps)
      await Promise.all(w.state.after)
      return w.state
    }
    expect((await run(0, 3, false)).after).toHaveLength(1)
    expect((await run(1, 3, false)).after).toHaveLength(0)
    const last = await run(2, 3, true)
    expect(last.after).toHaveLength(1)
    expect(last.rpcs.map((r) => r.fn)).toContain('installer_claim_report_issue')
    expect(last.closed).toBe(1)
  })

  it('opens no issue before the report is complete, but closes the queue', async () => {
    const w = world({ installer_submit_report_part: { ok: true, complete: false } })
    await handleInstallerReport(post(goodReport({ parts: 3 })), w.deps)
    await Promise.all(w.state.after)
    expect(w.state.rpcs.map((r) => r.fn)).toEqual(['installer_submit_report_part'])
    expect(w.state.closed).toBe(1)
    expect(w.state.calls).toEqual([])
  })

  it('never changes the answer when the follow-up fails', async () => {
    const w = world({ installer_submit_report_part: { ok: true, complete: true } }, { github: () => new Error('timeout') })
    const res = await handleInstallerReport(post(goodReport()), w.deps)
    await Promise.all(w.state.after)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, complete: true })
  })

  it('does nothing after the reply without the runtime hook', async () => {
    const w = world({ installer_submit_report_part: { ok: true, complete: true } })
    delete w.deps.after
    const res = await handleInstallerReport(post(goodReport()), w.deps)
    expect(res.status).toBe(200)
    expect(w.state.calls).toEqual([])
  })
})

describe('the issue text', () => {
  it('holds the code, the link, package, step, result, Windows version and the masked note', () => {
    const { title, body } = installerIssueText(UPLOAD, {
      bundle: '20261208-abcdef01',
      step: 'instalar',
      ok: false,
      windows: '10.0.26300.0',
      note: 'Ver @alguien <img src=x> 099123456 ana@example.com',
      user_id: 'u-1',
      files: [{ text: 'secret log' }],
    } as never)
    expect(title).toBe('Installer report 0b9d6a7e')
    expect(body).toContain('(https://fedeazzato.github.io/vigo-uy/#/mi-vigo/instalador?codigo=0b9d6a7e)')
    expect(body).toContain('| `20261208-abcdef01` | `instalar` | with problems | `10.0.26300.0` |')
    expect(body).toContain('```text\nVer @alguien <img src=x> [número] [correo]\n```')
    expect(body).not.toContain('secret log')
    expect(body).not.toContain('u-1')
    expect(body).not.toContain(UPLOAD)
    expect(body.replace(/```text[\s\S]*```/, '')).not.toContain('@')
    expect(installerIssueText(UPLOAD, { ok: true }).body).toContain('| ok |')
    expect(installerIssueText(UPLOAD, {}).body).toContain('(no note)')
  })

  it('cannot be turned into markup or a mention by its values', () => {
    const { body } = installerIssueText(UPLOAD, { bundle: '@evil|`x`', step: '[a](http://x)', windows: '<b>', note: '``` ````` @x', ok: true })
    expect(body).toContain('| `evilx` | `a(http:x)` | ok | `b` |')
    expect(body.endsWith('\n``````')).toBe(true)
  })
})

describe('publishInstallerIssue', () => {
  it('opens one issue with a token limited to the repository, also when the last part is sent again', async () => {
    const { state, deps, issues } = world()
    await publishInstallerIssue(UPLOAD, deps)
    await publishInstallerIssue(UPLOAD, deps)
    expect(issues()).toHaveLength(1)
    expect(state.calls[0].url).toBe('https://api.github.com/app/installations/456/access_tokens')
    expect(state.calls[0].body).toEqual({ repositories: ['reports'], permissions: { issues: 'write' } })
    expect(issues()[0].body.title).toBe('Installer report 0b9d6a7e')
    expect(String(issues()[0].body.body)).toContain('[número]')
    expect(state.rpcs.find((r) => r.fn === 'installer_set_report_issue')?.args).toEqual({ p_upload_id: UPLOAD, p_issue_number: 7 })
  })

  it('does nothing without the secrets: not even a claim', async () => {
    const { state, deps } = world({}, { noConfig: true })
    await publishInstallerIssue(UPLOAD, deps)
    expect(state.rpcs).toEqual([])
    expect(state.calls).toEqual([])
  })

  it('gives the claim back when GitHub certainly created nothing, keeps it when that is unknown', async () => {
    const refused = world({}, { github: (c) => (c.url.endsWith('/issues') ? 422 : 201) })
    await publishInstallerIssue(UPLOAD, refused.deps)
    expect(refused.state.rpcs.map((r) => r.fn)).toContain('installer_release_report_issue')
    const noToken = world({}, { github: () => 401 })
    await publishInstallerIssue(UPLOAD, noToken.deps)
    expect(noToken.state.rpcs.map((r) => r.fn)).toContain('installer_release_report_issue')
    const unknown = world({}, { github: (c) => (c.url.endsWith('/issues') ? 502 : 201) })
    await publishInstallerIssue(UPLOAD, unknown.deps)
    expect(unknown.state.rpcs.map((r) => r.fn)).not.toContain('installer_release_report_issue')
    const timeout = world({}, { github: (c) => (c.url.endsWith('/issues') ? new Error('timeout') : 201) })
    await publishInstallerIssue(UPLOAD, timeout.deps)
    expect(timeout.state.rpcs.map((r) => r.fn)).not.toContain('installer_release_report_issue')
    expect(timeout.state.logs.join(' ')).toContain('unknown whether it was created')
  })

  it('opens no issue for a report that is not claimable', async () => {
    const { state, deps, issues } = world({}, { claim: false })
    await publishInstallerIssue(UPLOAD, deps)
    expect(issues()).toHaveLength(0)
    expect(state.calls).toEqual([])
  })
})

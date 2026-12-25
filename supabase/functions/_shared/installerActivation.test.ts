// @vitest-environment node
// specs/installer-activation.md test plan, the function side. The verifier below is written from the contract (section 3.6) and checked
// against the contract's own vectors first; then the function's output must pass it. Keys: the vectors' public halves for the verifier,
// and a key pair generated here for signing. No private key is in the repository. A fake database stands in for migration 0096
// (the SQL rules themselves are tested against a real Postgres, see the spec).
import { describe, it, expect, beforeAll } from 'vitest'
import vectors from './fixtures/activationVectors.json'
import {
  ALPHABET,
  CODE_BYTES,
  CODE_CHARS,
  ERROR_MESSAGE,
  ERROR_STATUS,
  activationConfig,
  base32Decode,
  base32Encode,
  codeRef,
  concat,
  dateOfDay,
  dayOfMs,
  encodePayload,
  group4,
  handleInstallerActivation,
  parseRequestCode,
  requestCodeOf,
  signInstallCode,
  signedBytes,
  squash,
  toHex,
  userIdFromAuthServer,
  type ActivationConfig,
  type ActivationDeps,
} from './installerActivation'

const unhex = (h: string): Uint8Array => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16))
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const dayOfIso = (iso: string) => dayOfMs(Date.parse(iso + 'T00:00:00Z'))

// ---- a verifier written from ACTIVATION.md 3.6 (not the function's own code) --------------------------------------------------------

interface VerifyOpts {
  keys: { id: number; spki: string }[]
  carHash: Uint8Array
  today: number
  floor?: number
  receipt?: number
}

async function verifyInstallCode(text: string, o: VerifyOpts): Promise<string> {
  const s = text.replace(/[\s-]+/g, '').toUpperCase()
  if (!s) return 'empty'
  if (s.length !== CODE_CHARS || !/^[A-Z2-7]+$/.test(s)) return 'format'
  const bytes = base32Decode(s)
  if (!bytes || bytes.length !== CODE_BYTES) return 'format'
  const payload = bytes.subarray(0, 21)
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const [version, keyId, flags] = [bytes[0], bytes[1], bytes[2]]
  const issueDay = v.getUint16(17, false)
  const expiryDay = v.getUint16(19, false)
  if (version !== 1) return version > 1 ? 'version' : 'format'
  if (flags !== 0) return 'format'
  const key = o.keys.find((k) => k.id === keyId)
  if (!key) return 'key'
  const pub = await crypto.subtle.importKey(
    'spki',
    fromBase64(key.spki) as BufferSource,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  )
  const signed = concat(new TextEncoder().encode('vigo-activation-v1/install'), new Uint8Array([0]), payload)
  const good = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    pub,
    bytes.subarray(21) as BufferSource,
    signed as BufferSource
  )
  if (!good) return 'tampered'
  if (toHex(bytes.subarray(3, 13)) !== toHex(o.carHash)) return 'other_car'
  if (expiryDay < issueDay) return 'tampered'
  const floor = o.floor ?? 0
  if (o.receipt == null && o.today < floor - 1) return 'clock'
  const at = o.receipt != null ? o.receipt : Math.max(o.today, floor)
  if (at < issueDay - 1) return 'clock'
  if (at > expiryDay) return 'expired'
  return 'ok'
}

const VECTOR_KEYS = vectors.keys as { id: number; spki: string }[]
const carHashOf = (carId: string): Uint8Array => {
  const hit = vectors.car_ids.find((c) => c.normalized === carId && c.car_hash)
  return unhex(hit?.car_hash as string)
}

// ---- the contract's vectors ----------------------------------------------------------------------------------------------------------

describe('base32 and the request code (vectors)', () => {
  it('encodes and decodes the RFC 4648 vectors', () => {
    for (const v of vectors.base32) {
      expect(base32Encode(unhex(v.hex))).toBe(v.text)
      expect(toHex(base32Decode(v.text) as Uint8Array)).toBe(v.hex)
    }
  })

  it('refuses text outside the alphabet or with leftover bits', () => {
    expect(base32Decode('MZXW6YT1')).toBeNull() // 1 is not in the alphabet
    expect(base32Decode('mzxw6ytb')).toBeNull() // lower case: callers upper-case first
    expect(base32Decode('MY')).not.toBeNull()
    expect(base32Decode('MZ')).toBeNull() // ends with non-zero leftover bits
  })

  it('the car hashes of the vectors give the vectors request codes, and back', async () => {
    for (const c of vectors.car_ids.filter((x) => x.car_hash)) {
      expect(await requestCodeOf(unhex(c.car_hash as string))).toBe(c.request_code)
      const parsed = await parseRequestCode(c.request_code)
      expect(parsed.ok && parsed.hex).toBe(c.car_hash)
    }
  })

  it('gives the verdict of each vector request code (check -> bad_check, format -> bad_request)', async () => {
    for (const r of vectors.request_codes) {
      const parsed = await parseRequestCode(r.text)
      const verdict = parsed.ok ? 'ok' : parsed.reason === 'bad_check' ? 'check' : 'format'
      expect(verdict, r.text).toBe(r.expect)
      if (parsed.ok) expect(parsed.hex).toBe(r.car_hash)
    }
  })

  it('accepts a request code in any case with spaces, hyphens or line breaks, and nothing else', async () => {
    const hex = vectors.car_ids[0].car_hash as string
    for (const t of ['byvs-trmy-cgaq-5fqr-ah6a', ' BYVS TRMY\nCGAQ 5FQR AH6A ', 'BYVSTRMYCGAQ5FQRAH6A']) {
      const parsed = await parseRequestCode(t)
      expect(parsed.ok && parsed.hex).toBe(hex)
    }
    for (const t of [undefined, null, 42, {}, [], 'x'.repeat(500), 'BYVS-TRMY-CGAQ-5FQR-AH6']) {
      expect((await parseRequestCode(t)).ok).toBe(false)
    }
  })
})

describe('the verifier written from the contract passes the contract vectors', () => {
  it('gives the expected verdict for every install code case', async () => {
    expect(vectors.install_codes.length).toBeGreaterThanOrEqual(28)
    for (const c of vectors.install_codes) {
      const verdict = await verifyInstallCode(c.code, {
        keys: VECTOR_KEYS,
        carHash: carHashOf(c.car_id),
        today: dayOfIso(c.today),
        floor: 'floor' in c && c.floor ? dayOfIso(c.floor) : undefined,
        receipt: 'receipt' in c && c.receipt ? dayOfIso(c.receipt) : undefined,
      })
      expect(verdict, c.name).toBe(c.expect)
    }
  })
})

describe('the byte layout (the anatomy vector)', () => {
  const a = vectors.anatomy
  const f = a.fields
  const payload = encodePayload({
    keyId: f.key_id,
    carHash: unhex(a.car_hash),
    accountTag: f.account_tag,
    issueDay: f.issue_day,
    expiryDay: f.expiry_day,
  })

  it('builds the 21 payload bytes and the signed bytes of the contract', () => {
    expect(payload.length).toBe(21)
    expect(toHex(payload)).toBe(a.payload_hex)
    expect(toHex(signedBytes(payload))).toBe(a.signed_bytes_hex)
    expect(signedBytes(payload).length).toBe(48)
  })

  it('writes the text form: 85 bytes, 136 characters, groups of four, and the code_ref', async () => {
    const bytes = unhex(a.code_bytes_hex)
    expect(bytes.length).toBe(85)
    expect(group4(base32Encode(bytes))).toBe(a.code)
    expect(a.code.replace(/-/g, '')).toHaveLength(136)
    expect(await codeRef(bytes)).toBe(a.code_ref)
  })

  it('has dates that are UTC days since 1970-01-01', () => {
    expect(dayOfIso(f.issue_date)).toBe(f.issue_day)
    expect(dateOfDay(f.expiry_day)).toBe(f.expiry_date)
    expect(squash('ab-cd ef\n')).toBe('ABCDEF')
    expect(ALPHABET).toHaveLength(32)
  })
})

// ---- the configuration -----------------------------------------------------------------------------------------------------------------

let pair: CryptoKeyPair
let pkcs8: Uint8Array
let publicSpki: string

beforeAll(async () => {
  pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']))
  pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  publicSpki = toBase64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)))
})

const env = (o: Record<string, string>) => (n: string) => o[n]

describe('activationConfig', () => {
  it('takes the base64 PKCS#8 key and the key id', async () => {
    const c = await activationConfig(env({ ACTIVATION_SIGNING_KEY: toBase64(pkcs8), ACTIVATION_KEY_ID: '7' }))
    expect(c?.keyId).toBe(7)
    expect(c?.privateKey.type).toBe('private')
    expect(c?.privateKey.extractable).toBe(false)
  })

  it('accepts a pasted PEM, with line breaks', async () => {
    const lines = toBase64(pkcs8).match(/.{1,64}/g) ?? []
    const pem = ['-----BEGIN PRIVATE KEY-----', ...lines, '-----END PRIVATE KEY-----', ''].join('\n')
    expect((await activationConfig(env({ ACTIVATION_SIGNING_KEY: pem, ACTIVATION_KEY_ID: ' 12 ' })))?.keyId).toBe(12)
  })

  it('refuses a missing, malformed or test key id', async () => {
    const key = toBase64(pkcs8)
    for (const id of ['', '0', '256', '-1', '1.5', 'abc', '1e1', '0x10']) {
      expect(await activationConfig(env({ ACTIVATION_SIGNING_KEY: key, ACTIVATION_KEY_ID: id })), id).toBeNull()
    }
    expect(await activationConfig(env({ ACTIVATION_SIGNING_KEY: key }))).toBeNull()
  })

  it('refuses a missing key, something that is not base64, and a key that is not a P-256 private key', async () => {
    expect(await activationConfig(env({ ACTIVATION_KEY_ID: '1' }))).toBeNull()
    expect(await activationConfig(env({ ACTIVATION_SIGNING_KEY: '!!!not base64!!!', ACTIVATION_KEY_ID: '1' }))).toBeNull()
    expect(await activationConfig(env({ ACTIVATION_SIGNING_KEY: publicSpki, ACTIVATION_KEY_ID: '1' }))).toBeNull()
    expect(await activationConfig(env({ ACTIVATION_SIGNING_KEY: toBase64(pkcs8.slice(0, 40)), ACTIVATION_KEY_ID: '1' }))).toBeNull()
  })
})

// ---- the handler -----------------------------------------------------------------------------------------------------------------------------

const NOW = Date.UTC(2026, 11, 5, 12) // 2026-12-05, UTC day 20792
const USER = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
const TAG = 2712847316
const CAR = vectors.car_ids[0] // TESTCAR0001, a made-up id
const KEY_ID = 7

interface Call {
  fn: string
  args: Record<string, unknown>
}

/** A fake database that answers like migration 0096 for the cases a test sets up. */
function fakeRpc(opts: {
  begin?: unknown
  record?: unknown
  beginError?: string
  recordError?: string
}) {
  const calls: Call[] = []
  const rpc: ActivationDeps['rpc'] = (fn, args) => {
    calls.push({ fn, args })
    if (fn === 'installer_activation_begin') {
      if (opts.beginError) return Promise.resolve({ data: null, error: opts.beginError })
      const ok = { ok: true, account_tag: TAG, validity_days: 14, max_cars: 1, cars_used: 0, known_car: false }
      return Promise.resolve({ data: 'begin' in opts ? opts.begin : ok, error: null })
    }
    if (opts.recordError) return Promise.resolve({ data: null, error: opts.recordError })
    return Promise.resolve({ data: 'record' in opts ? opts.record : { ok: true, max_cars: 1, cars_used: 1 }, error: null })
  }
  return { rpc, calls }
}

let config: ActivationConfig
beforeAll(async () => {
  const c = await activationConfig(env({ ACTIVATION_SIGNING_KEY: toBase64(pkcs8), ACTIVATION_KEY_ID: String(KEY_ID) }))
  if (!c) throw new Error('test config')
  config = c
})

function deps(over: Partial<ActivationDeps> & { logs?: string[] } = {}): ActivationDeps & { calls: Call[]; logs: string[] } {
  const logs = over.logs ?? []
  const db = fakeRpc({})
  const d: ActivationDeps = {
    rpc: db.rpc,
    userId: (jwt) => Promise.resolve(jwt === 'good-token' ? USER : null),
    now: () => NOW,
    log: (m) => logs.push(m),
    config,
    ...over,
  }
  return Object.assign(d, { calls: db.calls, logs })
}

function request(body: unknown, init: { token?: string | null; method?: string; origin?: string; raw?: string } = {}): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? 'good-token'}`
  if (init.origin) headers.Origin = init.origin
  const method = init.method ?? 'POST'
  const text = init.raw ?? (typeof body === 'string' ? body : JSON.stringify(body))
  return new Request('https://example.test/functions/v1/installer-activation', {
    method,
    headers,
    body: method === 'GET' || method === 'OPTIONS' ? undefined : text,
  })
}

const good = { v: 1, action: 'issue', request_code: CAR.request_code ?? '' }

async function asJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>
}

describe('handleInstallerActivation: the answer', () => {
  it('returns an install code that passes the contract verifier for that car and no other', async () => {
    const d = deps()
    const res = await handleInstallerActivation(request(good), d)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = await asJson(res)
    expect(body).toMatchObject({ ok: true, issued: '2026-12-05', expires: '2026-12-19', days: 14, cars_used: 1, max_cars: 1 })
    const code = body.install_code as string
    expect(code).toMatch(/^([A-Z2-7]{4}-){33}[A-Z2-7]{4}$/) // 34 groups of four
    const keys = [{ id: KEY_ID, spki: publicSpki }]
    const carHash = unhex(CAR.car_hash as string)
    const at = (iso: string) => ({ keys, carHash, today: dayOfIso(iso) })
    expect(await verifyInstallCode(code, at('2026-12-05'))).toBe('ok')
    expect(await verifyInstallCode(code, at('2026-12-19'))).toBe('ok') // the expiry day itself
    expect(await verifyInstallCode(code, at('2026-12-20'))).toBe('expired')
    expect(await verifyInstallCode(code, at('2026-12-03'))).toBe('clock')
    expect(await verifyInstallCode(code, { ...at('2026-12-05'), carHash: unhex('aaaaaaaaaaaaaaaaaaaa') })).toBe('other_car')
    expect(await verifyInstallCode(code.toLowerCase().replace(/-/g, ' '), at('2026-12-05'))).toBe('ok')
    expect(await verifyInstallCode(code, { ...at('2026-12-05'), keys: VECTOR_KEYS })).toBe('key') // key id 7 is not a vector key
  })

  it('puts the account tag, the days, the key id and the car hash in the signed payload', async () => {
    const d = deps()
    const body = await asJson(await handleInstallerActivation(request(good), d))
    const bytes = base32Decode((body.install_code as string).replace(/-/g, '')) as Uint8Array
    expect(bytes).toHaveLength(85)
    const v = new DataView(bytes.buffer, bytes.byteOffset)
    expect([bytes[0], bytes[1], bytes[2]]).toEqual([1, KEY_ID, 0])
    expect(toHex(bytes.subarray(3, 13))).toBe(CAR.car_hash)
    expect(v.getUint32(13, false)).toBe(TAG)
    expect(v.getUint16(17, false)).toBe(20792)
    expect(v.getUint16(19, false)).toBe(20806)
  })

  it('records exactly what it signed: the hash, the key id, the days and the code_ref', async () => {
    const d = deps()
    const body = await asJson(await handleInstallerActivation(request(good), d))
    const bytes = base32Decode((body.install_code as string).replace(/-/g, '')) as Uint8Array
    const record = d.calls.find((c) => c.fn === 'installer_activation_record')
    expect(record?.args).toEqual({
      p_user: USER,
      p_car_hash: CAR.car_hash,
      p_key_id: KEY_ID,
      p_issue_day: 20792,
      p_expiry_day: 20806,
      p_code_ref: await codeRef(bytes),
    })
    expect(d.calls.map((c) => c.fn)).toEqual(['installer_activation_begin', 'installer_activation_record'])
    expect(d.calls[0].args).toEqual({ p_user: USER, p_car_hash: CAR.car_hash, p_parse_error: null })
  })

  it('uses the validity of the account (up to 60 days) and a fresh signature each time', async () => {
    const db = fakeRpc({ begin: { ok: true, account_tag: 5, validity_days: 60, max_cars: 3, cars_used: 1, known_car: true }, record: { ok: true, max_cars: 3, cars_used: 1 } })
    const d = deps({ rpc: db.rpc })
    const a = await asJson(await handleInstallerActivation(request(good), d))
    const b = await asJson(await handleInstallerActivation(request(good), d))
    expect(a).toMatchObject({ days: 60, expires: '2027-02-03', max_cars: 3 })
    expect(a.install_code).not.toBe(b.install_code) // ECDSA is randomized: asking again gives a fresh code, both valid
    const keys = [{ id: KEY_ID, spki: publicSpki }]
    for (const body of [a, b]) {
      expect(await verifyInstallCode(body.install_code as string, { keys, carHash: unhex(CAR.car_hash as string), today: 20792 + 60 })).toBe('ok')
    }
  })

  it('accepts the request code with spaces, hyphens and lower case', async () => {
    const d = deps()
    const res = await handleInstallerActivation(request({ ...good, request_code: ' byvs trmy-cgaq 5fqr ah6a\n' }), d)
    expect(res.status).toBe(200)
  })
})

describe('handleInstallerActivation: every error', () => {
  const fail = async (res: Response, error: keyof typeof ERROR_STATUS, extra?: string) => {
    const body = await asJson(res)
    expect(res.status).toBe(ERROR_STATUS[error])
    expect(body).toEqual({ ok: false, error, message: extra ?? ERROR_MESSAGE[error] })
    expect(body).not.toHaveProperty('install_code')
  }

  it('401 unauthorized: no token, a token without a user (the anon key)', async () => {
    const d = deps()
    await fail(await handleInstallerActivation(request(good, { token: null }), d), 'unauthorized')
    await fail(await handleInstallerActivation(request(good, { token: 'anon-key' }), d), 'unauthorized')
    expect(d.calls).toEqual([]) // nothing reaches the database
  })

  it('400 bad_request: not JSON, wrong shape, a newer v, an unknown action, a request code that is not 20 characters', async () => {
    for (const raw of [
      'not json',
      '[]',
      'null',
      JSON.stringify({ ...good, v: 2 }),
      JSON.stringify({ ...good, action: 'revoke' }),
      JSON.stringify({ v: 1, action: 'issue' }),
      JSON.stringify({ ...good, request_code: 12 }),
      JSON.stringify({ ...good, request_code: 'ABCD-EFGH' }),
      JSON.stringify({ ...good, request_code: 'BYVS-TRMY-CGAQ-5FQR-AH6A-AAAA' }),
      JSON.stringify({ ...good, request_code: '0YVS-TRMY-CGAQ-5FQR-AH6A' }),
    ]) {
      const d = deps({ rpc: fakeRpc({ begin: { ok: false, error: 'bad_request' } }).rpc })
      await fail(await handleInstallerActivation(request(null, { raw }), d), 'bad_request')
    }
  })

  it('tells the database the verdict of the parse, so the allow list and the rate limit still come first', async () => {
    const d = deps({ rpc: fakeRpc({ begin: { ok: false, error: 'bad_check' } }).rpc })
    const calls: Call[] = []
    const spy: ActivationDeps['rpc'] = async (fn, args) => {
      calls.push({ fn, args })
      return d.rpc(fn, args)
    }
    await handleInstallerActivation(request({ ...good, request_code: 'AYVS-TRMY-CGAQ-5FQR-AH6A' }), { ...d, rpc: spy })
    await handleInstallerActivation(request({ v: 1, action: 'issue', request_code: 'xx' }), { ...d, rpc: spy })
    await handleInstallerActivation(request(null, { raw: 'garbage' }), { ...d, rpc: spy })
    expect(calls.map((c) => [c.fn, c.args.p_parse_error, c.args.p_car_hash])).toEqual([
      ['installer_activation_begin', 'bad_check', ''],
      ['installer_activation_begin', 'bad_request', ''],
      ['installer_activation_begin', 'bad_request', ''],
    ])
  })

  it('400 bad_check: a typo in the request code is refused without a car hash being sent', async () => {
    const d = deps({ rpc: fakeRpc({ begin: { ok: false, error: 'bad_check' } }).rpc })
    await fail(await handleInstallerActivation(request({ ...good, request_code: 'AYVS-TRMY-CGAQ-5FQR-AH6A' }), d), 'bad_check')
  })

  it('400 bad_request: a body over 1 KB is never read as a code', async () => {
    const d = deps({ rpc: fakeRpc({ begin: { ok: false, error: 'bad_request' } }).rpc })
    const big = JSON.stringify({ ...good, pad: 'x'.repeat(2000) })
    await fail(await handleInstallerActivation(request(null, { raw: big }), d), 'bad_request')
  })

  it('403 not_allowed and revoked: the database says so', async () => {
    for (const error of ['not_allowed', 'revoked'] as const) {
      const d = deps({ rpc: fakeRpc({ begin: { ok: false, error } }).rpc })
      await fail(await handleInstallerActivation(request(good), d), error)
    }
  })

  it('409 car_limit quotes the account maximum, from the first check and from the second', async () => {
    const msg = 'Tu cuenta ya tiene el máximo de autos habilitados (2). Si necesitás otro, escribinos.'
    const first = deps({ rpc: fakeRpc({ begin: { ok: false, error: 'car_limit', max_cars: 2 } }).rpc })
    await fail(await handleInstallerActivation(request(good), first), 'car_limit', msg)
    const second = deps({ rpc: fakeRpc({ record: { ok: false, error: 'car_limit', max_cars: 2 } }).rpc })
    const res = await handleInstallerActivation(request(good), second)
    await fail(res, 'car_limit', msg)
  })

  it('429 rate_limited', async () => {
    const d = deps({ rpc: fakeRpc({ begin: { ok: false, error: 'rate_limited' } }).rpc })
    await fail(await handleInstallerActivation(request(good), d), 'rate_limited')
  })

  it('500 server: the secrets are missing (nothing is asked of the database), the database fails, answers nonsense, or signing fails', async () => {
    const noKey = deps({ config: null })
    await fail(await handleInstallerActivation(request(good), noKey), 'server')
    expect(noKey.calls).toEqual([])
    expect(noKey.logs).toEqual(['installer-activation: the signing secrets are missing or unusable'])

    await fail(await handleInstallerActivation(request(good), deps({ rpc: fakeRpc({ beginError: '500 boom' }).rpc })), 'server')
    await fail(await handleInstallerActivation(request(good), deps({ rpc: fakeRpc({ recordError: '500 boom' }).rpc })), 'server')
    for (const begin of [
      null,
      'x',
      { ok: true },
      { ok: true, account_tag: -1, validity_days: 14, max_cars: 1 },
      { ok: true, account_tag: 2 ** 32, validity_days: 14, max_cars: 1 },
      { ok: true, account_tag: 1, validity_days: 61, max_cars: 1 },
      { ok: true, account_tag: 1, validity_days: 0, max_cars: 1 },
      { ok: false, error: 'something_new' },
    ]) {
      await fail(await handleInstallerActivation(request(good), deps({ rpc: fakeRpc({ begin }).rpc })), 'server')
    }
    for (const record of [null, { ok: true }, { ok: false, error: 'bad_request' }, { ok: false, error: 'other' }]) {
      await fail(await handleInstallerActivation(request(good), deps({ rpc: fakeRpc({ record }).rpc })), 'server')
    }
    // a key the browser cannot sign with: the signing step throws, and the second database call is never made
    const publicOnly = { keyId: 1, privateKey: pair.publicKey }
    const broken = deps({ config: publicOnly })
    await fail(await handleInstallerActivation(request(good), broken), 'server')
    expect(broken.calls.map((c) => c.fn)).toEqual(['installer_activation_begin'])
  })

  it('a code is never returned when the second database step refuses', async () => {
    for (const record of [{ ok: false, error: 'revoked' }, { ok: false, error: 'not_allowed' }, { ok: false, error: 'car_limit', max_cars: 1 }]) {
      const body = JSON.stringify(await asJson(await handleInstallerActivation(request(good), deps({ rpc: fakeRpc({ record }).rpc }))))
      expect(body).not.toContain('install_code')
    }
  })
})

// specs/licenses.md, "Installation codes" (issue #269): what the database answers once codes use a license (migration 0147).
describe('handleInstallerActivation: a code that uses a license', () => {
  const LICENSE_TAG = 99887766
  const begin = { ok: true, account_tag: LICENSE_TAG, validity_days: 30, max_cars: 2, cars_used: 1, known_car: true, car_hash: CAR.car_hash, license: true, issue_day: 20792, expiry_day: 20822 }
  const run = async (answer: unknown, over: Partial<ActivationDeps> = {}) => {
    const db = fakeRpc({ begin: answer, record: { ok: true, max_cars: 2, cars_used: 1 } })
    const d = deps({ rpc: db.rpc, ...over })
    const res = await handleInstallerActivation(request(good), d)
    return { res, body: await asJson(res), calls: db.calls, logs: d.logs }
  }

  it('signs the days and the tag of the license: 30 days, an ordinary code the contract verifier accepts', async () => {
    const { res, body, calls } = await run(begin)
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ ok: true, issued: '2026-12-05', expires: '2027-01-04', days: 30, cars_used: 1, max_cars: 2, license: true })
    const bytes = base32Decode((body.install_code as string).replace(/-/g, '')) as Uint8Array
    const v = new DataView(bytes.buffer, bytes.byteOffset)
    expect([bytes[0], bytes[1], bytes[2], v.getUint32(13, false), v.getUint16(17, false), v.getUint16(19, false)]).toEqual([1, KEY_ID, 0, LICENSE_TAG, 20792, 20822])
    const keys = [{ id: KEY_ID, spki: publicSpki }]
    const carHash = unhex(CAR.car_hash as string)
    expect(await verifyInstallCode(body.install_code as string, { keys, carHash, today: 20822 })).toBe('ok')
    expect(await verifyInstallCode(body.install_code as string, { keys, carHash, today: 20823 })).toBe('expired')
    expect(calls[1].args).toMatchObject({ p_issue_day: 20792, p_expiry_day: 20822 })
    // the call of a pasted code is still today's three arguments: a database without 0147 understands it
    expect(Object.keys(calls[0].args).sort()).toEqual(['p_car_hash', 'p_parse_error', 'p_user'])
  })

  it('uses the day of the database, not its own, when they differ', async () => {
    const { calls } = await run(begin, { now: () => NOW + 86_400_000 })
    expect(calls[1].args).toMatchObject({ p_issue_day: 20792, p_expiry_day: 20822 })
  })

  it('signs a far end day as it comes, up to the last day a code can hold', async () => {
    for (const [expiry_day, expires] of [[25932, '2040-12-31'], [65535, '2149-06-06']] as const) {
      const { res, body } = await run({ ...begin, expiry_day })
      expect(res.status).toBe(200)
      expect(body).toMatchObject({ expires, days: expiry_day - 20792 })
      const at = { keys: [{ id: KEY_ID, spki: publicSpki }], carHash: unhex(CAR.car_hash as string), today: expiry_day }
      expect(await verifyInstallCode(body.install_code as string, at)).toBe('ok')
    }
  })

  it('without a license, the end days of the answer are ignored: the 60 days still hold', async () => {
    const { body } = await run({ ...begin, license: undefined, validity_days: 14, expiry_day: 25932 })
    expect(body).toMatchObject({ days: 14, expires: '2026-12-19' })
    expect(body).not.toHaveProperty('license')
  })

  it('a license without usable days is a server error, never a code', async () => {
    for (const bad of [{ issue_day: undefined }, { expiry_day: undefined }, { expiry_day: 65536 }, { expiry_day: 20791 }, { issue_day: 1.5 }]) {
      const { res, body, calls } = await run({ ...begin, ...bad })
      expect(res.status).toBe(500)
      expect(body.error).toBe('server')
      expect(calls).toHaveLength(1)
    }
  })

  it('409 for each refusal of a license, in words, and nothing is signed', async () => {
    for (const error of ['no_license', 'waiting', 'held'] as const) {
      const { res, body, calls } = await run({ ok: false, error })
      expect(res.status).toBe(409)
      expect(body).toEqual({ ok: false, error, message: ERROR_MESSAGE[error] })
      expect(calls).toHaveLength(1)
    }
    expect(ERROR_MESSAGE.waiting).toContain('Conectá el auto a tu Vigo')
    expect(ERROR_MESSAGE.held).not.toContain('@')
  })

  it('says the day a license frees, and that it may be sooner only when the database says so', async () => {
    const leaving = { ok: false, error: 'slot_leaving', day: 20802 }
    expect((await run(leaving)).body.message).toBe('Tu cuenta no tiene una licencia libre para este auto. Se libera el 15 de diciembre.')
    expect((await run({ ...leaving, sooner: false })).body.message).toBe('Tu cuenta no tiene una licencia libre para este auto. Se libera el 15 de diciembre.')
    expect((await run({ ...leaving, sooner: true })).body.message).toBe(
      'Tu cuenta no tiene una licencia libre para este auto. Se libera el 15 de diciembre, o antes si el otro auto se conecta a internet.'
    )
    expect((await run({ ...leaving, day: 25933 })).body.message).toContain('Se libera el 1 de enero de 2041.')
    expect((await run({ ...leaving, day: undefined })).body).toEqual({ ok: false, error: 'no_license', message: ERROR_MESSAGE.no_license })
  })

  it('signing fails after the license was taken: no code, and the second step is not called', async () => {
    const { res, body, calls, logs } = await run(begin, { config: { keyId: 1, privateKey: pair.publicKey } })
    expect(res.status).toBe(500)
    expect(body).not.toHaveProperty('install_code')
    expect(calls.map((c) => c.fn)).toEqual(['installer_activation_begin'])
    expect(logs).toEqual(['installer-activation: signing failed'])
  })
})

describe('handleInstallerActivation: transport', () => {
  it('only POST and OPTIONS exist; a GET is refused before anything is read', async () => {
    const d = deps()
    const res = await handleInstallerActivation(request(null, { method: 'GET' }), d)
    expect(res.status).toBe(400)
    expect(d.calls).toEqual([])
  })

  it('answers the browser preflight for the site only', async () => {
    const site = await handleInstallerActivation(request(null, { method: 'OPTIONS', origin: 'https://fedeazzato.github.io' }), deps())
    expect(site.status).toBe(204)
    expect(site.headers.get('access-control-allow-origin')).toBe('https://fedeazzato.github.io')
    expect(site.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')
    expect(site.headers.get('access-control-allow-headers')).toContain('authorization')
    const other = await handleInstallerActivation(request(null, { method: 'OPTIONS', origin: 'https://evil.example' }), deps())
    expect(other.headers.get('access-control-allow-origin')).toBeNull()
    const post = await handleInstallerActivation(request(good, { origin: 'https://evil.example' }), deps())
    expect(post.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('what is never logged or leaked', () => {
  it('logs no request code, car hash, install code, key or token in any outcome', async () => {
    const logs: string[] = []
    const secrets = [
      CAR.request_code as string,
      (CAR.request_code as string).replace(/-/g, ''),
      CAR.car_hash as string,
      toBase64(pkcs8),
      publicSpki,
      'good-token',
    ]
    const runs: ActivationDeps[] = [
      deps({ logs }),
      deps({ logs, config: null }),
      deps({ logs, rpc: fakeRpc({ beginError: `500 invalid input ${CAR.car_hash} ${CAR.request_code}` }).rpc }),
      deps({ logs, rpc: fakeRpc({ recordError: `500 ${CAR.car_hash}` }).rpc }),
      deps({ logs, rpc: fakeRpc({ begin: { ok: false, error: 'weird' } }).rpc }),
      deps({ logs, config: { keyId: 1, privateKey: pair.publicKey } }),
    ]
    const bodies: string[] = []
    for (const d of runs) {
      const res = await handleInstallerActivation(request(good), d)
      bodies.push(await res.text())
    }
    expect(logs.length).toBeGreaterThan(3) // failures are logged, as stages only
    for (const line of logs) for (const s of secrets) expect(line).not.toContain(s)
    // the database's error text (which can echo the arguments) never reaches the person either
    for (const b of bodies.slice(2, 5)) for (const s of secrets) expect(b).not.toContain(s)
    expect(logs.every((l) => l.startsWith('installer-activation: '))).toBe(true)
  })

  it('the code of the vectors anatomy is not special-cased: the handler never signs for key id 0', async () => {
    expect(await activationConfig(env({ ACTIVATION_SIGNING_KEY: toBase64(pkcs8), ACTIVATION_KEY_ID: '0' }))).toBeNull()
  })
})

describe('signInstallCode', () => {
  it('signs 48 bytes and the signature is the raw r||s of 64 bytes', async () => {
    const hash = unhex(CAR.car_hash as string)
    const signed = await signInstallCode({ keyId: 3, carHash: hash, accountTag: 1, issueDay: 100, expiryDay: 114 }, pair.privateKey)
    expect(signed.bytes).toHaveLength(85)
    expect(signed.code.replace(/-/g, '')).toHaveLength(136)
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.publicKey,
      signed.bytes.subarray(21) as BufferSource,
      signedBytes(signed.bytes.subarray(0, 21)) as BufferSource
    )
    expect(ok).toBe(true)
    expect(signed.ref).toBe(await codeRef(signed.bytes))
  })

  it('writes an account tag above 2^31 as an unsigned number', () => {
    const p = encodePayload({ keyId: 1, carHash: new Uint8Array(10), accountTag: 4294967295, issueDay: 65535, expiryDay: 65535 })
    expect(toHex(p.subarray(13))).toBe('ffffffffffffffff') // tag, issue day, expiry day
  })
})

describe('userIdFromAuthServer', () => {
  const reply = (status: number, body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status }))
  it('returns the id the Auth server gives for the token', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const id = await userIdFromAuthServer('https://x.test', 'anon', 'jwt-1', (url, init) => {
      seen = { url, init }
      return Promise.resolve(new Response(JSON.stringify({ id: USER, email: 'a@example.com' })))
    })
    expect(id).toBe(USER)
    expect(seen).toMatchObject({ url: 'https://x.test/auth/v1/user', init: { headers: { apikey: 'anon', Authorization: 'Bearer jwt-1' } } })
  })
  it('returns null for no user, a bad answer, an error or a network failure', async () => {
    expect(await userIdFromAuthServer('https://x.test', 'anon', 'jwt', reply(401, { msg: 'no' }))).toBeNull()
    expect(await userIdFromAuthServer('https://x.test', 'anon', 'jwt', reply(200, { id: 'not-a-uuid' }))).toBeNull()
    expect(await userIdFromAuthServer('https://x.test', 'anon', 'jwt', reply(200, null))).toBeNull()
    expect(await userIdFromAuthServer('https://x.test', 'anon', 'jwt', async () => Promise.reject(new Error('down')))).toBeNull()
    expect(await userIdFromAuthServer('', 'anon', 'jwt', reply(200, { id: USER }))).toBeNull()
    expect(await userIdFromAuthServer('https://x.test', 'anon', '', reply(200, { id: USER }))).toBeNull()
  })
})

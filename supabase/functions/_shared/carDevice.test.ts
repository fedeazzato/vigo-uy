// @vitest-environment node
// Real WebCrypto (Node), no network: the database is a fake `rpc`.
import { describe, it, expect, beforeAll } from 'vitest'
import {
  decodeBase64,
  DIAG_MAX_PARTS,
  DIAG_PART_CHARS,
  handleCarDevice,
  parseDiagApps,
  isP256Spki,
  MAX_BODY_BYTES,
  MAX_ROUTE_POINTS,
  ORDER_RESULT_CODES,
  ORDER_TEXT_MAX,
  parseTripDraft,
  parseCarRequest,
  SIGNATURE_HEADER,
  SIGNING_PREFIX,
  verifyCarSignature,
  type Rpc,
  type RpcResult,
} from './carDevice'

// Cross-language vector from the spec: made with the JDK's SHA256withECDSA
// (what the Android Keystore produces) and converted DER -> P1363.
const SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEgGSLj9m2SBQna08UIFyIJavl7cVrlJ6CkwBHxi/GFf+lzWZHJNvJge17xBBGCbxpSENqS1/AD1ICMgk7TdnVZQ=='
const BODY =
  '{"v":1,"action":"heartbeat","device_id":"6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f","ts":1763640000000,"app_version":"2.0"}'
const SIG = 'dIFlvU00qEIqt7o8x0Uj2+gq7MkfG5d2a6pBv2ScX3mp1BrqPMhXQC5yuOKPM7UQAYHfEBcSkibS67Q/ik6msA=='
const SIG_DER =
  'MEUCIHSBZb1NNKhCKre6PMdFI9voKuzJHxuXdmuqQb9knF95AiEAqdQa6jzIV0AucrjijzO1EAGB3xAXEpIm0uu0P4pOprA='
const BODY2 = '{"v":1,"action":"poll","code":"K7Q2M9","ts":1763640000000}'
const SIG2 = 'sJWREXr0kOv6DUoUaM8AfQXPwKsy8iqrpoP37wSnmGUbuv8bzSwISgIRwhBtoaT2JPRMqML7bP+WImX+KBgv/A=='
const VECTOR_NOW = 1763640000000
const DEVICE = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'

const enc = (s: string) => new TextEncoder().encode(s)

function b64(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (const b of u) s += String.fromCharCode(b)
  return btoa(s)
}

let fresh: { spki: string; sign: (body: string) => Promise<string> }

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
    'verify',
  ])
  fresh = {
    spki: b64(await crypto.subtle.exportKey('spki', pair.publicKey)),
    sign: async (body: string) =>
      b64(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          pair.privateKey,
          enc(SIGNING_PREFIX + body)
        )
      ),
  }
})

describe('verifyCarSignature', () => {
  it('verifies the Java-made vectors', async () => {
    expect(await verifyCarSignature(SPKI, SIG, enc(BODY))).toBe(true)
    expect(await verifyCarSignature(SPKI, SIG2, enc(BODY2))).toBe(true)
  })

  it('rejects a one-character change of the body', async () => {
    expect(await verifyCarSignature(SPKI, SIG, enc(BODY.replace('"2.0"', '"2.1"')))).toBe(false)
  })

  it('rejects the signature of another body (no cross-message reuse)', async () => {
    expect(await verifyCarSignature(SPKI, SIG2, enc(BODY))).toBe(false)
  })

  it('rejects a body signed without the domain prefix', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
    const spki = b64(await crypto.subtle.exportKey('spki', pair.publicKey))
    const noPrefix = b64(
      await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, enc(BODY))
    )
    expect(await verifyCarSignature(spki, noPrefix, enc(BODY))).toBe(false)
  })

  it('rejects the wrong key', async () => {
    expect(await verifyCarSignature(fresh.spki, SIG, enc(BODY))).toBe(false)
  })

  it('rejects DER signatures, wrong lengths and garbage without throwing', async () => {
    expect(await verifyCarSignature(SPKI, SIG_DER, enc(BODY))).toBe(false)
    expect(await verifyCarSignature(SPKI, b64(decodeBase64(SIG)!.slice(0, 63)), enc(BODY))).toBe(false)
    expect(await verifyCarSignature(SPKI, '!!!not base64!!!', enc(BODY))).toBe(false)
    expect(await verifyCarSignature(SPKI, '', enc(BODY))).toBe(false)
    expect(await verifyCarSignature('MFkw', SIG, enc(BODY))).toBe(false)
  })

  it('rejects a well-formed key whose point is not on the curve', async () => {
    const offCurve = SPKI.slice(0, 36) + 'A'.repeat(85) + 'Q=='
    expect(isP256Spki(offCurve)).toBe(true)
    expect(await verifyCarSignature(offCurve, SIG, enc(BODY))).toBe(false)
  })

  it('verifies a fresh WebCrypto key end to end', async () => {
    expect(await verifyCarSignature(fresh.spki, await fresh.sign(BODY), enc(BODY))).toBe(true)
  })
})

describe('isP256Spki / decodeBase64', () => {
  it('accepts the canonical P-256 SPKI only', () => {
    expect(isP256Spki(SPKI)).toBe(true)
    expect(isP256Spki(SPKI.slice(0, -4))).toBe(false)
    expect(isP256Spki(SPKI.slice(0, -3) + 'R==')).toBe(false) // non-canonical padding bits
    expect(isP256Spki('MHYwEAYHKoZIzj0CAQYFK4EEACIDYgAE' + 'A'.repeat(128))).toBe(false) // P-384
    expect(isP256Spki(null)).toBe(false)
  })

  it('decodes strict base64 only', () => {
    expect(decodeBase64('AAEC')).toEqual(new Uint8Array([0, 1, 2]))
    expect(decodeBase64('AAE')).toBeNull()
    expect(decodeBase64('AA E=')).toBeNull()
    expect(decodeBase64(SIG)!.length).toBe(64)
  })
})

describe('parseCarRequest', () => {
  it('parses the three actions', () => {
    expect(parseCarRequest(BODY2)).toEqual({ action: 'poll', ts: VECTOR_NOW, code: 'K7Q2M9' })
    expect(parseCarRequest(BODY)).toEqual({
      action: 'heartbeat',
      ts: VECTOR_NOW,
      deviceId: DEVICE,
      appVersion: '2.0',
    })
    expect(parseCarRequest(`{"v":1,"action":"unpair","device_id":"${DEVICE.toUpperCase()}","ts":5}`)).toEqual(
      {
        action: 'unpair',
        ts: 5,
        deviceId: DEVICE,
      }
    )
  })

  it('reads the optional car profile of a heartbeat, leniently: a wrong type or range is dropped, never a 400', () => {
    const hb = (extra: string) => `{"v":1,"action":"heartbeat","device_id":"${DEVICE}","ts":5${extra}}`
    // The pinned body above has no profile: the parsed request has no `profile` key at all.
    expect(Object.keys(parseCarRequest(BODY)!)).not.toContain('profile')
    expect(parseCarRequest(hb(',"model":"E2","trim":2,"color":"Verde","color_index":8'))).toMatchObject({
      action: 'heartbeat',
      profile: { model: 'E2', trim: 2, color: 'Verde', color_index: 8 },
    })
    // Only the trim and the index (a trim the site does not know, a color it has no name for).
    expect(parseCarRequest(hb(',"trim":4,"color_index":4'))).toMatchObject({ profile: { trim: 4, color_index: 4 } })
    // Each bad value is dropped on its own; the good ones stay.
    expect(parseCarRequest(hb(',"model":"E3","trim":"3","color":"Blanco","color_index":100'))).toMatchObject({
      profile: { color: 'Blanco' },
    })
    for (const bad of [',"model":null', ',"trim":16', ',"trim":-1', ',"trim":2.5', ',"color":"verde"', ',"color_index":1.5', ',"model":["E2"]']) {
      const r = parseCarRequest(hb(bad))
      expect(r).not.toBeNull()
      expect(Object.keys(r!)).not.toContain('profile')
    }
  })

  it('rejects malformed requests', () => {
    for (const bad of [
      'not json',
      '[]',
      'null',
      '{"v":2,"action":"poll","code":"K7Q2M9","ts":1}',
      '{"v":1,"action":"delete","ts":1}',
      '{"v":1,"action":"poll","code":"K7Q2M0","ts":1}', // 0 is not in the alphabet
      '{"v":1,"action":"poll","code":"k7q2m9","ts":1}',
      '{"v":1,"action":"poll","code":"K7Q2M9","ts":"1"}',
      '{"v":1,"action":"poll","code":"K7Q2M9","ts":1.5}',
      '{"v":1,"action":"poll","code":"K7Q2M9"}',
      '{"v":1,"action":"heartbeat","device_id":"nope","ts":1}',
      `{"v":1,"action":"heartbeat","device_id":"${DEVICE}","ts":1,"app_version":"<script>"}`,
      `{"v":1,"action":"heartbeat","device_id":"${DEVICE}","ts":1,"app_version":7}`,
    ]) {
      expect(parseCarRequest(bad), bad).toBeNull()
    }
  })
})

// ---------------------------------------------------------------- handler

interface Call {
  fn: string
  args: Record<string, unknown>
}

function fakeRpc(answers: Record<string, RpcResult | (() => RpcResult)>): { rpc: Rpc; calls: Call[] } {
  const calls: Call[] = []
  const rpc: Rpc = (fn, args) => {
    calls.push({ fn, args })
    const a = answers[fn]
    if (!a) return Promise.resolve({ data: null, error: `unexpected rpc ${fn}` })
    return Promise.resolve(typeof a === 'function' ? a() : a)
  }
  return { rpc, calls }
}

function post(body: string, signature: string | null, extraHeaders: Record<string, string> = {}): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extraHeaders }
  if (signature !== null) headers[SIGNATURE_HEADER] = signature
  return new Request('https://example.test/functions/v1/car-device', { method: 'POST', headers, body })
}

async function call(req: Request, rpc: Rpc, now = VECTOR_NOW) {
  const logs: string[] = []
  const res = await handleCarDevice(req, { rpc, now: () => now, log: (m) => logs.push(m) })
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, logs, res }
}

const ok = (data: unknown): RpcResult => ({ data, error: null })

describe('handleCarDevice: transport checks', () => {
  it('405 for anything but POST', async () => {
    const { rpc } = fakeRpc({})
    const r = await call(new Request('https://example.test/x', { method: 'GET' }), rpc)
    expect(r.status).toBe(405)
    expect(r.body).toEqual({ ok: false, error: 'method', server_time: VECTOR_NOW })
  })

  it('413 over the body limit (32 KB since trip_draft)', async () => {
    const { rpc, calls } = fakeRpc({})
    const r = await call(post('x'.repeat(MAX_BODY_BYTES + 1), SIG), rpc)
    expect(r.status).toBe(413)
    expect(calls).toHaveLength(0)
  })

  it('400 for bad bodies, before any database work', async () => {
    const { rpc, calls } = fakeRpc({})
    for (const body of ['nope', '{"v":9}', '{"v":1,"action":"poll","ts":1}']) {
      expect((await call(post(body, SIG2), rpc)).status).toBe(400)
    }
    expect(calls).toHaveLength(0)
  })

  it('401 bad_signature when the header is missing', async () => {
    const { rpc, calls } = fakeRpc({})
    const r = await call(post(BODY2, null), rpc)
    expect(r.status).toBe(401)
    expect(r.body.error).toBe('bad_signature')
    expect(calls).toHaveLength(0)
  })

  it('401 clock with server_time when ts is off by more than 5 minutes', async () => {
    const { rpc, calls } = fakeRpc({})
    const later = VECTOR_NOW + 5 * 60 * 1000 + 1
    const r = await call(post(BODY2, SIG2), rpc, later)
    expect(r.status).toBe(401)
    expect(r.body).toEqual({ ok: false, error: 'clock', server_time: later })
    expect(calls).toHaveLength(0)
  })

  it('responses are JSON and never cached', async () => {
    const { rpc } = fakeRpc({ poll_car_pairing: ok(null) })
    const r = await call(post(BODY2, SIG2), rpc)
    expect(r.res.headers.get('content-type')).toContain('application/json')
    expect(r.res.headers.get('cache-control')).toBe('no-store')
  })
})

describe('handleCarDevice: poll', () => {
  it('unknown code looks exactly like a bad signature', async () => {
    const unknown = await call(post(BODY2, SIG2), fakeRpc({ poll_car_pairing: ok(null) }).rpc)
    const badSig = await call(
      post(BODY2, SIG),
      fakeRpc({ poll_car_pairing: ok({ public_key: SPKI, status: 'pending', expires_in: 300 }) }).rpc
    )
    expect(unknown.status).toBe(401)
    expect(badSig.status).toBe(401)
    expect(unknown.body).toEqual(badSig.body)
  })

  it('pending', async () => {
    const { rpc, calls } = fakeRpc({
      poll_car_pairing: ok({ public_key: SPKI, status: 'pending', expires_in: 412 }),
    })
    const r = await call(post(BODY2, SIG2), rpc)
    expect(calls).toEqual([{ fn: 'poll_car_pairing', args: { p_code: 'K7Q2M9' } }])
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, status: 'pending', expires_in: 412, server_time: VECTOR_NOW })
  })

  it('claimed returns the device id and member names only after the signature verified', async () => {
    const row = {
      public_key: SPKI,
      status: 'claimed',
      device_id: DEVICE,
      device_name: 'Vigo',
      members: ['Ana', 'Juan', 42],
    }
    const r = await call(post(BODY2, SIG2), fakeRpc({ poll_car_pairing: ok(row) }).rpc)
    expect(r.body).toEqual({
      ok: true,
      status: 'claimed',
      device_id: DEVICE,
      device_name: 'Vigo',
      members: ['Ana', 'Juan'],
      server_time: VECTOR_NOW,
    })
    const forged = await call(post(BODY2, SIG), fakeRpc({ poll_car_pairing: ok(row) }).rpc)
    expect(forged.status).toBe(401)
    expect(JSON.stringify(forged.body)).not.toContain(DEVICE)
  })

  it('expired', async () => {
    const r = await call(
      post(BODY2, SIG2),
      fakeRpc({ poll_car_pairing: ok({ public_key: SPKI, status: 'expired' }) }).rpc
    )
    expect(r.body).toEqual({ ok: true, status: 'expired', server_time: VECTOR_NOW })
  })

  it('a malformed stored key is a bad signature, not a crash', async () => {
    const r = await call(
      post(BODY2, SIG2),
      fakeRpc({ poll_car_pairing: ok({ public_key: 'x', status: 'pending' }) }).rpc
    )
    expect(r.status).toBe(401)
  })

  it('database failure is a 500 without details', async () => {
    const r = await call(
      post(BODY2, SIG2),
      fakeRpc({ poll_car_pairing: { data: null, error: '500 secret detail' } }).rpc
    )
    expect(r.status).toBe(500)
    expect(r.body).toEqual({ ok: false, error: 'server', server_time: VECTOR_NOW })
    expect(r.logs.join()).toContain('secret detail')
  })
})

describe('handleCarDevice: heartbeat and unpair', () => {
  const hbOk = ok({ device_id: DEVICE, device_name: 'Vigo', members: ['Ana'] })

  it('verifies with the stored key, then runs the SQL guard with the signed ts', async () => {
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(SPKI), car_heartbeat: hbOk })
    const r = await call(post(BODY, SIG), rpc)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({
      ok: true,
      device_id: DEVICE,
      device_name: 'Vigo',
      members: ['Ana'],
      server_time: VECTOR_NOW,
    })
    expect(calls).toEqual([
      { fn: 'car_device_public_key', args: { p_device_id: DEVICE } },
      { fn: 'car_heartbeat', args: { p_device_id: DEVICE, p_ts: VECTOR_NOW, p_app_version: '2.0' } },
    ])
  })

  it('unknown device = bad signature, and the guard is never reached', async () => {
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(null) })
    const r = await call(post(BODY, SIG), rpc)
    expect(r.status).toBe(401)
    expect(r.body.error).toBe('bad_signature')
    expect(calls.map((c) => c.fn)).toEqual(['car_device_public_key'])
  })

  it('a revoked device with a BAD signature gets 401, not 410 (revocation is told only to the key holder)', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(SPKI),
      car_heartbeat: ok({ error: 'revoked' }),
    })
    const r = await call(post(BODY, SIG2), rpc)
    expect(r.status).toBe(401)
    expect(calls.map((c) => c.fn)).toEqual(['car_device_public_key'])
  })

  it.each([
    ['revoked', 410],
    ['replay', 409],
    ['rate_limited', 429],
    ['clock', 401],
    ['unknown', 401],
    ['something_new', 500],
  ])('guard answer %s -> HTTP %i', async (guard, status) => {
    const { rpc } = fakeRpc({ car_device_public_key: ok(SPKI), car_heartbeat: ok({ error: guard }) })
    const r = await call(post(BODY, SIG), rpc)
    expect(r.status).toBe(status)
    expect(r.body.ok).toBe(false)
  })

  it('unpair with a fresh key', async () => {
    const body = `{"v":1,"action":"unpair","device_id":"${DEVICE}","ts":${VECTOR_NOW + 1}}`
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_unpair: ok({ ok: true }) })
    const r = await call(post(body, await fresh.sign(body)), rpc)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, server_time: VECTOR_NOW })
    expect(calls[1]).toEqual({ fn: 'car_unpair', args: { p_device_id: DEVICE, p_ts: VECTOR_NOW + 1 } })
  })

  it('a heartbeat without app_version sends null', async () => {
    const body = `{"v":1,"action":"heartbeat","device_id":"${DEVICE}","ts":${VECTOR_NOW}}`
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_heartbeat: hbOk })
    expect((await call(post(body, await fresh.sign(body)), rpc)).status).toBe(200)
    expect(calls[1].args.p_app_version).toBeNull()
  })

  it('a heartbeat that carries the car profile passes it on as p_profile, and an old body sends none', async () => {
    const body = `{"v":1,"action":"heartbeat","device_id":"${DEVICE}","ts":${VECTOR_NOW},"app_version":"2.0","model":"E2+","trim":3,"color":"Beige","color_index":3}`
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_heartbeat: hbOk })
    expect((await call(post(body, await fresh.sign(body)), rpc)).status).toBe(200)
    expect(calls[1]).toEqual({
      fn: 'car_heartbeat',
      args: {
        p_device_id: DEVICE,
        p_ts: VECTOR_NOW,
        p_app_version: '2.0',
        p_profile: { model: 'E2+', trim: 3, color: 'Beige', color_index: 3 },
      },
    })
    const old = fakeRpc({ car_device_public_key: ok(SPKI), car_heartbeat: hbOk })
    expect((await call(post(BODY, SIG), old.rpc)).status).toBe(200)
    expect(Object.keys(old.calls[1].args)).toEqual(['p_device_id', 'p_ts', 'p_app_version'])
  })

  it('a bad profile value never refuses the heartbeat: it is dropped, and a profile with nothing left sends none', async () => {
    const body = `{"v":1,"action":"heartbeat","device_id":"${DEVICE}","ts":${VECTOR_NOW},"model":7,"trim":99,"color":"Azul","color_index":"3"}`
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_heartbeat: hbOk })
    expect((await call(post(body, await fresh.sign(body)), rpc)).status).toBe(200)
    expect(Object.keys(calls[1].args)).toEqual(['p_device_id', 'p_ts', 'p_app_version'])
  })

  it('an unknown extra key of a heartbeat is ignored', async () => {
    const body = `{"v":1,"action":"heartbeat","device_id":"${DEVICE}","ts":${VECTOR_NOW},"something_new":{"a":1}}`
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_heartbeat: hbOk })
    expect((await call(post(body, await fresh.sign(body)), rpc)).status).toBe(200)
    expect(Object.keys(calls[1].args)).toEqual(['p_device_id', 'p_ts', 'p_app_version'])
  })

  it('an empty guard result or a thrown rpc is a 500', async () => {
    expect(
      (await call(post(BODY, SIG), fakeRpc({ car_device_public_key: ok(SPKI), car_heartbeat: ok(null) }).rpc))
        .status
    ).toBe(500)
    const throwing: Rpc = () => Promise.reject(new Error('network down'))
    const r = await call(post(BODY, SIG), throwing)
    expect(r.status).toBe(500)
    expect(r.logs.join()).toContain('network down')
  })

  it('the signature covers the exact bytes: re-serialized JSON fails', async () => {
    const reformatted = JSON.stringify(JSON.parse(BODY), null, 1)
    const { rpc } = fakeRpc({ car_device_public_key: ok(SPKI), car_heartbeat: hbOk })
    expect((await call(post(reformatted, SIG), rpc)).status).toBe(401)
  })
})

// ---------------------------------------------------------------- status (specs/car-status-e1.md)

// The exact body the car builds (vigo-hack accounts_proxy core Wire.statusBody pins the same string).
const STATUS_BODY =
  '{"v":1,"action":"status","device_id":"6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f","ts":1763640000000,' +
  '"status":{"event":"charge_end","observed_at":1763639990000,"soc":80,"range_km":266,"charging":false,' +
  '"plugged":true,"charge_end_reason":"limite"}}'

describe('parseCarRequest: status', () => {
  const base = (status: unknown) =>
    JSON.stringify({ v: 1, action: 'status', device_id: DEVICE, ts: VECTOR_NOW, status })
  const good = {
    event: 'trip_end',
    observed_at: VECTOR_NOW - 1000,
    soc: 64,
    range_km: 266,
    charging: false,
    plugged: false,
  }

  it('parses the car-built body exactly', () => {
    expect(parseCarRequest(STATUS_BODY)).toEqual({
      action: 'status',
      ts: VECTOR_NOW,
      deviceId: DEVICE,
      status: {
        event: 'charge_end',
        observed_at: 1763639990000,
        soc: 80,
        range_km: 266,
        charging: false,
        plugged: true,
        charge_end_reason: 'limite',
      },
    })
  })

  it('nulls and missing optional fields are allowed', () => {
    const r = parseCarRequest(base({ event: 'trip_end', observed_at: VECTOR_NOW }))
    expect(r && r.action === 'status' && r.status).toEqual({
      event: 'trip_end',
      observed_at: VECTOR_NOW,
      soc: null,
      range_km: null,
      charging: null,
      plugged: null,
      charge_end_reason: null,
    })
  })

  it.each([
    ['unknown event', { ...good, event: 'parked' }],
    ['soc over 100', { ...good, soc: 101 }],
    ['fractional soc', { ...good, soc: 50.5 }],
    ['negative range', { ...good, range_km: -1 }],
    ['range as text', { ...good, range_km: '266' }],
    ['charging as number', { ...good, charging: 1 }],
    ['missing observed_at', { ...good, observed_at: undefined }],
    ['reason on a trip', { ...good, charge_end_reason: 'completa' }],
    ['unknown reason', { ...good, event: 'charge_end', charge_end_reason: 'boom' }],
    ['an extra key (no location may slip in)', { ...good, lat: -34.9 }],
    ['not an object', 'trip_end'],
  ])('refuses %s', (_name, status) => {
    expect(parseCarRequest(base(status))).toBeNull()
  })
})

describe('handleCarDevice: status', () => {
  it('verifies, then stores through car_submit_status and returns stored', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_status: ok({ ok: true, stored: true }),
    })
    const r = await call(post(STATUS_BODY, await fresh.sign(STATUS_BODY)), rpc)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, stored: true, server_time: VECTOR_NOW })
    expect(calls[1].fn).toBe('car_submit_status')
    expect(calls[1].args.p_device_id).toBe(DEVICE)
    expect(calls[1].args.p_ts).toBe(VECTOR_NOW)
    expect((calls[1].args.p_status as Record<string, unknown>).soc).toBe(80)
  })

  it('an older snapshot is accepted but not stored', async () => {
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_status: ok({ ok: true, stored: false }),
    })
    const r = await call(post(STATUS_BODY, await fresh.sign(STATUS_BODY)), rpc)
    expect(r.body).toEqual({ ok: true, stored: false, server_time: VECTOR_NOW })
  })

  it('a value the database refuses is a 400, a guard refusal maps as for heartbeat', async () => {
    for (const [answer, status] of [
      ['bad_request', 400],
      ['revoked', 410],
      ['replay', 409],
    ] as const) {
      const { rpc } = fakeRpc({
        car_device_public_key: ok(fresh.spki),
        car_submit_status: ok({ error: answer }),
      })
      expect((await call(post(STATUS_BODY, await fresh.sign(STATUS_BODY)), rpc)).status).toBe(status)
    }
  })

  it('a bad signature never reaches the database write', async () => {
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki) })
    expect((await call(post(STATUS_BODY, SIG), rpc)).status).toBe(401)
    expect(calls.map((c) => c.fn)).toEqual(['car_device_public_key'])
  })
})

// Bóveda inbox (specs/vault-onboarding.md Phase C).
describe('handleCarDevice: inbox', () => {
  const KEY_ID = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
  const USER = '11111111-2222-4333-8444-555555555555'
  const IV = 'AQIDBAUGBwgJCgsM'
  const CT = 'A'.repeat(96)
  const putBody = (o: Record<string, unknown> = {}) =>
    JSON.stringify({
      v: 1,
      action: 'inbox_put',
      device_id: DEVICE,
      ts: VECTOR_NOW,
      kind: 'dashcam_recovery',
      key_id: KEY_ID,
      epk: SPKI,
      iv: IV,
      ciphertext: CT,
      ...o,
    })

  it('parses inbox_key and inbox_put and rejects bad fields', () => {
    expect(parseCarRequest(`{"v":1,"action":"inbox_key","device_id":"${DEVICE}","ts":1}`)).toEqual({
      action: 'inbox_key',
      ts: 1,
      deviceId: DEVICE,
    })
    expect(parseCarRequest(putBody())).toMatchObject({ action: 'inbox_put', keyId: KEY_ID, epk: SPKI })
    for (const bad of [
      { kind: 'settings_backup_passphrase' },
      { key_id: 'x' },
      { epk: 'MFkw' },
      { iv: 'short' },
      { ciphertext: 'A'.repeat(1404) },
      { ciphertext: 'A'.repeat(10) },
      { ciphertext: 'A!'.repeat(20) },
    ]) {
      expect(parseCarRequest(putBody(bad))).toBeNull()
    }
  })

  it('inbox_key returns the owner key only after the device signature verified', async () => {
    const body = `{"v":1,"action":"inbox_key","device_id":"${DEVICE}","ts":${VECTOR_NOW}}`
    const answer = ok({ user_id: USER, key_id: KEY_ID, public_key: SPKI })
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_vault_inbox_key: answer })
    const r = await call(post(body, await fresh.sign(body)), rpc)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({
      ok: true,
      user_id: USER,
      key_id: KEY_ID,
      public_key: SPKI,
      server_time: VECTOR_NOW,
    })
    expect(calls[1]).toEqual({ fn: 'car_vault_inbox_key', args: { p_device_id: DEVICE, p_ts: VECTOR_NOW } })

    const forged = fakeRpc({ car_device_public_key: ok(fresh.spki), car_vault_inbox_key: answer })
    expect((await call(post(body, SIG), forged.rpc)).status).toBe(401)
    expect(forged.calls).toHaveLength(1) // never reached the inbox function
  })

  it('inbox_put forwards the ciphertext fields and maps no_inbox / stale_key / inbox_full', async () => {
    const body = putBody()
    const sig = await fresh.sign(body)
    const okRun = fakeRpc({ car_device_public_key: ok(fresh.spki), car_vault_inbox_put: ok({ ok: true }) })
    const r = await call(post(body, sig), okRun.rpc)
    expect(r.status).toBe(200)
    expect(okRun.calls[1]).toEqual({
      fn: 'car_vault_inbox_put',
      args: {
        p_device_id: DEVICE,
        p_ts: VECTOR_NOW,
        p_kind: 'dashcam_recovery',
        p_key_id: KEY_ID,
        p_epk: SPKI,
        p_iv: IV,
        p_ciphertext: CT,
      },
    })
    for (const [guard, status] of [
      ['no_inbox', 404],
      ['stale_key', 409],
      ['inbox_full', 429], // 0092: too many sendings wait; installed cars read the 429
      ['replay', 409],
    ] as const) {
      const run = fakeRpc({
        car_device_public_key: ok(fresh.spki),
        car_vault_inbox_put: ok({ error: guard }),
      })
      const res = await call(post(body, sig), run.rpc)
      expect(res.status).toBe(status)
      expect(res.body.error).toBe(guard)
    }
  })

  it('a malformed inbox_key row is a 500, not a leaked partial answer', async () => {
    const body = `{"v":1,"action":"inbox_key","device_id":"${DEVICE}","ts":${VECTOR_NOW}}`
    const run = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_vault_inbox_key: ok({ user_id: USER, key_id: KEY_ID, public_key: 'x' }),
    })
    expect((await call(post(body, await fresh.sign(body)), run.rpc)).status).toBe(500)
  })
})

// Car trip drafts (specs/car-trip-drafts.md)
const DRAFT = {
  client_id: '3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9',
  started_at: VECTOR_NOW - 3 * 3600_000,
  ended_at: VECTOR_NOW - 600_000,
  trip_count: 2,
  distance_km: 182.4,
  energy_kwh: 27.5,
  start_soc: 90,
  end_soc: 31,
  avg_speed_kmh: 78.2,
  route: [
    [-34.9011, -56.1645],
    [-34.85, -55.95],
    [-34.7, -55.0],
  ],
  charges: [
    {
      started_at: VECTOR_NOW - 7000_000,
      ended_at: VECTOR_NOW - 5200_000,
      start_soc: 35,
      end_soc: 80,
      energy_kwh: 23.1,
      end_reason: 'limite',
      lat: -34.85,
      lon: -55.95,
    },
  ],
}
const draftBody = (draft: unknown) =>
  JSON.stringify({ v: 1, action: 'trip_draft', device_id: DEVICE, ts: VECTOR_NOW, draft })
const TRIP_BODY = draftBody(DRAFT)

describe('parseTripDraft', () => {
  it('accepts a full draft and lower-cases the client id', () => {
    const d = parseTripDraft({ ...DRAFT, client_id: DRAFT.client_id.toUpperCase() })
    expect(d?.client_id).toBe(DRAFT.client_id)
    expect(d?.route).toHaveLength(3)
    expect(d?.charges[0].end_reason).toBe('limite')
  })

  it('accepts a minimal draft (no route, no charges, unknown numbers)', () => {
    const rest: Record<string, unknown> = { ...DRAFT }
    for (const k of ['route', 'charges', 'energy_kwh', 'start_soc', 'end_soc', 'avg_speed_kmh'])
      delete rest[k]
    const d = parseTripDraft(rest)
    expect(d).not.toBeNull()
    expect(d?.route).toEqual([])
    expect(d?.energy_kwh).toBeNull()
  })

  it.each([
    ['an extra key', { ...DRAFT, vin: 'X' }],
    ['a bad client id', { ...DRAFT, client_id: 'abc' }],
    ['end before start', { ...DRAFT, ended_at: DRAFT.started_at - 1 }],
    ['zero trips', { ...DRAFT, trip_count: 0 }],
    ['21 trips', { ...DRAFT, trip_count: 21 }],
    ['negative distance', { ...DRAFT, distance_km: -1 }],
    ['soc 101', { ...DRAFT, end_soc: 101 }],
    ['a route point out of range', { ...DRAFT, route: [[-91, 0]] }],
    ['a route point with three numbers', { ...DRAFT, route: [[1, 2, 3]] }],
    [
      'too many route points',
      { ...DRAFT, route: Array.from({ length: MAX_ROUTE_POINTS + 1 }, () => [0, 0]) },
    ],
    ['a charge with an extra key', { ...DRAFT, charges: [{ ...DRAFT.charges[0], station: 'x' }] }],
    ['a charge with lat but no lon', { ...DRAFT, charges: [{ started_at: 1, ended_at: 2, lat: 1 }] }],
    ['an unknown end reason', { ...DRAFT, charges: [{ ...DRAFT.charges[0], end_reason: 'boom' }] }],
    ['not an object', [1, 2]],
  ])('refuses %s', (_name, draft) => {
    expect(parseTripDraft(draft)).toBeNull()
    expect(parseCarRequest(draftBody(draft))).toBeNull()
  })

  // «Contract of drives» (specs/trip-publish.md); the database repeats these rules (scripts/db-checks/trip_publish.mjs).
  const MID = DRAFT.started_at + 3600_000
  const FIRST = { started_at: DRAFT.started_at, ended_at: MID, driving_s: 3500, distance_km: 100.2, points: 2, energy_kwh: 15.1, start_soc: 90, end_soc: 35, climate_pct: 82, temp_c: 27 }
  const SECOND = { started_at: MID + 1800_000, ended_at: DRAFT.ended_at, driving_s: 4000, distance_km: 82.2, points: 1, temp_c: -2, temp_approx: true }
  const without = (o: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key))

  it('accepts the drives of the journey and passes them on as they came', () => {
    expect(parseTripDraft({ ...DRAFT, drives: [FIRST, SECOND] })?.drives).toEqual([FIRST, SECOND])
    expect(parseTripDraft({ ...DRAFT, distance_km: 182.6, drives: [FIRST, SECOND] })).not.toBeNull()
  })

  it('a draft without drives has no such key (older cars)', () => {
    expect('drives' in (parseTripDraft(DRAFT) ?? {})).toBe(false)
  })

  it.each([
    ['not a list', {}],
    ['null', null],
    ['fewer drives than trips', [{ ...FIRST, points: 3, distance_km: 182.4 }]],
    ['an unknown key', [{ ...FIRST, speed: 90 }, SECOND]],
    ['an inherited name as a key', [{ ...FIRST, toString: 1 }, SECOND]],
    ['null for unknown', [{ ...FIRST, climate_pct: null }, SECOND]],
    ['a share over 100', [{ ...FIRST, climate_pct: 101 }, SECOND]],
    ['a share with decimals', [{ ...FIRST, climate_pct: 82.5 }, SECOND]],
    ['a temperature out of range', [{ ...FIRST, temp_c: 71 }, SECOND]],
    ['temp_approx: false', [{ ...FIRST, temp_approx: false }, SECOND]],
    ['temp_approx without a temperature', [FIRST, without(SECOND, 'temp_c')]],
    ['no driving time', [{ ...FIRST, driving_s: 0 }, SECOND]],
    ['a missing key', [without(FIRST, 'driving_s'), SECOND]],
    ['points that do not add up to the route', [{ ...FIRST, points: 1 }, SECOND]],
    ['distances that do not add up', [{ ...FIRST, distance_km: 99 }, SECOND]],
    ['overlapping drives', [FIRST, { ...SECOND, started_at: MID - 1 }]],
    ['the wrong order', [SECOND, FIRST]],
    ['a drive after the end of the draft', [FIRST, { ...SECOND, ended_at: DRAFT.ended_at + 1 }]],
  ])('refuses drives: %s', (_name, drives) => {
    expect(parseTripDraft({ ...DRAFT, drives })).toBeNull()
  })

  it('parseCarRequest routes the trip_draft action', () => {
    const r = parseCarRequest(TRIP_BODY)
    expect(r?.action).toBe('trip_draft')
  })
})

describe('handleCarDevice: trip_draft', () => {
  it('verifies, then stores through car_submit_trip_draft and returns stored', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_trip_draft: ok({ ok: true, stored: true }),
    })
    const r = await call(post(TRIP_BODY, await fresh.sign(TRIP_BODY)), rpc)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, stored: true, server_time: VECTOR_NOW })
    expect(calls[1].fn).toBe('car_submit_trip_draft')
    expect(calls[1].args.p_device_id).toBe(DEVICE)
    expect((calls[1].args.p_draft as Record<string, unknown>).distance_km).toBe(182.4)
  })

  it('a retry of the same client id is accepted but not stored again', async () => {
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_trip_draft: ok({ ok: true, stored: false }),
    })
    const r = await call(post(TRIP_BODY, await fresh.sign(TRIP_BODY)), rpc)
    expect(r.body).toEqual({ ok: true, stored: false, server_time: VECTOR_NOW })
  })

  it('a large route still fits under the limit and goes through', async () => {
    // the car rounds to 5 decimals and caps the route at 1200 points (specs/car-trip-drafts.md D3)
    const route = Array.from({ length: 1200 }, (_, i) => [
      +(-34.12345 - i / 100000).toFixed(5),
      +(-55.54321 - i / 100000).toFixed(5),
    ])
    const body = draftBody({ ...DRAFT, route })
    expect(new TextEncoder().encode(body).length).toBeLessThan(MAX_BODY_BYTES)
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_trip_draft: ok({ ok: true, stored: true }),
    })
    expect((await call(post(body, await fresh.sign(body)), rpc)).status).toBe(200)
  })

  it('a database refusal maps like the other actions', async () => {
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_trip_draft: ok({ error: 'bad_request' }),
    })
    expect((await call(post(TRIP_BODY, await fresh.sign(TRIP_BODY)), rpc)).status).toBe(400)
  })
})

// ---- diagnostics (specs/car-diagnostics.md)
const UPLOAD = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
const APPS = [
  { app: 'com.vigo.accountslauncher', version: '2.4 (7)', state: 'ok', crashes: 0, chars: 1200 },
  { app: 'com.vigo.carga', version: '0.3', state: 'no_answer', crashes: 0, chars: 0 },
]
const diagBody = (extra: Record<string, unknown>) =>
  JSON.stringify({ v: 1, action: 'diag_put', device_id: DEVICE, ts: VECTOR_NOW, upload_id: UPLOAD, ...extra })
const PART0 = diagBody({ part: 0, parts: 2, note: 'Se cerró Carga', apps: APPS, data: 'QUJDRA==' })
const PART1 = diagBody({ part: 1, parts: 2, data: 'QUJD' })

describe('parseCarRequest: diag_put', () => {
  it('accepts part 0 with note and apps, and later parts with data only', () => {
    const p0 = parseCarRequest(PART0)
    expect(p0).toMatchObject({
      action: 'diag_put',
      uploadId: UPLOAD,
      part: 0,
      parts: 2,
      note: 'Se cerró Carga',
    })
    expect(p0 && p0.action === 'diag_put' ? p0.apps : null).toHaveLength(2)
    expect(parseCarRequest(PART1)).toMatchObject({ action: 'diag_put', part: 1, note: null, apps: null })
  })

  it('lower-cases the ids', () => {
    const r = parseCarRequest(diagBody({ upload_id: UPLOAD.toUpperCase(), part: 1, parts: 2, data: 'QUJD' }))
    expect(r && r.action === 'diag_put' ? r.uploadId : null).toBe(UPLOAD)
  })

  it('refuses bad parts, data, notes and app summaries', () => {
    const bad: Record<string, unknown>[] = [
      { part: 2, parts: 2, data: 'QUJD' },
      { part: -1, parts: 2, data: 'QUJD' },
      { part: 0, parts: DIAG_MAX_PARTS + 1, note: '', apps: [], data: 'QUJD' },
      { part: 0.5, parts: 2, data: 'QUJD' },
      { part: 1, parts: 2, data: 'QUJ' },
      { part: 1, parts: 2, data: 'QU!D' },
      { part: 1, parts: 2, data: '' },
      { part: 1, parts: 2, data: 'A'.repeat(DIAG_PART_CHARS + 4) },
      { part: 1, parts: 2, data: 'QUJD', note: 'x' },
      { part: 1, parts: 2, data: 'QUJD', apps: [] },
      { part: 0, parts: 2, data: 'QUJD', apps: [] },
      { part: 0, parts: 2, data: 'QUJD', note: 'n' },
      { part: 0, parts: 2, data: 'QUJD', note: 'ñ'.repeat(501), apps: [] },
      { upload_id: 'nope', part: 1, parts: 2, data: 'QUJD' },
    ]
    for (const b of bad) expect(parseCarRequest(diagBody(b))).toBeNull()
    expect(
      parseCarRequest(diagBody({ part: 0, parts: 2, data: 'QUJD', note: 'ñ'.repeat(500), apps: [] }))
    ).not.toBeNull()
  })

  it('parseDiagApps refuses unknown keys, states and out-of-range numbers', () => {
    expect(parseDiagApps(APPS)).toHaveLength(2)
    expect(parseDiagApps([{ ...APPS[0], x: 1 }])).toBeNull()
    expect(parseDiagApps([{ ...APPS[0], state: 'boom' }])).toBeNull()
    expect(parseDiagApps([{ ...APPS[0], crashes: -1 }])).toBeNull()
    expect(parseDiagApps([{ ...APPS[0], chars: 1.5 }])).toBeNull()
    expect(parseDiagApps([{ ...APPS[0], app: '' }])).toBeNull()
    expect(parseDiagApps(Array.from({ length: 17 }, () => APPS[0]))).toBeNull()
    expect(parseDiagApps('x')).toBeNull()
  })

  it('a full part with a 500-character note and 16 apps fits the body limit', () => {
    const apps = Array.from({ length: 16 }, (_, i) => ({
      ...APPS[0],
      app: `com.vigo.app${i}`.padEnd(80, 'x'),
    }))
    const body = diagBody({
      part: 0,
      parts: 40,
      note: 'ñ'.repeat(500),
      apps,
      data: 'A'.repeat(DIAG_PART_CHARS),
    })
    expect(new TextEncoder().encode(body).length).toBeLessThan(MAX_BODY_BYTES)
    expect(parseCarRequest(body)).not.toBeNull()
  })
})

describe('handleCarDevice: diag_put', () => {
  it('verifies, then stores the part through car_submit_diag_part', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_diag_part: ok({ ok: true, received: 1, parts: 2, complete: false }),
    })
    const r = await call(post(PART0, await fresh.sign(PART0)), rpc)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, received: 1, complete: false, server_time: VECTOR_NOW })
    expect(calls[1].fn).toBe('car_submit_diag_part')
    expect(calls[1].args).toMatchObject({
      p_device_id: DEVICE,
      p_upload_id: UPLOAD,
      p_part: 0,
      p_parts: 2,
      p_note: 'Se cerró Carga',
      p_data: 'QUJDRA==',
    })
    expect(calls[1].args.p_apps).toHaveLength(2)
  })

  it('the last part reports complete; later parts send null note and apps', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_diag_part: ok({ ok: true, received: 2, parts: 2, complete: true }),
    })
    const r = await call(post(PART1, await fresh.sign(PART1)), rpc)
    expect(r.body).toEqual({ ok: true, received: 2, complete: true, server_time: VECTOR_NOW })
    expect(calls[1].args.p_note).toBeNull()
    expect(calls[1].args.p_apps).toBeNull()
  })

  it('maps the database refusals (rate limit per vehicle, unknown upload)', async () => {
    for (const [error, status] of [
      ['rate_limited', 429],
      ['bad_request', 400],
      ['revoked', 410],
    ] as const) {
      const { rpc } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_submit_diag_part: ok({ error }) })
      expect((await call(post(PART1, await fresh.sign(PART1)), rpc)).status).toBe(status)
    }
  })

  it('a bad signature never reaches the database function', async () => {
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki) })
    expect((await call(post(PART1, SIG), rpc)).status).toBe(401)
    expect(calls.map((c) => c.fn)).not.toContain('car_submit_diag_part')
  })

  // specs/car-diagnostics.md D8, D11
  it('asks for the follow-up after the first and the completing part only', async () => {
    const seen: [string, boolean][] = []
    const send = async (body: string, answer: unknown) => {
      const { rpc } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_submit_diag_part: ok(answer) })
      return handleCarDevice(post(body, await fresh.sign(body)), {
        rpc,
        now: () => VECTOR_NOW,
        diagReceived: (id, complete) => seen.push([id, complete]),
      })
    }
    await send(PART0, { ok: true, received: 1, parts: 2, complete: false })
    await send(PART1, { ok: true, received: 1, parts: 3, complete: false }) // a middle part
    await send(PART1, { error: 'rate_limited' })
    await send(PART1, { ok: true, received: 2, parts: 2, complete: true })
    expect(seen).toEqual([
      [UPLOAD, false],
      [UPLOAD, true],
    ])
  })

  it('a failing follow-up changes nothing for the car', async () => {
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_diag_part: ok({ ok: true, received: 2, parts: 2, complete: true }),
    })
    const logs: string[] = []
    const res = await handleCarDevice(post(PART1, await fresh.sign(PART1)), {
      rpc,
      now: () => VECTOR_NOW,
      log: (m) => logs.push(m),
      diagReceived: () => {
        throw new Error('boom')
      },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, complete: true })
    expect(logs.join()).toContain('boom')
  })
})

// ---- remote orders (specs/car-remote-e3.md R4)
// The exact bodies the car builds (vigo-hack accounts_proxy core Wire pins the same strings).
const ORDERS_BODY =
  '{"v":1,"action":"orders","device_id":"6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f","ts":1763640000000,' +
  '"live":{"event":"live","observed_at":1763639995000,"soc":64,"range_km":212,"charging":true,"plugged":true,' +
  '"charge_end_reason":null,"remain_charge_min":95,"limit_pct":90}}'
const ORDER_RESULT_BODY =
  '{"v":1,"action":"order_result","device_id":"6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f","ts":1763640001000,' +
  '"id":"0b6c7e2a-1f3d-4a5b-8c9d-e0f1a2b3c4d5","state":"done","code":"ok","text":"Ventanas cerradas (4 de 4)."}'
const ORDER_ID = '0b6c7e2a-1f3d-4a5b-8c9d-e0f1a2b3c4d5'
const ordersBody = (live: unknown) =>
  JSON.stringify({ v: 1, action: 'orders', device_id: DEVICE, ts: VECTOR_NOW, live })
const resultBody = (o: Record<string, unknown> = {}) =>
  JSON.stringify({
    v: 1,
    action: 'order_result',
    device_id: DEVICE,
    ts: VECTOR_NOW,
    id: ORDER_ID,
    state: 'failed',
    code: 'not_parked',
    text: 'El auto no está en P.',
    ...o,
  })

describe('parseCarRequest: orders', () => {
  it('parses the car-built body exactly', () => {
    expect(parseCarRequest(ORDERS_BODY)).toEqual({
      action: 'orders',
      ts: VECTOR_NOW,
      deviceId: DEVICE,
      live: {
        event: 'live',
        observed_at: 1763639995000,
        soc: 64,
        range_km: 212,
        charging: true,
        plugged: true,
        charge_end_reason: null,
        remain_charge_min: 95,
        limit_pct: 90,
      },
    })
  })

  it('live may be null or missing (share_status off); upper-case ids are lower-cased', () => {
    expect(parseCarRequest(ordersBody(null))).toEqual({
      action: 'orders',
      ts: VECTOR_NOW,
      deviceId: DEVICE,
      live: null,
    })
    expect(
      parseCarRequest(`{"v":1,"action":"orders","device_id":"${DEVICE.toUpperCase()}","ts":${VECTOR_NOW}}`)
    ).toEqual({ action: 'orders', ts: VECTOR_NOW, deviceId: DEVICE, live: null })
  })

  it('a live snapshot without the optional numbers has no such keys', () => {
    const r = parseCarRequest(ordersBody({ event: 'live', observed_at: VECTOR_NOW, remain_charge_min: null }))
    expect(r && r.action === 'orders' && r.live).toEqual({
      event: 'live',
      observed_at: VECTOR_NOW,
      soc: null,
      range_km: null,
      charging: null,
      plugged: null,
      charge_end_reason: null,
    })
  })

  const live = { event: 'live', observed_at: VECTOR_NOW - 5000, soc: 64, charging: true }
  it.each([
    ['a trip_end event in live', { ...live, event: 'trip_end' }],
    ['a charge_end event in live', { ...live, event: 'charge_end' }],
    ['remain_charge_min over 1440', { ...live, remain_charge_min: 1441 }],
    ['negative remain_charge_min', { ...live, remain_charge_min: -1 }],
    ['fractional remain_charge_min', { ...live, remain_charge_min: 9.5 }],
    ['limit_pct under 60', { ...live, limit_pct: 59 }],
    ['limit_pct over 100', { ...live, limit_pct: 101 }],
    ['limit_pct as text', { ...live, limit_pct: '90' }],
    ['a charge end reason in live', { ...live, charge_end_reason: 'completa' }],
    ['an extra key (no location may slip in)', { ...live, lat: -34.9 }],
    ['live not an object', 'live'],
  ])('refuses %s', (_name, l) => {
    expect(parseCarRequest(ordersBody(l))).toBeNull()
  })

  it('refuses a bad device id', () => {
    expect(parseCarRequest('{"v":1,"action":"orders","device_id":"x","ts":1,"live":null}')).toBeNull()
  })
})

describe('parseCarRequest: status keeps accepting old bodies and takes the new optional keys', () => {
  it('status with remain_charge_min and limit_pct', () => {
    const body = JSON.stringify({
      v: 1,
      action: 'status',
      device_id: DEVICE,
      ts: VECTOR_NOW,
      status: { event: 'trip_end', observed_at: VECTOR_NOW, soc: 70, remain_charge_min: 0, limit_pct: 100 },
    })
    const r = parseCarRequest(body)
    expect(r && r.action === 'status' && r.status).toMatchObject({ remain_charge_min: 0, limit_pct: 100 })
  })

  it('a status call may not carry the live event', () => {
    const body = JSON.stringify({
      v: 1,
      action: 'status',
      device_id: DEVICE,
      ts: VECTOR_NOW,
      status: { event: 'live', observed_at: VECTOR_NOW },
    })
    expect(parseCarRequest(body)).toBeNull()
  })

  it('the E1 body still parses to exactly the same object (no new keys appear)', () => {
    const r = parseCarRequest(STATUS_BODY)
    expect(r && r.action === 'status' && Object.keys(r.status)).toEqual([
      'event',
      'observed_at',
      'soc',
      'range_km',
      'charging',
      'plugged',
      'charge_end_reason',
    ])
  })
})

// ---- wave 2 (specs/car-navigate-b2.md R2, car-firmware-a8.md R1, car-service-reminders-a4.md R1): optional status keys.
// The exact body the car builds with every new key (vigo-hack accounts_proxy core Wire pins the same string).
const ORDERS_BODY_W2 =
  '{"v":1,"action":"orders","device_id":"6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f","ts":1763640000000,' +
  '"live":{"event":"live","observed_at":1763639995000,"soc":64,"range_km":212,"charging":true,"plugged":true,' +
  '"charge_end_reason":null,"remain_charge_min":95,"limit_pct":90,"odometer_km":12345,"remote_on":true,' +
  '"fw_version":"DFRD_S32O_MPU_V01811_20250814_128G"}}'

describe('parseCarRequest: wave 2 status keys', () => {
  const live = (o: Record<string, unknown>) =>
    parseCarRequest(ordersBody({ event: 'live', observed_at: VECTOR_NOW, ...o }))

  it('parses the car-built body with remote_on, fw_version and odometer_km', () => {
    const r = parseCarRequest(ORDERS_BODY_W2)
    expect(r && r.action === 'orders' && r.live).toMatchObject({
      odometer_km: 12345,
      remote_on: true,
      fw_version: 'DFRD_S32O_MPU_V01811_20250814_128G',
    })
  })

  it('accepts the keys on a status call too, and null as unknown', () => {
    const body = JSON.stringify({
      v: 1,
      action: 'status',
      device_id: DEVICE,
      ts: VECTOR_NOW,
      status: { event: 'trip_end', observed_at: VECTOR_NOW, odometer_km: 0, remote_on: false, fw_version: null },
    })
    const r = parseCarRequest(body)
    expect(r && r.action === 'status' && r.status).toMatchObject({ odometer_km: 0, remote_on: false })
    expect(r && r.action === 'status' && 'fw_version' in r.status).toBe(false)
  })

  it.each([
    [{ odometer_km: -1 }],
    [{ odometer_km: 1_000_000 }],
    [{ odometer_km: 12.5 }],
    [{ odometer_km: '12345' }],
    [{ remote_on: 'yes' }],
    [{ fw_version: '' }],
    [{ fw_version: 'DFRD S32O' }],
    [{ fw_version: 'x'.repeat(65) }],
    [{ fw_version: 1811 }],
  ])('refuses %j', (o) => {
    expect(live(o)).toBeNull()
  })

  // specs/range-cycle.md R1: the exact body the car builds with the cycle (its tests pin the same string).
  const ORDERS_BODY_CYCLE = ORDERS_BODY_W2.replace('_128G"}}', '_128G","range_cycle":"NEDC"}}')

  it('parses the car-built body with range_cycle, and the one without it', () => {
    const r = parseCarRequest(ORDERS_BODY_CYCLE)
    expect(ORDERS_BODY_CYCLE).toContain('range_cycle')
    expect(r && r.action === 'orders' && r.live).toMatchObject({ range_km: 212, range_cycle: 'NEDC', odometer_km: 12345 })
    const old = parseCarRequest(ORDERS_BODY_W2)
    expect(old && old.action === 'orders' && old.live && 'range_cycle' in old.live).toBe(false)
  })

  it.each(['CLTC', 'WLTP', 'NEDC'])('range_cycle %s with a range; dropped without one', (range_cycle) => {
    expect(live({ range_km: 200, range_cycle })).toMatchObject({ live: { range_cycle } })
    const none = live({ range_cycle })
    expect(none && none.action === 'orders' && none.live && 'range_cycle' in none.live).toBe(false)
  })

  it.each([['WLTC'], ['nedc'], [''], [5], [true]])('refuses range_cycle %j', (range_cycle) => {
    expect(live({ range_km: 200, range_cycle })).toBeNull()
  })

  it('accepts the navigate result code no_app', () => {
    expect(parseCarRequest(resultBody({ code: 'no_app' }))).toMatchObject({ code: 'no_app' })
  })

  it.each(['pin_current', 'no_pin'])('accepts the clear_pin result code %s (specs/car-clear-pin.md R2)', (code) => {
    expect(parseCarRequest(resultBody({ code }))).toMatchObject({ code })
  })
})

describe('parseCarRequest: order_result', () => {
  it('parses the car-built body exactly', () => {
    expect(parseCarRequest(ORDER_RESULT_BODY)).toEqual({
      action: 'order_result',
      ts: 1763640001000,
      deviceId: DEVICE,
      id: ORDER_ID,
      state: 'done',
      code: 'ok',
      text: 'Ventanas cerradas (4 de 4).',
    })
  })

  it('accepts every car result code, an empty text and 200 characters; lower-cases the order id', () => {
    for (const code of ORDER_RESULT_CODES) expect(parseCarRequest(resultBody({ code }))).not.toBeNull()
    expect(parseCarRequest(resultBody({ text: '' }))).not.toBeNull()
    expect(parseCarRequest(resultBody({ text: 'ñ'.repeat(ORDER_TEXT_MAX) }))).not.toBeNull()
    const r = parseCarRequest(resultBody({ id: ORDER_ID.toUpperCase() }))
    expect(r && r.action === 'order_result' ? r.id : null).toBe(ORDER_ID)
  })

  it.each([
    ['a server-only code (not_picked_up)', { code: 'not_picked_up' }],
    ['a server-only code (superseded)', { code: 'superseded' }],
    ['an unknown code', { code: 'boom' }],
    ['state queued', { state: 'queued' }],
    ['state taken', { state: 'taken' }],
    ['a bad order id', { id: 'nope' }],
    ['text over 200 characters', { text: 'ñ'.repeat(ORDER_TEXT_MAX + 1) }],
    ['text missing', { text: undefined }],
    ['text as number', { text: 5 }],
    ['code missing', { code: undefined }],
  ])('refuses %s', (_name, o) => {
    expect(parseCarRequest(resultBody(o))).toBeNull()
  })
})

describe('handleCarDevice: orders', () => {
  const ORDER = {
    id: ORDER_ID,
    kind: 'charge_limit',
    args: { pct: 80 },
    created_at: VECTOR_NOW - 4000,
    expires_at: VECTOR_NOW + 116000,
    sender: 'Fede',
  }

  it('verifies, then polls through car_poll_orders with the live snapshot and returns the orders', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_poll_orders: ok({ ok: true, orders: [ORDER] }),
    })
    const r = await call(post(ORDERS_BODY, await fresh.sign(ORDERS_BODY)), rpc)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, orders: [ORDER], server_time: VECTOR_NOW })
    expect(calls[1].fn).toBe('car_poll_orders')
    expect(calls[1].args.p_device_id).toBe(DEVICE)
    expect(calls[1].args.p_ts).toBe(VECTOR_NOW)
    expect(calls[1].args.p_live).toMatchObject({ event: 'live', remain_charge_min: 95, limit_pct: 90 })
  })

  it('no live snapshot sends p_live null; no orders is an empty list', async () => {
    const body = ordersBody(null)
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_poll_orders: ok({ ok: true, orders: [] }),
    })
    const r = await call(post(body, await fresh.sign(body)), rpc)
    expect(r.body).toEqual({ ok: true, orders: [], server_time: VECTOR_NOW })
    expect(calls[1].args.p_live).toBeNull()
  })

  it('only the known order fields reach the car', async () => {
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_poll_orders: ok({ ok: true, orders: [{ ...ORDER, created_by: 'someone', vehicle_id: 'v' }] }),
    })
    const r = await call(post(ORDERS_BODY, await fresh.sign(ORDERS_BODY)), rpc)
    expect(r.body.orders).toEqual([ORDER])
  })

  it('a null sender passes through; a missing one is sent as null', async () => {
    const noSender: Partial<typeof ORDER> = { ...ORDER }
    delete noSender.sender
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_poll_orders: ok({ ok: true, orders: [{ ...ORDER, sender: null }, noSender] }),
    })
    const r = await call(post(ORDERS_BODY, await fresh.sign(ORDERS_BODY)), rpc)
    expect(r.body.orders).toEqual([
      { ...ORDER, sender: null },
      { ...ORDER, sender: null },
    ])
  })

  it('a malformed orders result is a 500, not a partial list', async () => {
    for (const orders of [
      null,
      'x',
      [{ ...ORDER, args: null }],
      [{ ...ORDER, expires_at: 'soon' }],
      [{ ...ORDER, sender: 42 }],
      [{ ...ORDER, sender: { name: 'Fede' } }],
    ]) {
      const { rpc } = fakeRpc({
        car_device_public_key: ok(fresh.spki),
        car_poll_orders: ok({ ok: true, orders }),
      })
      expect((await call(post(ORDERS_BODY, await fresh.sign(ORDERS_BODY)), rpc)).status).toBe(500)
    }
  })

  it.each([
    ['revoked', 410, 'revoked'],
    ['replay', 409, 'replay'],
    ['rate_limited', 429, 'rate_limited'],
    ['clock', 401, 'clock'],
    ['unknown', 401, 'bad_signature'],
    ['bad_request', 400, 'bad_request'],
    ['something_new', 500, 'server'],
  ])('database answer %s -> HTTP %i (mapped as for heartbeat)', async (answer, status, error) => {
    const { rpc } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_poll_orders: ok({ error: answer }) })
    const r = await call(post(ORDERS_BODY, await fresh.sign(ORDERS_BODY)), rpc)
    expect(r.status).toBe(status)
    expect(r.body.error).toBe(error)
  })

  it('a bad signature never reaches the poll (no order is handed over, no live is stored)', async () => {
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki) })
    expect((await call(post(ORDERS_BODY, SIG), rpc)).status).toBe(401)
    expect(calls.map((c) => c.fn)).toEqual(['car_device_public_key'])
  })

  it('a database failure is a 500 without details', async () => {
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_poll_orders: { data: null, error: '500 secret detail' },
    })
    const r = await call(post(ORDERS_BODY, await fresh.sign(ORDERS_BODY)), rpc)
    expect(r.status).toBe(500)
    expect(JSON.stringify(r.body)).not.toContain('secret')
    expect(r.logs.join()).toContain('secret detail')
  })
})

describe('handleCarDevice: order_result', () => {
  it('verifies, then stores through car_order_result', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_order_result: ok({ ok: true }),
    })
    const r = await call(post(ORDER_RESULT_BODY, await fresh.sign(ORDER_RESULT_BODY)), rpc)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, server_time: VECTOR_NOW })
    expect(calls[1]).toEqual({
      fn: 'car_order_result',
      args: {
        p_device_id: DEVICE,
        p_ts: 1763640001000,
        p_id: ORDER_ID,
        p_state: 'done',
        p_code: 'ok',
        p_text: 'Ventanas cerradas (4 de 4).',
      },
    })
  })

  it.each([
    ['bad_request', 400], // not this device's order, not taken, or already finished differently
    ['revoked', 410],
    ['replay', 409],
    ['rate_limited', 429],
  ])('database answer %s -> HTTP %i', async (answer, status) => {
    const { rpc } = fakeRpc({ car_device_public_key: ok(fresh.spki), car_order_result: ok({ error: answer }) })
    expect((await call(post(ORDER_RESULT_BODY, await fresh.sign(ORDER_RESULT_BODY)), rpc)).status).toBe(
      status
    )
  })

  it('a bad signature never reaches the database function', async () => {
    const { rpc, calls } = fakeRpc({ car_device_public_key: ok(fresh.spki) })
    expect((await call(post(ORDER_RESULT_BODY, SIG), rpc)).status).toBe(401)
    expect(calls.map((c) => c.fn)).not.toContain('car_order_result')
  })
})

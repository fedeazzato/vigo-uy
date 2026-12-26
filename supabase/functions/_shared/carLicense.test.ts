// @vitest-environment node
// The `license` action of car-device (specs/licenses.md, issue #268). The two verifiers below are written from the spec and checked against the
// shared vectors first; what the function signs must pass them. Keys are made here. The database is a fake `rpc`; migration 0146 itself runs in
// scripts/db-checks/car_license.mjs, with this same handler in front of it.
import { describe, it, expect, beforeAll } from 'vitest'
import vectors from './fixtures/licenseVectors.json'
import { SIGNATURE_HEADER, SIGNING_PREFIX, handleCarDevice, parseCarRequest, type Rpc, type RpcResult } from './carDevice'
import { NOTICE_CHARS, NOTICE_PAYLOAD_LEN, encodeNotice, noticeSignedBytes } from './carLicense'
import { CODE_CHARS, base32Decode, codeRef, concat, encodePayload, toHex, type ActivationConfig } from './installerActivation'

const NOW = vectors.now
const DAY = Math.floor(NOW / 86_400_000)
const DEVICE = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'
const LICENSE = '3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9'
const CAR_HASH = vectors.codes[0].car_hash
const NONCE = 'AAECAwQFBgcICQoLDA0ODw=='
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
const unhex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16))

type Keys = { id: number; spki: string }[]
const EC = { name: 'ECDSA', namedCurve: 'P-256' }
const SIG = { name: 'ECDSA', hash: 'SHA-256' }

/** The verdict of a signed text: `head` bytes of payload under `domain`; the car is judged before what only a notice has. */
async function verify(text: string, o: { keys: Keys; car: string; head: number; chars: number; domain: string }) {
  const s = text.replace(/[\s-]+/g, '').toUpperCase()
  const bytes = s.length === o.chars ? base32Decode(s) : null
  if (!bytes) return { verdict: 'format' }
  const p = bytes.subarray(0, o.head)
  if (p[0] !== 1) return { verdict: p[0] > 1 ? 'version' : 'format' }
  const key = o.keys.find((k) => k.id === p[1])
  if (!key) return { verdict: 'key' }
  const pub = await crypto.subtle.importKey('spki', fromB64(key.spki) as BufferSource, EC, false, ['verify'])
  const signed = concat(new TextEncoder().encode(o.domain), new Uint8Array([0]), p)
  if (!(await crypto.subtle.verify(SIG, pub, bytes.subarray(o.head) as BufferSource, signed as BufferSource))) return { verdict: 'tampered' }
  return { verdict: toHex(p.subarray(3, 13)) === o.car ? 'ok' : 'other_car', p }
}
const verifyCode = (text: string, keys: Keys, car: string) => verify(text, { keys, car, head: 21, chars: CODE_CHARS, domain: 'vigo-activation-v1/install' })
async function verifyNotice(text: string, keys: Keys, car: string, nonce: string) {
  const r = await verify(text, { keys, car, head: 31, chars: NOTICE_CHARS, domain: 'vigo-activation-v1/deactivated' })
  return r.verdict === 'ok' && r.p && toHex(r.p.subarray(15)) !== toHex(fromB64(nonce)) ? { verdict: 'nonce' } : r
}

let config: ActivationConfig
let keys: Keys
let sign: (body: string) => Promise<string>
let deviceSpki: string

beforeAll(async () => {
  const server = await crypto.subtle.generateKey(EC, false, ['sign', 'verify'])
  config = { keyId: 5, privateKey: server.privateKey }
  keys = [{ id: 5, spki: b64(await crypto.subtle.exportKey('spki', server.publicKey)) }]
  const screen = await crypto.subtle.generateKey(EC, false, ['sign', 'verify'])
  deviceSpki = b64(await crypto.subtle.exportKey('spki', screen.publicKey))
  sign = async (body) => b64(await crypto.subtle.sign(SIG, screen.privateKey, new TextEncoder().encode(SIGNING_PREFIX + body)))
})

const body = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ v: 1, action: 'license', device_id: DEVICE, ts: NOW, nonce: NONCE, car: 'BYVS-TRMY-CGAQ-5FQR-AH6A', have: null, state: 'active', ack: null, choice: null, ...over })
const ok = (data: unknown): RpcResult => ({ data, error: null })

async function send(text: string, answers: Record<string, RpcResult>, o: { license?: ActivationConfig | null; signature?: string; spki?: string } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const logs: string[] = []
  const rpc: Rpc = (fn, args) => {
    calls.push({ fn, args })
    if (fn === 'car_device_public_key') return Promise.resolve(ok(o.spki ?? deviceSpki))
    return Promise.resolve(answers[fn] ?? { data: null, error: `unexpected rpc ${fn}` })
  }
  const res = await handleCarDevice(
    new Request('https://example.test/functions/v1/car-device', { method: 'POST', headers: { [SIGNATURE_HEADER]: o.signature ?? (await sign(text)) }, body: text }),
    { rpc, now: () => NOW, log: (m) => logs.push(m), ...('license' in o ? { license: o.license } : { license: config }) }
  )
  const raw = await res.text()
  return { status: res.status, raw, body: JSON.parse(raw) as Record<string, unknown>, calls: calls.slice(1), logs }
}

const ACTIVE = { license: 'active', id: LICENSE, tag: 0xa1b2c3d4, issue_day: DAY, expiry_day: DAY + 30, car: CAR_HASH }
const TAKEN = { license: 'deactivated', id: LICENSE, event: 7, reason: 1, day: DAY, car: CAR_HASH }

describe('the shared vectors', () => {
  it.each(vectors.codes)('code: $name', async (v) => {
    const r = await verifyCode(v.code, vectors.keys, v.car_hash)
    expect(r.verdict).toBe(v.expect)
    if (v.payload_hex) {
      const p = unhex(v.payload_hex)
      const fields = { keyId: p[1], carHash: p.subarray(3, 13), accountTag: 0xa1b2c3d4, issueDay: v.issue_day ?? -1, expiryDay: v.expiry_day ?? -1 }
      expect(toHex(encodePayload(fields))).toBe(v.payload_hex)
      expect(await codeRef(base32Decode(v.code.replace(/-/g, '')) as Uint8Array)).toBe(v.code_ref)
    }
  })

  it.each(vectors.notices)('notice: $name', async (v) => {
    expect((await verifyNotice(v.notice, vectors.keys, v.car_hash, v.nonce)).verdict).toBe(v.expect)
    if (v.payload_hex && v.expect === 'ok') {
      const p = unhex(v.payload_hex)
      const payload = encodeNotice({ keyId: p[1], reason: v.reason as 1 | 2 | 3, carHash: unhex(v.car_hash), day: v.day ?? -1, nonce: fromB64(v.nonce) })
      expect(payload).toHaveLength(NOTICE_PAYLOAD_LEN)
      expect(toHex(payload)).toBe(v.payload_hex)
      expect(toHex(noticeSignedBytes(payload))).toBe(v.signed_bytes_hex)
    }
  })

  it.each(vectors.requests)('request: $name', async (v) => {
    const r = await send(v.body, { car_license_call: ok({ license: 'waiting' }) }, { signature: v.signature, spki: vectors.screen_spki })
    expect(r.body.error ?? 'ok').toBe(v.expect)
    expect(r.calls).toHaveLength(v.expect === 'ok' ? 1 : 0)
  })

  it.each(vectors.answers)('answer: $name', async (v) => {
    const { ok: good, error, ...fields } = JSON.parse(v.body) as Record<string, unknown>
    delete fields.server_time
    if (good && 'code' in fields) {
      const r = await send(body(), { car_license_call: ok(ACTIVE), license_signed: ok(true) })
      expect([r.status, r.raw.replace(r.body.code as string, fields.code as string)]).toEqual([v.status, v.body])
    } else if (good && 'notice' in fields) {
      const r = await send(body(), { car_license_call: ok(TAKEN), car_license_notice: ok(true) })
      expect([r.status, r.raw.replace(r.body.notice as string, fields.notice as string)]).toEqual([v.status, v.body])
    } else if (error !== 'bad_signature' && error !== 'server') {
      const r = await send(body(), { car_license_call: ok(good ? fields : { error }) })
      expect([r.status, r.raw]).toEqual([v.status, v.body])
    }
  })
})

describe('the request', () => {
  it('is parsed whole, and what may be absent is null', () => {
    expect(parseCarRequest(body({ have: '0a1b2c3d', ack: NONCE, choice: 'leave', device_id: DEVICE.toUpperCase() }))).toEqual({
      action: 'license', ts: NOW, deviceId: DEVICE, nonce: NONCE, car: 'BYVS-TRMY-CGAQ-5FQR-AH6A', have: '0a1b2c3d', state: 'active', ack: NONCE, choice: 'leave',
    })
    expect(parseCarRequest(body({ have: undefined, ack: undefined, choice: undefined }))).toMatchObject({ have: null, ack: null, choice: null })
  })

  it.each([
    ['no nonce', { nonce: undefined }], ['a short nonce', { nonce: 'AAEC' }], ['a nonce with leftover bits', { nonce: 'AAECAwQFBgcICQoLDA0ODx==' }],
    ['no car', { car: undefined }], ['a car in lower case', { car: 'byvs-trmy-cgaq-5fqr-ah6a' }], ['a state it does not know', { state: 'waiting' }],
    ['no state', { state: undefined }], ['a have that is not a reference', { have: 'XYZ' }], ['a short ack', { ack: 'AAEC' }],
    ['a choice it does not know', { choice: 'both' }], ['an unknown key', { pin: '1234' }], ['a bad device', { device_id: 'x' }],
  ])('refuses %s', (_name, over) => {
    expect(parseCarRequest(body(over))).toBeNull()
  })
})

describe('the answer', () => {
  it('active: signs the days the database stored, then notes the code, then gives it', async () => {
    const r = await send(body(), { car_license_call: ok(ACTIVE), license_signed: ok(true) })
    expect(r.status).toBe(200)
    expect(Object.keys(r.body)).toEqual(['ok', 'license', 'code', 'server_time'])
    const v = await verifyCode(r.body.code as string, keys, CAR_HASH)
    expect(v.verdict).toBe('ok')
    expect(toHex(v.p as Uint8Array)).toBe(toHex(encodePayload({ keyId: 5, carHash: unhex(CAR_HASH), accountTag: 0xa1b2c3d4, issueDay: DAY, expiryDay: DAY + 30 })))
    const ref = await codeRef(base32Decode((r.body.code as string).replace(/-/g, '')) as Uint8Array)
    expect(r.calls).toEqual([
      { fn: 'car_license_call', args: { p_device_id: DEVICE, p_ts: NOW, p_car: 'BYVS-TRMY-CGAQ-5FQR-AH6A', p_ack: null, p_choice: null } },
      { fn: 'license_signed', args: { p_license: LICENSE, p_expiry_day: DAY + 30, p_code_ref: ref } },
    ])
  })

  it('active: a far end day is signed as it is', async () => {
    const r = await send(body(), { car_license_call: ok({ ...ACTIVE, expiry_day: 65535 }), license_signed: ok(true) })
    const v = await verifyCode(r.body.code as string, keys, CAR_HASH)
    expect(toHex((v.p as Uint8Array).subarray(19))).toBe('ffff')
  })

  it('deactivated: the notice answers this nonce, and is noted before it is given', async () => {
    const r = await send(body({ ack: '8PHy8/T19vf4+fr7/P3+/w==' }), { car_license_call: ok({ ...TAKEN, reason: 3 }), car_license_notice: ok(true) })
    expect(Object.keys(r.body)).toEqual(['ok', 'license', 'notice', 'server_time'])
    const v = await verifyNotice(r.body.notice as string, keys, CAR_HASH, NONCE)
    expect([v.verdict, v.p?.[2]]).toEqual(['ok', 3])
    expect((await verifyNotice(r.body.notice as string, keys, CAR_HASH, '8PHy8/T19vf4+fr7/P3+/w==')).verdict).toBe('nonce')
    expect((await verifyCode(r.body.notice as string, keys, CAR_HASH)).verdict).toBe('format')
    expect(r.calls[0].args.p_ack).toBe('f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff')
    expect(r.calls[1]).toEqual({ fn: 'car_license_notice', args: { p_device_id: DEVICE, p_license: LICENSE, p_event: 7, p_nonce: '000102030405060708090a0b0c0d0e0f' } })
  })

  it('without the key nothing is asked of the database', async () => {
    for (const license of [null, undefined]) {
      const r = await send(body(), {}, { license })
      expect([r.status, r.body.error, r.calls.length]).toEqual([500, 'server', 0])
    }
  })

  it('the signature fails after the end day was stored: an error, and no code', async () => {
    const pair = await crypto.subtle.generateKey(EC, false, ['sign', 'verify'])
    for (const data of [ACTIVE, TAKEN]) {
      const r = await send(body(), { car_license_call: ok(data) }, { license: { keyId: 5, privateKey: pair.publicKey } })
      expect([r.status, r.body.error, r.calls.map((c) => c.fn)]).toEqual([500, 'server', ['car_license_call']])
    }
  })

  it('a code or a notice that could not be noted is not given', async () => {
    for (const noted of [ok(false), { data: null, error: 'x' }]) {
      const a = await send(body(), { car_license_call: ok(ACTIVE), license_signed: noted })
      const b = await send(body(), { car_license_call: ok(TAKEN), car_license_notice: noted })
      expect([a.raw, b.raw]).toEqual(Array(2).fill(`{"ok":false,"error":"server","server_time":${NOW}}`))
    }
  })

  it.each([null, {}, { license: 'other' }, { license: 'none' }, { license: 'none', reason: 'x' }, { license: 'none', reason: 'slot_leaving' }, { ...ACTIVE, car: 'zz' }, { ...ACTIVE, expiry_day: 65536 }, { ...TAKEN, reason: 4 }])(
    'a malformed row is an error: %j', async (data) => {
      expect((await send(body(), { car_license_call: ok(data) })).body.error).toBe('server')
    })

  it('a car whose license is of another account gets its own reason, and no code', async () => {
    const r = await send(body(), { car_license_call: ok({ license: 'none', reason: 'held' }) })
    expect([r.status, r.body.license, r.body.reason, r.body.code]).toEqual([200, 'none', 'held', undefined])
  })

  it('a refusal says nothing more, and an unknown screen looks like a bad signature', async () => {
    expect((await send(body(), { car_license_call: ok({ error: 'unknown', id: LICENSE }) })).raw).toBe(`{"ok":false,"error":"bad_signature","server_time":${NOW}}`)
    expect((await send(body(), {}, { signature: b64(new Uint8Array(64)) })).calls).toEqual([])
  })

  it('checks the clock before the database', async () => {
    const r = await send(body({ ts: NOW - 300_001 }), {})
    expect([r.status, r.body.error, r.calls]).toEqual([401, 'clock', []])
  })

  it('logs no code, notice, nonce or car', async () => {
    const r = [
      await send(body(), { car_license_call: ok(ACTIVE), license_signed: ok(false) }),
      await send(body(), { car_license_call: ok(TAKEN), car_license_notice: ok(false) }),
      await send(body(), { car_license_call: { data: null, error: `boom ${CAR_HASH}` } }),
    ]
    expect(r.flatMap((x) => x.logs)).toEqual(['license: the code was not noted', 'license: the notice was not noted', 'license: the call failed'])
  })
})

// The replies of the other actions, as text: none may change with the licenses, whether the signing key is there or not.
describe('the other actions', () => {
  const G = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
  const cases: [string, Record<string, unknown>, Record<string, RpcResult>, string][] = [
    ['heartbeat', { app_version: '2.0' }, { car_heartbeat: ok({ device_id: DEVICE, device_name: 'Vigo', members: ['Ana'] }) }, `{"ok":true,"device_id":"${DEVICE}","device_name":"Vigo","members":["Ana"],"server_time":${NOW}}`],
    ['unpair', {}, { car_unpair: ok({ ok: true }) }, `{"ok":true,"server_time":${NOW}}`],
    ['status', { status: { event: 'trip_end', observed_at: NOW } }, { car_submit_status: ok({ stored: true }) }, `{"ok":true,"stored":true,"server_time":${NOW}}`],
    ['orders', { act: { req: 'BYVS-TRMY-CGAQ-5FQR-AH6A' } }, { car_poll_orders: ok({ orders: [] }) }, `{"ok":true,"orders":[],"server_time":${NOW}}`],
    ['order_result', { id: G, state: 'done', code: 'ok', text: '' }, { car_order_result: ok({ ok: true }) }, `{"ok":true,"server_time":${NOW}}`],
    ['location', { mode: 'off' }, { car_submit_location: ok({ stored: false }) }, `{"ok":true,"stored":false,"server_time":${NOW}}`],
    ['update_check', { installed: {} }, { car_update_check: ok({ releases: [], beta: false }) }, `{"ok":true,"none":true,"server_time":${NOW}}`],
    ['update_report', { phase: 'IDLE' }, { car_update_report: ok({ ok: true }) }, `{"ok":true,"server_time":${NOW}}`],
    ['key_status', { refs: [] }, { car_vault_key_status: ok({ owner: null, saved: 0, saved_at: null, waiting: 0, refs: [] }) }, `{"ok":true,"owner":null,"saved":0,"saved_at":null,"waiting":0,"refs":[],"server_time":${NOW}}`],
  ]
  it.each(cases)('%s answers the same text', async (action, extra, answers, text) => {
    const b = JSON.stringify({ v: 1, action, device_id: DEVICE, ts: NOW, ...extra })
    const revoked = Object.fromEntries(Object.keys(answers).map((k) => [k, ok({ error: 'revoked' })]))
    for (const license of [config, null]) {
      const r = await send(b, answers, { license })
      expect([r.status, r.raw]).toEqual([200, text])
      const gone = await send(b, revoked, { license })
      expect([gone.status, gone.raw]).toEqual([410, `{"ok":false,"error":"revoked","server_time":${NOW}}`])
    }
  })
})

// @vitest-environment node
// The `pin_request` and `pin_poll` actions of car-device (specs/car-pin-confirm.md, issue #272). The verifier below is written from the spec and
// checked against the shared vectors first; what the function signs must pass it. Keys are made here. The database is a fake `rpc`; migration
// 0150 itself runs in scripts/db-checks/car_pin_confirm.mjs, with this same handler in front of it.
import { describe, it, expect, beforeAll } from 'vitest'
import vectors from './fixtures/pinVectors.json'
import { SIGNATURE_HEADER, SIGNING_PREFIX, handleCarDevice, parseCarRequest, type Rpc, type RpcResult } from './carDevice'
import { PIN_DOMAIN, PIN_PAYLOAD_LEN, encodePinAnswer, pinScreen, pinSignedBytes } from './carPin'
import { base32Decode, concat, toHex, type ActivationConfig } from './installerActivation'

const NOW = vectors.now
const DEVICE = vectors.answers[0].device_id
const OTHER = '1d2e3f40-5a6b-4c7d-8e9f-a0b1c2d3e4f5'
const NONCE = vectors.answers[0].nonce
const OTHER_NONCE = '8PHy8/T19vf4+fr7/P3+/w=='
const DAY = Math.floor(NOW / 86_400_000)
const CODE = vectors.qr.code
const EC = { name: 'ECDSA', namedCurve: 'P-256' }
const SIG = { name: 'ECDSA', hash: 'SHA-256' }
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
const unhex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16))
type Keys = { id: number; spki: string }[]

/** What the screen `device` makes of an answer to its request `nonce`, in the order of the spec. */
async function verify(text: string, keys: Keys, device: string, nonce: string): Promise<string> {
  const s = text.replace(/[\s-]+/g, '').toUpperCase()
  const bytes = s.length === 152 ? base32Decode(s) : null
  if (!bytes) return 'format'
  const p = bytes.subarray(0, 31)
  if (p[0] !== 1) return p[0] > 1 ? 'version' : 'format'
  const key = keys.find((k) => k.id === p[1])
  if (!key) return 'key'
  const pub = await crypto.subtle.importKey('spki', fromB64(key.spki) as BufferSource, EC, false, ['verify'])
  const signed = concat(new TextEncoder().encode('vigo-activation-v1/pin'), new Uint8Array([0]), p)
  if (!(await crypto.subtle.verify(SIG, pub, bytes.subarray(31) as BufferSource, signed as BufferSource))) return 'tampered'
  const id = new Uint8Array(await crypto.subtle.digest('SHA-256', unhex(device.replace(/-/g, '')) as BufferSource))
  if (toHex(p.subarray(3, 13)) !== toHex(id.subarray(0, 10))) return 'other_screen'
  if (toHex(p.subarray(15)) !== toHex(fromB64(nonce))) return 'nonce'
  return p[2] === 1 ? 'accepted' : p[2] === 2 ? 'refused' : 'format'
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

const body = (action: 'pin_request' | 'pin_poll', over: Record<string, unknown> = {}) =>
  JSON.stringify({ v: 1, action, device_id: DEVICE, ts: NOW, nonce: NONCE, ...over })
const ok = (data: unknown): RpcResult => ({ data, error: null })

async function send(text: string, answer: RpcResult, o: { license?: ActivationConfig | null; signature?: string; spki?: string } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const logs: string[] = []
  const rpc: Rpc = (fn, args) => {
    if (fn === 'car_device_public_key') return Promise.resolve(ok(o.spki ?? deviceSpki))
    calls.push({ fn, args })
    return Promise.resolve(answer)
  }
  const res = await handleCarDevice(
    new Request('https://example.test/functions/v1/car-device', { method: 'POST', headers: { [SIGNATURE_HEADER]: o.signature ?? (await sign(text)) }, body: text }),
    { rpc, now: () => NOW, log: (m) => logs.push(m), license: 'license' in o ? o.license : config }
  )
  const raw = await res.text()
  return { status: res.status, raw, body: JSON.parse(raw) as Record<string, unknown>, calls, logs }
}

describe('the shared vectors', () => {
  it.each(vectors.answers)('answer: $name', async (v) => {
    expect(await verify(v.answer, vectors.keys, v.device_id, v.nonce)).toBe(v.expect)
    if (v.payload_hex && (v.expect === 'accepted' || v.expect === 'refused')) {
      const payload = encodePinAnswer({ keyId: unhex(v.payload_hex)[1], accepted: v.expect === 'accepted', screen: await pinScreen(v.device_id), day: v.day ?? -1, nonce: fromB64(v.nonce) })
      expect(payload).toHaveLength(PIN_PAYLOAD_LEN)
      expect(toHex(payload)).toBe(v.payload_hex)
      expect(toHex(pinSignedBytes(payload))).toBe(v.signed_bytes_hex)
    }
  })

  it('name the screen, and the address of the QR', async () => {
    expect(toHex(await pinScreen(DEVICE))).toBe(vectors.screen_hex)
    expect(vectors.qr.url).toBe(`https://fedeazzato.github.io/vigo-uy/#/mi-vigo/pin?c=${CODE}`)
    expect(PIN_DOMAIN).toBe('vigo-activation-v1/pin')
  })

  it.each(vectors.requests)('request: $name', async (v) => {
    const r = await send(v.body, ok(v.body.includes('pin_poll') ? { state: 'expired' } : { code: CODE, expires_in: 600 }), { signature: v.signature, spki: vectors.screen_spki })
    expect(r.body.error ?? 'ok').toBe(v.expect)
    expect(r.calls).toHaveLength(v.expect === 'ok' ? 1 : 0)
  })

  it.each(vectors.replies)('reply: $name', async (v) => {
    const { ok: good, error, ...fields } = JSON.parse(v.body) as Record<string, unknown>
    delete fields.server_time
    if (error === 'bad_signature' || error === 'server') return
    const answered = 'answer' in fields
    const r = await send(body('code' in fields ? 'pin_request' : 'pin_poll'), ok(!good ? { error } : answered ? { state: 'accepted', day: DAY } : fields))
    expect([r.status, answered ? r.raw.replace(r.body.answer as string, fields.answer as string) : r.raw]).toEqual([v.status, v.body])
  })
})

describe('the request body', () => {
  it('is strict: nothing but the nonce, so no PIN can travel in it', () => {
    for (const action of ['pin_request', 'pin_poll'] as const) {
      expect(parseCarRequest(body(action))).toEqual({ action, ts: NOW, deviceId: DEVICE, nonce: NONCE })
      expect(parseCarRequest(body(action, { device_id: DEVICE.toUpperCase() }))).toMatchObject({ deviceId: DEVICE })
      for (const over of [{ pin: '1234' }, { nonce: null }, { nonce: undefined }, { nonce: 'AAEC' }, { nonce: `${NONCE.slice(0, 21)}x==` }, { device_id: 'x' }, { v: 2 }])
        expect(parseCarRequest(body(action, over)), JSON.stringify(over)).toBeNull()
    }
  })

  it('reaches the database as the screen, the time and the nonce', async () => {
    const args = { p_device_id: DEVICE, p_ts: NOW, p_nonce: '000102030405060708090a0b0c0d0e0f' }
    expect((await send(body('pin_request'), ok({ code: CODE, expires_in: 600 }))).calls).toEqual([{ fn: 'car_pin_request', args }])
    expect((await send(body('pin_poll'), ok({ state: 'expired' }))).calls).toEqual([{ fn: 'car_pin_poll', args }])
  })
})

describe('the answer', () => {
  it.each(['accepted', 'refused'])('%s: signed for that screen and that request, and for no other', async (state) => {
    const text = (await send(body('pin_poll'), ok({ state, day: DAY }))).body.answer as string
    expect(await verify(text, keys, DEVICE, NONCE)).toBe(state)
    expect(await verify(text, keys, OTHER, NONCE)).toBe('other_screen')
    expect(await verify(text, keys, DEVICE, OTHER_NONCE)).toBe('nonce')
    expect(await verify(text, vectors.keys, DEVICE, NONCE)).toBe('key')
  })

  it('what is not an answer carries none, whatever the row holds', async () => {
    const r = await send(body('pin_poll'), ok({ state: 'pending', expires_in: 9, day: DAY, answer: 'x', code: CODE }))
    expect(r.raw).toBe(`{"ok":true,"state":"pending","expires_in":9,"server_time":${NOW}}`)
  })

  it('without the signing key nothing is asked of the database', async () => {
    for (const action of ['pin_request', 'pin_poll'] as const) {
      const r = await send(body(action), ok({}), { license: null })
      expect([r.status, r.body.error, r.calls]).toEqual([500, 'server', []])
    }
  })

  it.each([null, 'x', {}, { state: 'other' }, { state: 'pending' }, { state: 'accepted' }, { state: 'accepted', day: 65536 }, { state: 'refused', day: 1.5 }])(
    'a malformed row is an error: %j', async (data) => {
      expect((await send(body('pin_poll'), ok(data))).body.error).toBe('server')
      expect((await send(body('pin_request'), ok(data))).body.error).toBe('server')
    })

  it('before the migration, and on any failure, it is an error that says nothing', async () => {
    const r = await send(body('pin_request'), { data: null, error: `no function for ${DEVICE}` })
    expect([r.status, r.raw]).toEqual([500, `{"ok":false,"error":"server","server_time":${NOW}}`])
    expect(r.logs).toEqual(['pin_request: the call failed'])
  })

  it('an unknown screen looks like a bad signature', async () => {
    expect((await send(body('pin_poll'), ok({ error: 'unknown' }))).body.error).toBe('bad_signature')
  })
})

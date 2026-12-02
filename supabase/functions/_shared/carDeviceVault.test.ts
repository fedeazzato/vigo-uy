// @vitest-environment node
// What a connected screen asks the vault before sending a key (specs/vault-find-key.md): key_status, the reference on
// inbox_put and the confirmation of the inbox key. Real WebCrypto for the device signature; the database is a fake `rpc`.
import { describe, it, expect, beforeAll } from 'vitest'
import {
  handleCarDevice,
  parseCarRequest,
  SIGNATURE_HEADER,
  SIGNING_PREFIX,
  type Rpc,
  type RpcResult,
} from './carDevice'

const NOW = 1763640000000
const DEVICE = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'
const REQUEST = '3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9'
const KEY_ID = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
const REF = 'eb0255d83d384bf30214e68b6c5149c5'
const REF2 = '50b0ebc701068901208e85a02d97c887'
const TAG = `${'A'.repeat(43)}=`
const SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEgGSLj9m2SBQna08UIFyIJavl7cVrlJ6CkwBHxi/GFf+lzWZHJNvJge17xBBGCbxpSENqS1/AD1ICMgk7TdnVZQ=='

function b64(bytes: ArrayBuffer): string {
  let s = ''
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b)
  return btoa(s)
}

let device: { spki: string; sign: (body: string) => Promise<string> }

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
    'verify',
  ])
  device = {
    spki: b64(await crypto.subtle.exportKey('spki', pair.publicKey)),
    sign: async (body) =>
      b64(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          pair.privateKey,
          new TextEncoder().encode(SIGNING_PREFIX + body)
        )
      ),
  }
})

const body = (action: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ v: 1, action, device_id: DEVICE, ts: NOW, ...extra })

const ok = (data: unknown): RpcResult => ({ data, error: null })

/** Sends a signed body; `answers` is what the database says per function. */
async function send(text: string, answers: Record<string, RpcResult>, signature?: string) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const logs: string[] = []
  const rpc: Rpc = (fn, args) => {
    calls.push({ fn, args })
    if (fn === 'car_device_public_key') return Promise.resolve(ok(device.spki))
    return Promise.resolve(answers[fn] ?? { data: null, error: `unexpected rpc ${fn}` })
  }
  const res = await handleCarDevice(
    new Request('https://example.test/functions/v1/car-device', {
      method: 'POST',
      headers: { [SIGNATURE_HEADER]: signature ?? (await device.sign(text)) },
      body: text,
    }),
    { rpc, now: () => NOW, log: (m) => logs.push(m) }
  )
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
    calls: calls.slice(1),
    logs,
  }
}

describe('parseCarRequest: vault actions', () => {
  it('parses key_status with 0 to 8 references', () => {
    expect(parseCarRequest(body('key_status', { refs: [] }))).toEqual({
      action: 'key_status',
      ts: NOW,
      deviceId: DEVICE,
      refs: [],
    })
    expect(parseCarRequest(body('key_status', { refs: Array(8).fill(REF) }))).toMatchObject({
      action: 'key_status',
    })
  })

  it.each([
    ['no refs', {}],
    ['not a list', { refs: REF }],
    ['nine', { refs: Array(9).fill(REF) }],
    ['upper case', { refs: [REF.toUpperCase()] }],
    ['short', { refs: [REF.slice(1)] }],
    ['not a string', { refs: [1] }],
    ['an unknown key', { refs: [], words: 'x' }],
  ])('refuses key_status with %s', (_name, extra) => {
    expect(parseCarRequest(body('key_status', extra))).toBeNull()
  })

  it('takes inbox_put with or without a reference, and refuses a malformed one', () => {
    const put = {
      kind: 'dashcam_recovery',
      key_id: KEY_ID,
      epk: SPKI,
      iv: 'AQIDBAUGBwgJCgsM',
      ciphertext: 'A'.repeat(96),
    }
    const without = parseCarRequest(body('inbox_put', put))
    expect(without).toMatchObject({ action: 'inbox_put' })
    expect(without && 'ref' in without).toBe(false)
    expect(parseCarRequest(body('inbox_put', { ...put, ref: REF }))).toMatchObject({ ref: REF })
    for (const ref of ['', 'xyz', null, 5])
      expect(parseCarRequest(body('inbox_put', { ...put, ref }))).toBeNull()
  })

  it('parses the confirmation actions strictly', () => {
    expect(parseCarRequest(body('inbox_confirm', { request_id: REQUEST.toUpperCase(), tag: TAG }))).toEqual({
      action: 'inbox_confirm',
      ts: NOW,
      deviceId: DEVICE,
      requestId: REQUEST,
      tag: TAG,
    })
    expect(parseCarRequest(body('inbox_confirm_poll', { request_id: REQUEST }))).toEqual({
      action: 'inbox_confirm_poll',
      ts: NOW,
      deviceId: DEVICE,
      requestId: REQUEST,
    })
    for (const extra of [{ tag: TAG }, { request_id: REQUEST }, { request_id: REQUEST, tag: 'short' }])
      expect(parseCarRequest(body('inbox_confirm', extra))).toBeNull()
    // The code the screen shows never travels to the server.
    expect(parseCarRequest(body('inbox_confirm', { request_id: REQUEST, tag: TAG, code: 'ABCD' }))).toBeNull()
    expect(parseCarRequest(body('inbox_confirm_poll', { request_id: 'x' }))).toBeNull()
    expect(parseCarRequest(body('inbox_confirm_poll', { request_id: REQUEST, tag: TAG }))).toBeNull()
  })
})

describe('handleCarDevice: key_status', () => {
  const status = { owner: 'Ana', saved: 2, saved_at: 1763000000123, waiting: 1, refs: ['saved', 'no'] }

  it('asks the database only after the signature and answers its five fields', async () => {
    const text = body('key_status', { refs: [REF, REF2] })
    const r = await send(text, { car_vault_key_status: ok(status) })
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, ...status, server_time: NOW })
    expect(r.calls).toEqual([
      { fn: 'car_vault_key_status', args: { p_device_id: DEVICE, p_ts: NOW, p_refs: [REF, REF2] } },
    ])

    const forged = await send(text, { car_vault_key_status: ok(status) }, TAG)
    expect(forged.status).toBe(401)
    expect(forged.calls).toEqual([])
  })

  it('answers an account with nothing', async () => {
    const empty = { owner: null, saved: 0, saved_at: null, waiting: 0, refs: [] }
    const r = await send(body('key_status', { refs: [] }), { car_vault_key_status: ok(empty) })
    expect(r.body).toEqual({ ok: true, ...empty, server_time: NOW })
  })

  it('never passes on anything but those five fields', async () => {
    const leaky = { ...status, ciphertext: 'AAAA', iv: 'BBBB', public_key: SPKI, user_id: KEY_ID }
    const r = await send(body('key_status', { refs: [REF, REF2] }), { car_vault_key_status: ok(leaky) })
    expect(Object.keys(r.body).sort()).toEqual([
      'ok',
      'owner',
      'refs',
      'saved',
      'saved_at',
      'server_time',
      'waiting',
    ])
  })

  it.each([
    ['a state it does not know', { ...status, refs: ['saved', 'maybe'] }],
    ['fewer states than asked', { ...status, refs: ['saved'] }],
    ['a negative count', { ...status, saved: -1 }],
    ['a date that is text', { ...status, saved_at: '2026-12-01' }],
    ['an owner that is not text', { ...status, owner: 7 }],
  ])('a row with %s is a 500', async (_name, row) => {
    const r = await send(body('key_status', { refs: [REF, REF2] }), { car_vault_key_status: ok(row) })
    expect(r.status).toBe(500)
  })

  it.each([
    ['no_owner', 404],
    ['replay', 409],
    ['rate_limited', 429],
    ['revoked', 410],
  ])('maps %s', async (error, code) => {
    const r = await send(body('key_status', { refs: [] }), { car_vault_key_status: ok({ error }) })
    expect([r.status, r.body.error]).toEqual([code, error])
  })

  it('a database without the function is a server error, and the log carries no reference', async () => {
    const r = await send(body('key_status', { refs: [REF] }), {
      car_vault_key_status: { data: null, error: 'function not found' },
    })
    expect(r.status).toBe(500)
    expect(r.logs.join(' ')).not.toContain(REF)
  })
})

describe('handleCarDevice: inbox_put with a reference', () => {
  const put = {
    kind: 'dashcam_recovery',
    key_id: KEY_ID,
    epk: SPKI,
    iv: 'AQIDBAUGBwgJCgsM',
    ciphertext: 'A'.repeat(96),
  }

  it('passes p_ref only when the car sent one', async () => {
    const with_ = await send(body('inbox_put', { ...put, ref: REF }), {
      car_vault_inbox_put: ok({ ok: true }),
    })
    expect(with_.status).toBe(200)
    expect(with_.calls[0].args.p_ref).toBe(REF)
    const without = await send(body('inbox_put', put), { car_vault_inbox_put: ok({ ok: true }) })
    expect('p_ref' in without.calls[0].args).toBe(false)
  })
})

describe('handleCarDevice: inbox confirmation', () => {
  it('passes the request and its tag, and answers the seconds left', async () => {
    const r = await send(body('inbox_confirm', { request_id: REQUEST, tag: TAG }), {
      car_vault_confirm_request: ok({ expires_in: 600 }),
    })
    expect(r.body).toEqual({ ok: true, expires_in: 600, server_time: NOW })
    expect(r.calls[0]).toEqual({
      fn: 'car_vault_confirm_request',
      args: { p_device_id: DEVICE, p_ts: NOW, p_request_id: REQUEST, p_car_tag: TAG },
    })
  })

  it.each([
    ['confirm_limit', 429],
    ['no_owner', 404],
    ['bad_request', 400],
  ])('maps %s on a request', async (error, code) => {
    const r = await send(body('inbox_confirm', { request_id: REQUEST, tag: TAG }), {
      car_vault_confirm_request: ok({ error }),
    })
    expect([r.status, r.body.error]).toEqual([code, error])
  })

  const poll = body('inbox_confirm_poll', { request_id: REQUEST })

  it('answers a waiting request without any answer fields, whatever the row carries', async () => {
    const r = await send(poll, {
      car_vault_confirm_poll: ok({ state: 'pending', expires_in: 500, key_id: KEY_ID, tag: TAG }),
    })
    expect(r.body).toEqual({ ok: true, state: 'pending', expires_in: 500, server_time: NOW })
  })

  it('answers the key id and tag once the owner answered', async () => {
    const r = await send(poll, {
      car_vault_confirm_poll: ok({ state: 'answered', expires_in: 180, key_id: KEY_ID, tag: TAG }),
    })
    expect(r.body).toEqual({
      ok: true,
      state: 'answered',
      expires_in: 180,
      key_id: KEY_ID,
      tag: TAG,
      server_time: NOW,
    })
  })

  it.each([
    ['rejected', 200],
    ['expired', 200],
    ['cancelled', 200],
  ])('passes the state %s', async (state, code) => {
    const r = await send(poll, { car_vault_confirm_poll: ok({ state, expires_in: 0 }) })
    expect([r.status, r.body.state]).toEqual([code, state])
  })

  it('maps no_request and refuses a malformed answer', async () => {
    const gone = await send(poll, { car_vault_confirm_poll: ok({ error: 'no_request' }) })
    expect([gone.status, gone.body.error]).toEqual([404, 'no_request'])
    for (const row of [
      { state: 'answered', expires_in: 1 },
      { state: 'done', expires_in: 1 },
      { expires_in: 1 },
    ]) {
      const r = await send(poll, { car_vault_confirm_poll: ok(row) })
      expect(r.status).toBe(500)
    }
  })
})

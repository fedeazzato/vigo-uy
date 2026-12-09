// @vitest-environment node
// What a connected screen asks to get the saved keys back (specs/vault-restore.md R3): restore_request, restore_poll and restore_done.
// Real WebCrypto for the device signature; the database is a fake `rpc`. The sealed answer is checked at every step: it travels only
// while the request is answered, only field by field, and never reaches a log.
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
const REQUEST = '9c4e2a10-7b3d-4f6a-8e15-2d0b7a6c1f38'
const USER = '2b7c1d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e'
const TAG = `${'B'.repeat(43)}=`
const SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEgGSLj9m2SBQna08UIFyIJavl7cVrlJ6CkwBHxi/GFf+lzWZHJNvJge17xBBGCbxpSENqS1/AD1ICMgk7TdnVZQ=='
const IV = 'AQIDBAUGBwgJCgsM'
const CT = `${'C'.repeat(1386)}==`

function b64(bytes: ArrayBuffer): string {
  let s = ''
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b)
  return btoa(s)
}

let device: { spki: string; sign: (body: string) => Promise<string> }

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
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

async function send(text: string, answers: Record<string, RpcResult>, signature?: string, deviceKey = device.spki) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const logs: string[] = []
  const rpc: Rpc = (fn, args) => {
    calls.push({ fn, args })
    if (fn === 'car_device_public_key') return Promise.resolve(ok(deviceKey))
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
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, calls: calls.slice(1), logs }
}

const request = { request_id: REQUEST, car_epk: SPKI, tag: TAG }

describe('parseCarRequest: restore actions', () => {
  it('parses restore_request strictly, lower-casing the id', () => {
    expect(parseCarRequest(body('restore_request', { ...request, request_id: REQUEST.toUpperCase() }))).toEqual({
      action: 'restore_request',
      ts: NOW,
      deviceId: DEVICE,
      requestId: REQUEST,
      carEpk: SPKI,
      tag: TAG,
    })
  })

  it.each([
    ['no id', { car_epk: SPKI, tag: TAG }],
    ['no key', { request_id: REQUEST, tag: TAG }],
    ['no tag', { request_id: REQUEST, car_epk: SPKI }],
    ['an id that is not a UUID', { ...request, request_id: 'x' }],
    ['a key that is not P-256', { ...request, car_epk: 'AAAA' }],
    ['a short tag', { ...request, tag: 'short' }],
    ['a tag with no padding', { ...request, tag: 'B'.repeat(44) }],
    ['the code', { ...request, code: 'K7QM2XWDH4RT' }],
    ['a private key', { ...request, car_priv: 'x' }],
  ])('refuses restore_request with %s', (_n, extra) => {
    expect(parseCarRequest(body('restore_request', extra))).toBeNull()
  })

  it('parses restore_poll and restore_done', () => {
    expect(parseCarRequest(body('restore_poll', { request_id: REQUEST }))).toEqual({
      action: 'restore_poll',
      ts: NOW,
      deviceId: DEVICE,
      requestId: REQUEST,
    })
    for (const result of ['ok', 'cannot_open', 'bad_words', 'save_failed', 'cancelled'])
      expect(parseCarRequest(body('restore_done', { request_id: REQUEST, result }))).toMatchObject({
        action: 'restore_done',
        result,
      })
  })

  it.each([
    ['restore_poll', { request_id: 'x' }],
    ['restore_poll', {}],
    ['restore_poll', { request_id: REQUEST, tag: TAG }],
    ['restore_done', { request_id: REQUEST }],
    ['restore_done', { request_id: REQUEST, result: 'maybe' }],
    ['restore_done', { request_id: REQUEST, result: 'ok', words: 'x' }],
    ['restore_done', { result: 'ok' }],
  ])('refuses %s with %j', (action, extra) => {
    expect(parseCarRequest(body(action, extra))).toBeNull()
  })
})

describe('handleCarDevice: restore_request', () => {
  const text = body('restore_request', request)

  it('asks the database only after the signature and answers the account, its name and the seconds left', async () => {
    const r = await send(text, {
      car_vault_restore_request: ok({ user_id: USER, owner: 'Ana', expires_in: 600, secret: 'x' }),
    })
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, user_id: USER, owner: 'Ana', expires_in: 600, server_time: NOW })
    expect(r.calls).toEqual([
      {
        fn: 'car_vault_restore_request',
        args: { p_device_id: DEVICE, p_ts: NOW, p_request_id: REQUEST, p_car_epk: SPKI, p_tag: TAG },
      },
    ])
  })

  it('answers a null owner as null', async () => {
    const r = await send(text, { car_vault_restore_request: ok({ user_id: USER, expires_in: 600 }) })
    expect(r.body.owner).toBeNull()
  })

  it('checks the signature before any database call but the key lookup', async () => {
    const forged = await send(text, {}, 'AAAA')
    expect(forged.status).toBe(401)
    expect(forged.calls).toEqual([])
    const wrongKey = await send(text, {}, undefined, 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + 'A'.repeat(85) + 'A==')
    expect(wrongKey.status).toBe(401)
    expect(wrongKey.calls).toEqual([])
  })

  it('refuses a body from the future or the past without asking the database', async () => {
    const r = await send(JSON.stringify({ v: 1, action: 'restore_request', device_id: DEVICE, ts: NOW - 6 * 60 * 1000, ...request }), {})
    expect([r.status, r.body.error]).toEqual([401, 'clock'])
    expect(r.calls).toEqual([])
  })

  it.each([
    ['no_secret', 404],
    ['restore_limit', 429],
    ['no_owner', 404],
    ['bad_request', 400],
    ['rate_limited', 429],
    ['replay', 409],
    ['revoked', 410],
    ['clock', 401],
  ])('maps %s', async (error, status) => {
    const r = await send(text, { car_vault_restore_request: ok({ error }) })
    expect([r.status, r.body.error]).toEqual([status, error])
  })

  it('an error name it does not know is a plain server error', async () => {
    const r = await send(text, { car_vault_restore_request: ok({ error: 'something_new' }) })
    expect([r.status, r.body.error]).toEqual([500, 'server'])
  })

  it('a database without the function, or a malformed row, is a server error; the log carries the action only', async () => {
    const missing = await send(text, { car_vault_restore_request: { data: null, error: 'function does not exist' } })
    expect(missing.status).toBe(500)
    expect(missing.logs).toEqual(['restore_request failed: function does not exist'])
    for (const row of [{ owner: 'Ana', expires_in: 1 }, { user_id: 'x', expires_in: 1 }, { user_id: USER }, { user_id: USER, owner: 5, expires_in: 1 }]) {
      const r = await send(text, { car_vault_restore_request: ok(row) })
      expect(r.status).toBe(500)
      expect(r.logs).toEqual(['restore_request: malformed row'])
    }
  })
})

describe('handleCarDevice: restore_poll', () => {
  const text = body('restore_poll', { request_id: REQUEST })
  const answered = { state: 'answered', expires_in: 180, epk: SPKI, iv: IV, ciphertext: CT }

  it('passes the request and nothing else to the database', async () => {
    const r = await send(text, { car_vault_restore_poll: ok({ state: 'pending', expires_in: 500 }) })
    expect(r.calls).toEqual([{ fn: 'car_vault_restore_poll', args: { p_device_id: DEVICE, p_ts: NOW, p_request_id: REQUEST } }])
    expect(r.body).toEqual({ ok: true, state: 'pending', expires_in: 500, server_time: NOW })
  })

  it('hands the sealed answer over while the request is answered', async () => {
    const r = await send(text, { car_vault_restore_poll: ok(answered) })
    expect(r.body).toEqual({ ok: true, ...answered, server_time: NOW })
    expect(r.logs).toEqual([])
  })

  it.each(['pending', 'done', 'failed', 'cancelled', 'rejected', 'expired'])(
    'never carries an answer in the state %s, whatever the row holds',
    async (state) => {
      const r = await send(text, { car_vault_restore_poll: ok({ ...answered, state }) })
      expect(r.body).toEqual({ ok: true, state, expires_in: 180, server_time: NOW })
      expect(JSON.stringify(r.body)).not.toContain(CT)
    }
  )

  it('drops any field it does not know', async () => {
    const r = await send(text, { car_vault_restore_poll: ok({ ...answered, user_id: USER, tag: TAG }) })
    expect(Object.keys(r.body).sort()).toEqual(['ciphertext', 'epk', 'expires_in', 'iv', 'ok', 'server_time', 'state'])
  })

  it('refuses an answered row whose answer is missing or malformed (and logs the action only)', async () => {
    const bad = [
      { state: 'answered', expires_in: 1 },
      { ...answered, epk: 'x' },
      { ...answered, iv: 'short' },
      { ...answered, ciphertext: 'AAA' },
      { ...answered, ciphertext: 'A'.repeat(1404) },
      { ...answered, ciphertext: '!'.repeat(1388) },
      { ...answered, epk: undefined },
      { state: 'done', expires_in: -1 },
      { state: 'invented', expires_in: 1 },
      { expires_in: 1 },
    ]
    for (const row of bad) {
      const r = await send(text, { car_vault_restore_poll: ok(row) })
      expect(r.status).toBe(500)
      expect(r.logs).toEqual(['restore_poll: malformed row'])
      expect(JSON.stringify(r.body)).not.toContain(CT)
    }
  })

  it('maps no_request, no_owner and the rate limit of the poll budget', async () => {
    for (const [error, status] of [['no_request', 404], ['no_owner', 404], ['rate_limited', 429]] as const) {
      const r = await send(text, { car_vault_restore_poll: ok({ error }) })
      expect([r.status, r.body.error]).toEqual([status, error])
    }
  })

  it('an error from the database never puts the answer in the log', async () => {
    const r = await send(text, { car_vault_restore_poll: { data: answered, error: 'boom' } })
    expect(r.status).toBe(500)
    expect(r.logs.join('\n')).not.toContain(CT)
    expect(r.logs.join('\n')).not.toContain(SPKI)
  })
})

describe('handleCarDevice: restore_done', () => {
  it('passes the result and answers ok', async () => {
    const r = await send(body('restore_done', { request_id: REQUEST, result: 'ok' }), {
      car_vault_restore_finish: ok({ ok: true }),
    })
    expect(r.body).toEqual({ ok: true, server_time: NOW })
    expect(r.calls).toEqual([
      { fn: 'car_vault_restore_finish', args: { p_device_id: DEVICE, p_ts: NOW, p_request_id: REQUEST, p_result: 'ok' } },
    ])
  })

  it.each(['cannot_open', 'bad_words', 'save_failed', 'cancelled'])('passes %s', async (result) => {
    const r = await send(body('restore_done', { request_id: REQUEST, result }), { car_vault_restore_finish: ok({ ok: true }) })
    expect(r.status).toBe(200)
    expect(r.calls[0].args.p_result).toBe(result)
  })

  it('maps no_request and refuses a malformed row', async () => {
    const text = body('restore_done', { request_id: REQUEST, result: 'ok' })
    const gone = await send(text, { car_vault_restore_finish: ok({ error: 'no_request' }) })
    expect([gone.status, gone.body.error]).toEqual([404, 'no_request'])
    for (const row of [{}, { ok: false }, { ok: 'yes' }]) {
      const r = await send(text, { car_vault_restore_finish: ok(row) })
      expect(r.status).toBe(500)
    }
  })
})

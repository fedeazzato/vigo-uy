// @vitest-environment node
// car-device: the car's request code (specs/installer-activation.md, issue #159). It rides on the orders poll as `act` and on the first part of
// a diagnostic report as `car`. Both are optional and LENIENT: a malformed one is dropped and the call goes on, never refused. The database
// (migration 0097) checks the check bits; this layer checks the shape and passes the value on only when it was sent. The reply never changes.
import { describe, it, expect, beforeAll } from 'vitest'
import { handleCarDevice, parseCarAct, parseCarRequest, SIGNATURE_HEADER, SIGNING_PREFIX, type Rpc, type RpcResult } from './carDevice'

// Cross-language pins: vigo-hack accounts_proxy core Wire.ordersBody (with a request code) must produce exactly these bytes
// (installer/ACTIVATION.md 12.2). The code is the contract's vector of the made-up car TESTCAR0001.
const ACT_ORDERS_BODY =
  '{"v":1,"action":"orders","device_id":"6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f","ts":1763640000000,"live":null,"act":{"req":"BYVS-TRMY-CGAQ-5FQR-AH6A"}}'
const ACT_GUEST_ORDERS_BODY =
  '{"v":1,"action":"orders","device_id":"6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f","ts":1763640001000,"live":null,"guest":{"state":"off","since":null,"last_id":null,"last_code":null},"act":{"req":"BYVS-TRMY-CGAQ-5FQR-AH6A"}}'
const CODE = 'BYVS-TRMY-CGAQ-5FQR-AH6A'

const NOW = 1763640000000
const DEVICE = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'
const UPLOAD = '0b6c7e2a-1f3d-4a5b-8c9d-e0f1a2b3c4d5'
const enc = (s: string) => new TextEncoder().encode(s)
const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const ok = (data: unknown): RpcResult => ({ data, error: null })

let sign: (body: string) => Promise<string>
let spki = ''
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  spki = b64(await crypto.subtle.exportKey('spki', pair.publicKey))
  sign = async (body) =>
    b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, enc(SIGNING_PREFIX + body)))
})

interface Call {
  fn: string
  args: Record<string, unknown>
}
function fakeRpc(answers: Record<string, RpcResult>): { rpc: Rpc; calls: Call[]; logs: string[] } {
  const calls: Call[] = []
  const rpc: Rpc = (fn, args) => {
    calls.push({ fn, args })
    if (fn === 'car_device_public_key') return Promise.resolve(ok(spki))
    return Promise.resolve(answers[fn] ?? { data: null, error: `unexpected rpc ${fn}` })
  }
  return { rpc, calls, logs: [] }
}
/** The call to the function under test (the first one is the key lookup). */
const last = (db: ReturnType<typeof fakeRpc>) => db.calls.filter((c) => c.fn !== 'car_device_public_key')[0]
async function call(body: string, db: ReturnType<typeof fakeRpc>) {
  const req = new Request('https://example.test/functions/v1/car-device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [SIGNATURE_HEADER]: await sign(body) },
    body,
  })
  const res = await handleCarDevice(req, { rpc: db.rpc, now: () => NOW, log: (m: string) => db.logs.push(m) })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

const orders = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ v: 1, action: 'orders', device_id: DEVICE, ts: NOW, live: null, ...extra })

describe('parseCarAct', () => {
  it('takes exactly {"req": five groups of four}', () => {
    expect(parseCarAct({ req: CODE })).toEqual({ req: CODE })
  })
  it.each([
    ['a string', CODE],
    ['null', null],
    ['an array', [CODE]],
    ['no req', {}],
    ['another key beside req (nothing else may travel)', { req: CODE, id: 'x' }],
    ['another key instead', { code: CODE }],
    ['a number', { req: 5 }],
    ['lower case', { req: CODE.toLowerCase() }],
    ['no hyphens', { req: CODE.replace(/-/g, '') }],
    ['six groups', { req: `${CODE}-AAAA` }],
    ['four groups', { req: 'BYVS-TRMY-CGAQ-5FQR' }],
    ['a character outside the alphabet', { req: '0YVS-TRMY-CGAQ-5FQR-AH6A' }],
    ['spaces around it', { req: ` ${CODE} ` }],
    ['an empty string', { req: '' }],
  ])('drops %s', (_name, value) => {
    expect(parseCarAct(value)).toBeNull()
  })
})

describe('parseCarRequest: orders with act', () => {
  it('parses both pins (the car\'s exact bytes)', () => {
    expect(parseCarRequest(ACT_ORDERS_BODY)).toEqual({ action: 'orders', ts: 1763640000000, deviceId: DEVICE, live: null, act: { req: CODE } })
    expect(parseCarRequest(ACT_GUEST_ORDERS_BODY)).toEqual({
      action: 'orders',
      ts: 1763640001000,
      deviceId: DEVICE,
      live: null,
      guest: { state: 'off', since: null, last_id: null, last_code: null },
      act: { req: CODE },
    })
  })

  it('without act it is the old request, with no act key at all', () => {
    const old = parseCarRequest(orders())
    expect(old).toEqual({ action: 'orders', ts: NOW, deviceId: DEVICE, live: null })
    expect(old && 'act' in old).toBe(false)
    expect(parseCarRequest(orders({ act: null }))).toEqual({ action: 'orders', ts: NOW, deviceId: DEVICE, live: null })
  })

  it('a malformed act never refuses the request: it is dropped', () => {
    for (const act of [CODE, [CODE], { req: 'nope' }, { req: CODE, extra: 1 }, { req: 5 }, {}]) {
      const p = parseCarRequest(orders({ act }))
      expect(p, JSON.stringify(act)).toEqual({ action: 'orders', ts: NOW, deviceId: DEVICE, live: null })
    }
  })

  it('a malformed act does not hide a bad guest report: that still refuses', () => {
    expect(parseCarRequest(orders({ act: { req: CODE }, guest: { state: 'nope' } }))).toBeNull()
  })
})

describe('handleCarDevice: the orders poll with act', () => {
  const reply = ok({ ok: true, orders: [] })

  it('passes p_act to car_poll_orders only when the car sent a well-formed one', async () => {
    const withAct = fakeRpc({ car_poll_orders: reply })
    expect((await call(ACT_ORDERS_BODY, withAct)).status).toBe(200)
    expect(withAct.calls.map((c) => c.fn)).toEqual(['car_device_public_key', 'car_poll_orders'])
    expect(last(withAct).fn).toBe('car_poll_orders')
    expect(last(withAct).args).toEqual({ p_device_id: DEVICE, p_ts: 1763640000000, p_live: null, p_act: { req: CODE } })

    const without = fakeRpc({ car_poll_orders: reply })
    await call(orders(), without)
    expect(Object.keys(last(without).args).sort()).toEqual(['p_device_id', 'p_live', 'p_ts'])

    const bad = fakeRpc({ car_poll_orders: reply })
    const r = await call(orders({ act: { req: 'garbage' } }), bad)
    expect(r.status).toBe(200)
    expect('p_act' in last(bad).args).toBe(false)
  })

  it('carries the guest report and the act together', async () => {
    const db = fakeRpc({ car_poll_orders: ok({ ok: true, orders: [], guest: null }) })
    const r = await call(ACT_GUEST_ORDERS_BODY, db)
    expect(r.status).toBe(200)
    expect(last(db).args).toMatchObject({ p_guest: { state: 'off' }, p_act: { req: CODE } })
    expect(r.body).toMatchObject({ ok: true, orders: [], guest: null })
  })

  it('the reply is the same with and without act, and says nothing about it', async () => {
    const a = await call(ACT_ORDERS_BODY, fakeRpc({ car_poll_orders: reply }))
    const b = await call(orders(), fakeRpc({ car_poll_orders: reply }))
    expect(a.body).toEqual(b.body)
    expect(JSON.stringify(a.body)).not.toContain('act')
  })

  it('never logs the code', async () => {
    const db = fakeRpc({ car_poll_orders: { data: null, error: 'boom' } })
    await call(ACT_ORDERS_BODY, db)
    expect(db.logs.length).toBeGreaterThan(0)
    expect(db.logs.join('\n')).not.toContain(CODE)
    expect(db.logs.join('\n')).not.toContain('BYVS')
  })
})

describe('diag_put with the car\'s code', () => {
  const part = (p: number, extra: Record<string, unknown>) =>
    JSON.stringify({ v: 1, action: 'diag_put', device_id: DEVICE, ts: NOW, upload_id: UPLOAD, part: p, parts: 2, data: 'AAAA', ...extra })
  const first = { note: 'n', apps: [] as unknown[] }

  it('part 0 carries car after apps; the parser keeps it', () => {
    const p = parseCarRequest(part(0, { ...first, car: CODE }))
    expect(p).toMatchObject({ action: 'diag_put', part: 0, car: CODE })
    expect(p && p.action === 'diag_put' ? p.apps : null).toEqual([])
  })

  it('no car, or a malformed one, is the old request: dropped, never a refusal', () => {
    for (const car of [undefined, null, 5, 'nope', CODE.toLowerCase(), `${CODE}-AAAA`, [CODE], { req: CODE }]) {
      const p = parseCarRequest(part(0, { ...first, ...(car === undefined ? {} : { car }) }))
      expect(p, JSON.stringify(car)).toMatchObject({ action: 'diag_put', part: 0, note: 'n' })
      expect(p && 'car' in p, JSON.stringify(car)).toBe(false)
    }
  })

  it('a later part never carries it: an old car or a bad one sent it there, it is ignored', () => {
    const p = parseCarRequest(part(1, { car: CODE }))
    expect(p).toMatchObject({ action: 'diag_put', part: 1, note: null, apps: null })
    expect(p && 'car' in p).toBe(false)
  })

  it('p_car goes to the database only for a well-formed code on part 0', async () => {
    const answer = ok({ ok: true, received: 1, parts: 2, complete: false })
    const withCar = fakeRpc({ car_submit_diag_part: answer })
    expect((await call(part(0, { ...first, car: CODE }), withCar)).status).toBe(200)
    expect(last(withCar).args).toMatchObject({ p_upload_id: UPLOAD, p_part: 0, p_car: CODE })

    const without = fakeRpc({ car_submit_diag_part: answer })
    await call(part(0, { ...first }), without)
    expect('p_car' in last(without).args).toBe(false)

    const bad = fakeRpc({ car_submit_diag_part: answer })
    expect((await call(part(0, { ...first, car: 'nope' }), bad)).status).toBe(200)
    expect('p_car' in last(bad).args).toBe(false)

    const later = fakeRpc({ car_submit_diag_part: answer })
    await call(part(1, { car: CODE }), later)
    expect('p_car' in last(later).args).toBe(false)
  })
})

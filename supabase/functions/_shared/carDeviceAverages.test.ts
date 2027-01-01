// @vitest-environment node
// car-device: the actions data_sharing and consumption_compare (specs/community-averages.md).
import { describe, it, expect, beforeAll } from 'vitest'
import { handleCarDevice, parseCarRequest, SIGNATURE_HEADER, SIGNING_PREFIX, type Rpc, type RpcResult } from './carDevice'

const NOW = 1798800000000
const DEVICE = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'
const VERSION = '0123456789abcdef'
const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const ok = (data: unknown): RpcResult => ({ data, error: null })
const body = (action: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ v: 1, action, device_id: DEVICE, ts: NOW, ...extra })

let pair: CryptoKeyPair
let spki: string
beforeAll(async () => {
  pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  spki = b64(await crypto.subtle.exportKey('spki', pair.publicKey))
})

async function call(text: string, fn: string, answer: RpcResult, sign = true) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const rpc: Rpc = (name, args) => {
    calls.push({ fn: name, args })
    return Promise.resolve(
      name === 'car_device_public_key' ? ok(spki) : name === fn ? answer : { data: null, error: `unexpected rpc ${name}` }
    )
  }
  const bytes = new TextEncoder().encode(SIGNING_PREFIX + (sign ? text : 'other'))
  const signature = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, bytes))
  const req = new Request('https://example.test/car-device', { method: 'POST', headers: { [SIGNATURE_HEADER]: signature }, body: text })
  const res = await handleCarDevice(req, { rpc, now: () => NOW })
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, calls: calls.slice(1) }
}

describe('data_sharing', () => {
  const answer = ok({ ok: true, on: true, at: NOW - 5000, by: 'car', drive: 2 })

  it('reads the choice', async () => {
    const r = await call(body('data_sharing'), 'car_data_sharing', answer)
    expect(r.calls).toEqual([{ fn: 'car_data_sharing', args: { p_device_id: DEVICE, p_ts: NOW } }])
    expect(r.body).toEqual({ ok: true, on: true, at: NOW - 5000, by: 'car', drive: 2, server_time: NOW })
  })
  it('sets it, with the time of the choice', async () => {
    const r = await call(body('data_sharing', { set: false, chosen_at: NOW - 9000 }), 'car_data_sharing', answer)
    expect(r.calls[0].args).toEqual({ p_device_id: DEVICE, p_ts: NOW, p_set: false, p_chosen_at: NOW - 9000 })
  })
  it('nothing chosen yet', async () => {
    const r = await call(body('data_sharing'), 'car_data_sharing', ok({ ok: true, on: false, at: null, by: null, drive: 2 }))
    expect(r.body).toMatchObject({ on: false, at: null, by: null })
  })
  it.each([
    ['set without a time', { set: true }],
    ['a time without set', { chosen_at: NOW }],
    ['set as text', { set: 'true', chosen_at: NOW }],
    ['a fractional time', { set: true, chosen_at: 1.5 }],
    ['another choice', { set: true, chosen_at: NOW, key: 'eco_league' }],
  ])('refuses %s', (_n, extra) => expect(parseCarRequest(body('data_sharing', extra))).toBeNull())
  it('maps the errors', async () => {
    expect((await call(body('data_sharing'), 'car_data_sharing', ok({ error: 'rate_limited' }))).status).toBe(429)
    expect((await call(body('data_sharing'), 'car_data_sharing', ok({ error: 'revoked' }))).body.error).toBe('revoked')
    expect((await call(body('data_sharing'), 'car_data_sharing', { data: null, error: 'no such function' })).body.error).toBe('server')
  })
  it('a wrong signature reaches no function', async () => {
    const r = await call(body('data_sharing'), 'car_data_sharing', answer, false)
    expect([r.body.error, r.calls]).toEqual(['bad_signature', []])
  })
})

describe('consumption_compare', () => {
  const group = { month: '2026-12', speed: '30_60', temp: '10_25', cars: 6, kwh: 15.5, fast: 5 }
  const compare = (data: unknown, extra = {}) => call(body('consumption_compare', extra), 'car_consumption_compare', ok(data))

  it('returns the published groups, known keys only', async () => {
    const r = await compare({ ok: true, version: VERSION, groups: [{ ...group, other: 'x' }] })
    expect(r.calls[0].args).toEqual({ p_device_id: DEVICE, p_ts: NOW })
    expect(r.body).toEqual({ ok: true, version: VERSION, groups: [group], server_time: NOW })
  })
  it('same and off', async () => {
    const r = await compare({ ok: true, same: true }, { have: VERSION })
    expect(r.calls[0].args.p_have).toBe(VERSION)
    expect(r.body).toEqual({ ok: true, same: true, server_time: NOW })
    expect((await compare({ ok: true, off: true })).body).toEqual({ ok: true, off: true, server_time: NOW })
  })
  it.each([
    ['a bad version', { have: 'x' }],
    ['another key', { all: true }],
  ])('refuses %s', (_n, extra) => expect(parseCarRequest(body('consumption_compare', extra))).toBeNull())
  it('a malformed answer of the database is an error, not data', async () => {
    expect((await compare({ ok: true, version: VERSION, groups: [{ ...group, speed: 'x' }] })).body.error).toBe('server')
    expect((await compare({ ok: true, groups: [] })).body.error).toBe('server')
  })
})

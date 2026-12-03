// @vitest-environment node
// car-device: data manifests next to update_check (specs/car-data-manifests.md). The APK answer must stay exactly what it was.
import { describe, it, expect, beforeAll } from 'vitest'
import {
  handleCarDevice,
  parseCarRequest,
  pickData,
  SIGNATURE_HEADER,
  SIGNING_PREFIX,
  type DataCandidate,
  type ReleaseCandidate,
  type Rpc,
  type RpcResult,
} from './carDevice'

const NOW = 1763640000000
const DEVICE = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'
const enc = (s: string) => new TextEncoder().encode(s)
const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const ok = (data: unknown): RpcResult => ({ data, error: null })

let fresh: { spki: string; sign: (body: string) => Promise<string> }
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  fresh = {
    spki: b64(await crypto.subtle.exportKey('spki', pair.publicKey)),
    sign: async (body) =>
      b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, enc(SIGNING_PREFIX + body))),
  }
})

interface Call {
  fn: string
  args: Record<string, unknown>
}
function fakeRpc(answers: Record<string, RpcResult>): { rpc: Rpc; calls: Call[] } {
  const calls: Call[] = []
  const rpc: Rpc = (fn, args) => {
    calls.push({ fn, args })
    return Promise.resolve(answers[fn] ?? { data: null, error: `unexpected rpc ${fn}` })
  }
  return { rpc, calls }
}
async function call(body: string, rpc: Rpc, log: string[] = []) {
  const req = new Request('https://example.test/functions/v1/car-device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [SIGNATURE_HEADER]: await fresh.sign(body) },
    body,
  })
  const res = await handleCarDevice(req, { rpc, now: () => NOW, log: (m) => log.push(m) })
  return { status: res.status, text: await res.text(), body: undefined as unknown as Record<string, unknown> }
}
async function callJson(body: string, rpc: Rpc, log: string[] = []) {
  const r = await call(body, rpc, log)
  return { ...r, body: JSON.parse(r.text) as Record<string, unknown> }
}

const checkBody = (o: Record<string, unknown> = {}) =>
  JSON.stringify({
    v: 1,
    action: 'update_check',
    device_id: DEVICE,
    ts: NOW,
    channel: 'stable',
    firmware: 'DFRD_S32O_MPU_V01811',
    installed: { 'com.vigo.carga': 6, 'com.waze': 1061000 },
    phase: 'IDLE',
    last: 'ok',
    ...o,
  })

const rel = (serial: number, o: Partial<ReleaseCandidate> = {}): ReleaseCandidate => ({
  serial,
  channel: 'stable',
  manifest: `vigo-update 1\nserial ${serial}\nend\n`,
  signature: 'MEUCIQ==',
  download_base: 'https://github.com/o/r/releases/download/r1/',
  is_kill: false,
  percent: 100,
  salt: 'r42',
  ...o,
})

const dat = (serial: number, o: Partial<DataCandidate> = {}): DataCandidate => ({
  serial,
  channel: 'stable',
  manifest: `vigo-data 1\nserial ${serial}\nend\n`,
  signature: 'MEUCIQ==',
  is_kill: false,
  percent: 100,
  salt: 'd3',
  ...o,
})

describe('the data request', () => {
  it('accepts "data" in formats and have_data_serial', () => {
    const r = parseCarRequest(checkBody({ formats: ['data'], have_data_serial: 3 }))
    expect(r?.action).toBe('update_check')
    if (r?.action === 'update_check') {
      expect(r.haveDataSerial).toBe(3)
      expect(r.report.formats).toEqual(['data'])
    }
  })

  it('an old request parses as before: no data serial', () => {
    const r = parseCarRequest(checkBody({ have_serial: 6 }))
    if (r?.action !== 'update_check') throw new Error('not an update_check')
    expect(r.haveDataSerial).toBeNull()
    expect(r.haveSerial).toBe(6)
    expect(r.report).not.toHaveProperty('formats')
  })

  it('refuses bad values, and still refuses unknown keys', () => {
    expect(parseCarRequest(checkBody({ have_data_serial: -1 }))).toBeNull()
    expect(parseCarRequest(checkBody({ have_data_serial: '3' }))).toBeNull()
    expect(parseCarRequest(checkBody({ have_data_serial: 1.5 }))).toBeNull()
    expect(parseCarRequest(checkBody({ have_data: 3 }))).toBeNull()
    expect(parseCarRequest(checkBody({ formats: ['Data'] }))).toBeNull()
  })
})

describe('which data manifest a car sees', () => {
  it('the newest one whose rollout includes the car', async () => {
    // percent 100 / 0 keep this independent of the bucket of the salt (the bucket vectors are tested with the releases)
    expect((await pickData([dat(5, { percent: 0 }), dat(4)], DEVICE, false))?.serial).toBe(4)
    expect((await pickData([dat(4), dat(5)], DEVICE, false))?.serial).toBe(5)
    expect(await pickData([dat(5, { percent: 0 })], DEVICE, false)).toBeNull()
    expect(await pickData([], DEVICE, false)).toBeNull()
  })

  it('a kill manifest always applies, and a car never reaches anything older than it', async () => {
    expect((await pickData([dat(7, { percent: 0 }), dat(6, { is_kill: true, percent: 0 }), dat(5)], DEVICE, false))?.serial).toBe(
      6
    )
  })

  it('a beta car takes any percent', async () => {
    expect((await pickData([dat(9, { percent: 1, channel: 'beta' }), dat(8)], DEVICE, true))?.serial).toBe(9)
    expect((await pickData([dat(9, { percent: 1, channel: 'beta' }), dat(8)], DEVICE, false))?.serial).toBe(8)
  })
})

describe('update_check with data', () => {
  const dataRow = (list: DataCandidate[], beta = false) => ok({ ok: true, beta, data: list })
  const answers = (data: RpcResult, releases: ReleaseCandidate[] = [rel(9), rel(8)]) => ({
    car_device_public_key: ok(fresh.spki),
    car_update_check: ok({ ok: true, beta: false, releases }),
    car_update_offered: ok(null),
    car_data_candidates: data,
  })

  it('a car that says "data" gets the newest data manifest next to the release', async () => {
    const { rpc, calls } = fakeRpc(answers(dataRow([dat(4), dat(3)])))
    const r = await callJson(checkBody({ formats: ['data'] }), rpc)
    expect(r.status).toBe(200)
    expect(r.body.serial).toBe(9)
    expect(r.body.data).toEqual({
      serial: 4,
      channel: 'stable',
      manifest: 'vigo-data 1\nserial 4\nend\n',
      signature: 'MEUCIQ==',
    })
    expect(calls.find((c) => c.fn === 'car_data_candidates')?.args).toEqual({ p_device_id: DEVICE })
  })

  it('answers same when the car already has that data serial, and none when there is nothing', async () => {
    const same = await callJson(checkBody({ formats: ['data'], have_data_serial: 4 }), fakeRpc(answers(dataRow([dat(4)]))).rpc)
    expect(same.body.data).toEqual({ same: true, serial: 4 })
    const none = await callJson(checkBody({ formats: ['data'] }), fakeRpc(answers(dataRow([]))).rpc)
    expect(none.body.data).toEqual({ none: true })
  })

  it('a withdrawn or expired manifest never arrives: the SQL leaves it out and the Function offers nothing else', async () => {
    const r = await callJson(checkBody({ formats: ['data'] }), fakeRpc(answers(dataRow([]))).rpc)
    expect(r.body.data).toEqual({ none: true })
    expect(r.body.serial).toBe(9)
  })

  it('data also comes with "none" and with "same" for the release', async () => {
    const noRelease = await callJson(
      checkBody({ formats: ['data'] }),
      fakeRpc(answers(dataRow([dat(4)]), [])).rpc
    )
    expect(noRelease.body).toMatchObject({ ok: true, none: true, data: { serial: 4 }, server_time: NOW })
    const sameRelease = await callJson(
      checkBody({ formats: ['data'], have_serial: 9 }),
      fakeRpc(answers(dataRow([dat(4)]))).rpc
    )
    expect(sameRelease.body).toMatchObject({ ok: true, same: true, serial: 9, data: { serial: 4 } })
  })

  it('works with steps: pending stays, data is added', async () => {
    const step = (serial: number, after: number) =>
      rel(serial, { manifest: `vigo-update 1\nserial ${serial}\nafter ${after}\napp com.vigo.carga ${serial} 1 x\nend\n` })
    const r = await callJson(
      checkBody({ formats: ['after', 'data'], applied: 20 }),
      fakeRpc(answers(dataRow([dat(4)]), [step(21, 20), rel(20, { manifest: 'vigo-update 1\nserial 20\nend\n' })])).rpc
    )
    expect(r.body.serial).toBe(21)
    expect(r.body.pending).toBe(1)
    expect(r.body.data).toMatchObject({ serial: 4 })
  })

  it('a data failure never touches the release answer: no "data" key, a log line', async () => {
    for (const bad of [
      { data: null, error: 'boom' },
      ok({ error: 'bad_request' }),
      ok({ ok: true, data: [{}] }),
      ok(null),
    ]) {
      const log: string[] = []
      const r = await callJson(checkBody({ formats: ['data'] }), fakeRpc(answers(bad)).rpc, log)
      expect(r.status).toBe(200)
      expect(r.body.serial).toBe(9)
      expect(r.body).not.toHaveProperty('data')
      expect(log.some((l) => l.includes('no data answer'))).toBe(true)
    }
  })

  it('the release part is the same with and without "data"', async () => {
    const without = await callJson(checkBody(), fakeRpc(answers(dataRow([dat(4)]))).rpc)
    const withData = await callJson(checkBody({ formats: ['data'] }), fakeRpc(answers(dataRow([dat(4)]))).rpc)
    const { data, ...rest } = withData.body
    expect(data).toBeDefined()
    expect(rest).toEqual(without.body)
  })
})

describe('an old car: request, calls and reply unchanged', () => {
  const releases = [rel(9, { percent: 50 }), rel(8)]
  const answers = () => ({
    car_device_public_key: ok(fresh.spki),
    car_update_check: ok({ ok: true, beta: false, releases }),
    car_update_offered: ok(null),
  })

  it('asks the database exactly what it asked before, and the reply has no new key', async () => {
    const { rpc, calls } = fakeRpc(answers())
    const r = await call(checkBody({ have_serial: 6 }), rpc)
    expect(calls.map((c) => c.fn)).toEqual(['car_device_public_key', 'car_update_check', 'car_update_offered'])
    expect(calls[1].args.p_report).toEqual({
      channel: 'stable',
      firmware: 'DFRD_S32O_MPU_V01811',
      installed: { 'com.vigo.carga': 6, 'com.waze': 1061000 },
      phase: 'IDLE',
      last: 'ok',
      serial: null,
    })
    // byte for byte: same keys in the same order as before data manifests
    expect(r.text).toBe(
      JSON.stringify({
        ok: true,
        serial: 8,
        channel: 'stable',
        manifest: 'vigo-update 1\nserial 8\nend\n',
        signature: 'MEUCIQ==',
        download_base: 'https://github.com/o/r/releases/download/r1/',
        server_time: NOW,
      })
    )
  })

  it('a car with another format (steps only) makes no data call either', async () => {
    const { rpc, calls } = fakeRpc(answers())
    const r = await callJson(checkBody({ formats: ['after'], applied: 8 }), rpc)
    expect(calls.some((c) => c.fn === 'car_data_candidates')).toBe(false)
    expect(r.body).not.toHaveProperty('data')
  })

  it('same / none answers stay as before', async () => {
    const { rpc } = fakeRpc(answers())
    expect((await call(checkBody({ have_serial: 8 }), rpc)).text).toBe(
      JSON.stringify({ ok: true, same: true, serial: 8, server_time: NOW })
    )
    const none = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_check: ok({ ok: true, beta: false, releases: [] }),
    })
    expect((await call(checkBody(), none.rpc)).text).toBe(JSON.stringify({ ok: true, none: true, server_time: NOW }))
  })
})

// @vitest-environment node
// car-device: update_check / update_report (specs/car-updates.md) and charge check-in drafts (specs/car-charge-checkins.md).
import { describe, it, expect, beforeAll } from 'vitest'
import {
  handleCarDevice,
  parseCarRequest,
  parseChargeDraft,
  pendingInstalls,
  pickRelease,
  releaseAfter,
  rolloutBucket,
  SIGNATURE_HEADER,
  SIGNING_PREFIX,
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
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
    'verify',
  ])
  fresh = {
    spki: b64(await crypto.subtle.exportKey('spki', pair.publicKey)),
    sign: async (body) =>
      b64(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          pair.privateKey,
          enc(SIGNING_PREFIX + body)
        )
      ),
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
async function call(body: string, rpc: Rpc) {
  const req = new Request('https://example.test/functions/v1/car-device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [SIGNATURE_HEADER]: await fresh.sign(body) },
    body,
  })
  const res = await handleCarDevice(req, { rpc, now: () => NOW })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

// ---- rollout ----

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

describe('rollout bucket', () => {
  it('matches the Java Policy.bucket vectors', async () => {
    // computed with the JDK: sha256(salt + ":" + device), first two bytes mod 100
    expect(await rolloutBucket('r42', DEVICE)).toBe(67)
    expect(await rolloutBucket('salt-7', DEVICE)).toBe(28)
  })

  it('picks the newest release whose rollout includes the car', async () => {
    // bucket 67 for r42: out at 50 %, in at 70 %
    expect((await pickRelease([rel(9, { percent: 50 }), rel(8)], DEVICE, false))?.serial).toBe(8)
    expect((await pickRelease([rel(9, { percent: 70 }), rel(8)], DEVICE, false))?.serial).toBe(9)
    expect(await pickRelease([rel(9, { percent: 0 })], DEVICE, false)).toBeNull()
  })

  it('a kill manifest always applies; a beta car takes any percent', async () => {
    expect((await pickRelease([rel(10, { is_kill: true, percent: 0 }), rel(8)], DEVICE, false))?.serial).toBe(
      10
    )
    expect((await pickRelease([rel(9, { percent: 1, channel: 'beta' }), rel(8)], DEVICE, true))?.serial).toBe(
      9
    )
  })
})

// ---- update_check / update_report ----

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

describe('update_check', () => {
  it('parses the spec body and refuses unknown keys or bad values', () => {
    expect(parseCarRequest(checkBody())?.action).toBe('update_check')
    expect(parseCarRequest(checkBody({ vin: 'X' }))).toBeNull()
    expect(parseCarRequest(checkBody({ phase: 'BOOM' }))).toBeNull()
    expect(parseCarRequest(checkBody({ installed: { 'Not A Package': 1 } }))).toBeNull()
    expect(parseCarRequest(checkBody({ last: 'x'.repeat(301) }))).toBeNull()
  })

  it('accepts the real head unit build id with spaces (car 2026-11-25 was refused)', () => {
    const fw = 'trinket-userdebug 10 QKQ1.210910.001 707 test-keys'
    expect(parseCarRequest(checkBody({ firmware: fw, last: 'installed by cable' }))?.action).toBe('update_check')
    expect(parseCarRequest(checkBody({ firmware: ' leading' }))).toBeNull()
    expect(parseCarRequest(checkBody({ firmware: 'x'.repeat(65) }))).toBeNull()
    expect(parseCarRequest(checkBody({ firmware: 'a\nb' }))).toBeNull()
  })

  it('returns the picked manifest with the GitHub download folder and records the offer', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_check: ok({ ok: true, beta: false, releases: [rel(9, { percent: 50 }), rel(8)] }),
      car_update_offered: ok(null),
    })
    const r = await call(checkBody(), rpc)
    expect(r.status).toBe(200)
    expect(r.body.serial).toBe(8)
    expect(r.body.manifest).toContain('serial 8')
    expect(r.body.download_base).toBe('https://github.com/o/r/releases/download/r1/')
    expect(calls[1].args.p_report).toMatchObject({ phase: 'IDLE', installed: { 'com.vigo.carga': 6 } })
    expect(calls[2]).toEqual({ fn: 'car_update_offered', args: { p_device_id: DEVICE, p_serial: 8 } })
  })

  it('answers same / none without the manifest', async () => {
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_check: ok({ ok: true, beta: false, releases: [rel(8)] }),
      car_update_offered: ok(null),
    })
    expect((await call(checkBody({ have_serial: 8 }), rpc)).body).toEqual({
      ok: true,
      same: true,
      serial: 8,
      server_time: NOW,
    })
    const none = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_check: ok({ ok: true, beta: false, releases: [] }),
    })
    expect((await call(checkBody(), none.rpc)).body).toEqual({ ok: true, none: true, server_time: NOW })
  })

  it('maps guard refusals and malformed rows', async () => {
    const g = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_check: ok({ error: 'rate_limited' }),
    })
    expect((await call(checkBody(), g.rpc)).status).toBe(429)
    const m = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_check: ok({ ok: true, releases: [{}] }),
    })
    expect((await call(checkBody(), m.rpc)).status).toBe(500)
  })
})

describe('update_report', () => {
  const body = (o: Record<string, unknown> = {}) =>
    JSON.stringify({
      v: 1,
      action: 'update_report',
      device_id: DEVICE,
      ts: NOW,
      serial: 9,
      phase: 'ROLLING_BACK',
      last: 'ROLLBACK crash loop',
      ...o,
    })

  it('stores through car_update_report', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_report: ok({ ok: true }),
    })
    const r = await call(body(), rpc)
    expect(r.body).toEqual({ ok: true, server_time: NOW })
    expect(calls[1].args).toEqual({
      p_device_id: DEVICE,
      p_ts: NOW,
      p_serial: 9,
      p_phase: 'ROLLING_BACK',
      p_last: 'ROLLBACK crash loop',
    })
  })

  it('needs a known phase', () => {
    expect(parseCarRequest(body({ phase: undefined }))).toBeNull()
    expect(parseCarRequest(body({ phase: 'DONE' }))).toBeNull()
  })
})

// ---- steps (specs/car-updates-incremental.md) ----

const apps = (list: Record<string, number>) =>
  Object.entries(list)
    .map(([p, v]) => `app ${p} ${v} ${v} app/X\n`)
    .join('')
const full = (serial: number, a: Record<string, number> = {}, o: Partial<ReleaseCandidate> = {}) =>
  rel(serial, { manifest: `vigo-update 1\nserial ${serial}\n${apps(a)}end\n`, ...o })
const step = (serial: number, after: number, a: Record<string, number> = {}, o: Partial<ReleaseCandidate> = {}) =>
  rel(serial, { manifest: `vigo-update 1\nserial ${serial}\nafter ${after}\n${apps(a)}end\n`, ...o })
const C = 'com.vigo.carga'
const serialOf = async (c: ReleaseCandidate[], applied: number | null, beta = false) =>
  (await pickRelease(c, DEVICE, beta, applied))?.serial ?? null

describe('steps: which release a car sees', () => {
  // the plan's example: r20 full, r21 after 20, r22 after 21, r23 full
  const chain = [step(22, 21, { [C]: 53 }), step(21, 20, { [C]: 52 }), full(20, { [C]: 51 })]
  const closed = [full(23, { [C]: 54 }), ...chain]

  it('reads "after" from the signed text', () => {
    expect(releaseAfter(chain[0])).toBe(21)
    expect(releaseAfter(chain[2])).toBeNull()
    // malformed or repeated: a step nobody satisfies, never a full release
    expect(releaseAfter({ manifest: 'vigo-update 1\nafter x\nend\n' })).toBe(Infinity)
    expect(releaseAfter({ manifest: 'vigo-update 1\nafter 1\nafter 2\nend\n' })).toBe(Infinity)
  })

  it('a car from before steps never sees one: the newest fully contained release', async () => {
    expect(await serialOf(chain, null)).toBe(20)
    expect(await serialOf(chain, null, true)).toBe(20)
    expect(await serialOf(closed, null)).toBe(23)
    expect(await serialOf([step(21, 20)], null)).toBeNull()
  })

  it('the newest fully contained release first, then one step at a time', async () => {
    expect(await serialOf(chain, 19)).toBe(20)
    expect(await serialOf(chain, 20)).toBe(21)
    expect(await serialOf(chain, 21)).toBe(22)
    expect(await serialOf(closed, 19)).toBe(23)
    expect(await serialOf(closed, 20)).toBe(23) // a full release replaces the steps before it
    expect(await serialOf([step(24, 23), ...closed], 23)).toBe(24)
    expect(await serialOf([step(24, 23), ...closed], 19)).toBe(23)
  })

  it('the oldest step the car satisfies, never one it does not', async () => {
    // r22 comes after r21: a car at 20 gets r21; one that cannot take r21 (outside its rollout) gets nothing newer
    const limited = [chain[0], step(21, 20, { [C]: 52 }, { percent: 0 }), chain[2]]
    expect(await serialOf(limited, 20)).toBe(20)
    expect(await serialOf(limited, 20, true)).toBe(21) // beta: any percent
    // two steps satisfied by numbers: the older one first
    expect(await serialOf([step(24, 20), step(21, 20), full(20)], 20)).toBe(21)
    expect(await serialOf([step(24, 20), step(21, 20), full(20)], 21)).toBe(24)
  })

  it('a full release outside the rollout does not hide the steps', async () => {
    const c = [full(23, {}, { percent: 0 }), ...chain]
    expect(await serialOf(c, 20)).toBe(21)
    expect(await serialOf(c, 20, true)).toBe(23)
  })

  it('with nothing newer: the newest fully contained one, as before (the car reads it as "same" or older)', async () => {
    expect(await serialOf(chain, 22)).toBe(20)
    expect(await serialOf(closed, 23)).toBe(23)
    expect(await serialOf([step(21, 20)], 22)).toBeNull()
  })

  it('the kill switch wins over everything before it', async () => {
    const kill = rel(25, { is_kill: true, percent: 0 })
    expect(await serialOf([kill, ...closed], 19)).toBe(25) // nothing older than the kill, full releases included
    expect(await serialOf([kill, ...closed], 19, true)).toBe(25)
    expect(await serialOf([kill, ...closed], null)).toBe(25)
    // published after the kill: offered again
    expect(await serialOf([step(26, 23), kill, ...closed], 23)).toBe(26)
    expect(await serialOf([step(26, 23), kill, ...closed], 19)).toBe(25)
    expect(await serialOf([full(26), kill, ...closed], 19)).toBe(26)
    // a car that applied something newer than the kill is past it
    expect(await serialOf([step(26, 23), kill, ...closed], 26)).toBe(23)
  })

  it('counts the installs left, only the releases that bring something to this car', async () => {
    const count = (c: ReleaseCandidate[], applied: number, installed: Record<string, number>) =>
      pendingInstalls(c, DEVICE, false, applied, installed)
    expect(await count(chain, 20, { [C]: 51 })).toBe(2)
    expect(await count(chain, 21, { [C]: 52 })).toBe(1)
    expect(await count(chain, 22, { [C]: 53 })).toBe(0)
    expect(await count(chain, 19, { [C]: 50 })).toBe(3)
    expect(await count(chain, 19, { [C]: 51 })).toBe(2) // r20 brings nothing: it is only recorded
    expect(await count(chain, 20, { [C]: 53 })).toBe(0)
    expect(await count(closed, 19, { [C]: 50 })).toBe(1)
  })
})

describe('update_check with steps', () => {
  const releases = [step(22, 21, { [C]: 8 }), step(21, 20, { [C]: 7 }), full(20, { [C]: 6 })]
  const rpcFor = () =>
    fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_check: ok({ ok: true, beta: false, releases }),
      car_update_offered: ok(null),
    })

  it('accepts applied and formats and passes them on', async () => {
    const { rpc, calls } = rpcFor()
    const r = await call(checkBody({ applied: 20, formats: ['after'], have_serial: 20 }), rpc)
    expect(r.status).toBe(200)
    expect(r.body.serial).toBe(21)
    expect(r.body.pending).toBe(2)
    expect(calls[1].args.p_report).toMatchObject({ applied: 20, formats: ['after'] })
  })

  it("today's car: same report as before, no step, no pending", async () => {
    const { rpc, calls } = rpcFor()
    const r = await call(checkBody({ have_serial: 6 }), rpc)
    expect(r.body.serial).toBe(20)
    expect(r.body).not.toHaveProperty('pending')
    expect(calls[1].args.p_report).not.toHaveProperty('applied')
    expect(calls[1].args.p_report).not.toHaveProperty('formats')
  })

  it.each([
    ['formats without applied', { formats: ['after'] }],
    ['applied without formats', { applied: 20 }],
    ['another format only', { applied: 20, formats: ['later'] }],
  ])('offers no step for %s', async (_n, extra) => {
    const r = await call(checkBody(extra), rpcFor().rpc)
    expect(r.body.serial).toBe(20)
    expect(r.body).not.toHaveProperty('pending')
  })

  it('answers same when nothing is newer than what the car applied', async () => {
    const { rpc } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_update_check: ok({ ok: true, beta: false, releases: [full(20)] }),
      car_update_offered: ok(null),
    })
    expect((await call(checkBody({ applied: 20, have_serial: 20, formats: ['after'] }), rpc)).body).toEqual({
      ok: true,
      same: true,
      serial: 20,
      server_time: NOW,
    })
  })

  it('works on a database from before 0088: rows without after_serial, steps told by the text', async () => {
    expect(releases[0]).not.toHaveProperty('after_serial')
    expect((await call(checkBody(), rpcFor().rpc)).body.serial).toBe(20)
  })

  it('refuses bad values', () => {
    expect(parseCarRequest(checkBody({ applied: -1 }))).toBeNull()
    expect(parseCarRequest(checkBody({ applied: '20' }))).toBeNull()
    expect(parseCarRequest(checkBody({ formats: 'after' }))).toBeNull()
    expect(parseCarRequest(checkBody({ formats: ['After'] }))).toBeNull()
    expect(parseCarRequest(checkBody({ formats: Array(9).fill('after') }))).toBeNull()
    expect(parseCarRequest(checkBody({ formats: ['after', 'later'], applied: 0 }))?.action).toBe('update_check')
  })
})

// ---- charge check-in drafts ----

const CHARGE = {
  kind: 'charge',
  client_id: '3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9',
  started_at: NOW - 3600_000,
  ended_at: NOW - 600_000,
  status: 'funciono',
  lat: -34.0943,
  lon: -56.2138,
  energy_kwh: 28.4,
  max_kw: 42.5,
  avg_kw: 36.1,
  charging_min: 47,
  start_soc: 22,
  end_soc: 80,
  end_reason: 'limite',
}
const chargeBody = (draft: unknown) =>
  JSON.stringify({ v: 1, action: 'trip_draft', device_id: DEVICE, ts: NOW, draft })

describe('charge drafts (trip_draft, kind "charge")', () => {
  it('parses a full and a minimal "falló" draft', () => {
    expect(parseChargeDraft(CHARGE)?.max_kw).toBe(42.5)
    expect(
      parseChargeDraft({
        kind: 'charge',
        client_id: CHARGE.client_id,
        started_at: 1,
        ended_at: 2,
        status: 'fallo',
        lat: 0,
        lon: 0,
      })
    ).not.toBeNull()
  })

  it.each([
    ['an extra key', { ...CHARGE, vin: 'x' }],
    ['no location', { ...CHARGE, lat: undefined }],
    ['an unknown status', { ...CHARGE, status: 'ocupado' }],
    ['a fractional charging_min', { ...CHARGE, charging_min: 4.5 }],
    ['kW over 400', { ...CHARGE, max_kw: 401 }],
    ['an unknown end reason', { ...CHARGE, end_reason: 'boom' }],
    ['another kind', { ...CHARGE, kind: 'service' }],
  ])('refuses %s', (_n, d) => {
    expect(parseChargeDraft(JSON.parse(JSON.stringify(d)))).toBeNull()
    expect(parseCarRequest(chargeBody(d))).toBeNull()
  })

  it('routes to car_submit_charge_draft and returns stored', async () => {
    const { rpc, calls } = fakeRpc({
      car_device_public_key: ok(fresh.spki),
      car_submit_charge_draft: ok({ ok: true, stored: false }),
    })
    const r = await call(chargeBody(CHARGE), rpc)
    expect(r.body).toEqual({ ok: true, stored: false, server_time: NOW })
    expect(calls[1].fn).toBe('car_submit_charge_draft')
    expect((calls[1].args.p_draft as Record<string, unknown>).lat).toBe(-34.0943)
  })
})

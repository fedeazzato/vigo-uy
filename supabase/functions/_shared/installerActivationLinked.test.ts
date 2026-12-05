// @vitest-environment node
// specs/installer-activation.md, the one-click re-issue (issue #159): the action `issue_linked` takes no request code; the car is the one a
// linked screen of the caller's own vehicle reported, which the DATABASE hands back from the first step. Everything else is the same function:
// the same rules in the same order, the same signing, the same audit step. A fake database stands in for migration 0097 (the SQL itself is
// tested against a real Postgres, scripts/db-checks/installer_activation_car_code.mjs).
import { describe, it, expect, beforeAll } from 'vitest'
import {
  ERROR_MESSAGE,
  ERROR_STATUS,
  activationConfig,
  base32Decode,
  handleInstallerActivation,
  signedBytes,
  toHex,
  type ActivationConfig,
  type ActivationDeps,
} from './installerActivation'

const USER = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'
const NOW = Date.parse('2026-12-05T12:00:00Z')
const TAG = 2712847316
const KEY_ID = 7
const CAR = '0e2b29c59811810e9611' // the made-up car TESTCAR0001
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))

let config: ActivationConfig
let publicKey: CryptoKey
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  publicKey = pair.publicKey
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  const c = await activationConfig((n) => ({ ACTIVATION_SIGNING_KEY: toBase64(pkcs8), ACTIVATION_KEY_ID: String(KEY_ID) })[n])
  if (!c) throw new Error('test config')
  config = c
})

interface Call {
  fn: string
  args: Record<string, unknown>
}
function setup(begin: unknown, record: unknown = { ok: true, max_cars: 1, cars_used: 1 }) {
  const calls: Call[] = []
  const logs: string[] = []
  const deps: ActivationDeps = {
    rpc: (fn, args) => {
      calls.push({ fn, args })
      return Promise.resolve({ data: fn === 'installer_activation_begin' ? begin : record, error: null })
    },
    userId: (jwt) => Promise.resolve(jwt === 'good-token' ? USER : null),
    now: () => NOW,
    log: (m) => logs.push(m),
    config,
  }
  return { deps, calls, logs }
}
const req = (body: unknown) =>
  new Request('https://example.test/functions/v1/installer-activation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer good-token' },
    body: JSON.stringify(body),
  })
const OK_BEGIN = { ok: true, account_tag: TAG, validity_days: 14, max_cars: 1, cars_used: 0, known_car: false, car_hash: CAR }
const LINKED = { v: 1, action: 'issue_linked' }
const json = async (r: Response) => (await r.json()) as Record<string, unknown>

describe('issue_linked', () => {
  it('asks the database for the linked car, signs a code for exactly that car and records it', async () => {
    const { deps, calls } = setup(OK_BEGIN)
    const res = await handleInstallerActivation(req(LINKED), deps)
    expect(res.status).toBe(200)
    const body = await json(res)
    expect(body).toMatchObject({ ok: true, issued: '2026-12-05', expires: '2026-12-19', days: 14, cars_used: 1, max_cars: 1 })
    expect(calls.map((c) => c.fn)).toEqual(['installer_activation_begin', 'installer_activation_record'])
    expect(calls[0].args).toEqual({ p_user: USER, p_car_hash: '', p_parse_error: null, p_linked: true })
    expect(calls[1].args).toMatchObject({ p_user: USER, p_car_hash: CAR, p_key_id: KEY_ID })
    // the code names that car, and its signature verifies
    const bytes = base32Decode((body.install_code as string).replace(/-/g, '')) as Uint8Array
    expect(bytes.length).toBe(85)
    expect(toHex(bytes.subarray(3, 13))).toBe(CAR)
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      bytes.subarray(21) as BufferSource,
      signedBytes(bytes.subarray(0, 21)) as BufferSource
    )
    expect(ok).toBe(true)
  })

  it('a pasted code keeps exactly the three arguments it always had (no p_linked)', async () => {
    const { deps, calls } = setup(OK_BEGIN)
    await handleInstallerActivation(req({ v: 1, action: 'issue', request_code: 'BYVS-TRMY-CGAQ-5FQR-AH6A' }), deps)
    expect(Object.keys(calls[0].args).sort()).toEqual(['p_car_hash', 'p_parse_error', 'p_user'])
  })

  it('with no linked car it answers no_linked_car (409, its plain text) and signs and records nothing', async () => {
    const { deps, calls } = setup({ ok: false, error: 'no_linked_car' })
    const res = await handleInstallerActivation(req(LINKED), deps)
    expect(res.status).toBe(409)
    expect(await json(res)).toEqual({ ok: false, error: 'no_linked_car', message: ERROR_MESSAGE.no_linked_car })
    expect(ERROR_STATUS.no_linked_car).toBe(409)
    expect(ERROR_MESSAGE.no_linked_car).toContain('código de pedido del instalador')
    expect(calls.map((c) => c.fn)).toEqual(['installer_activation_begin'])
  })

  it.each([
    ['not_allowed', 403],
    ['revoked', 403],
    ['rate_limited', 429],
  ])('the rules come first and are the same: %s', async (error, status) => {
    const { deps, calls } = setup({ ok: false, error })
    const res = await handleInstallerActivation(req(LINKED), deps)
    expect(res.status).toBe(status)
    expect((await json(res)).error).toBe(error)
    expect(calls).toHaveLength(1)
  })

  it('the distinct-car limit holds: a linked car over the limit is car_limit with the account\'s number', async () => {
    const { deps } = setup({ ok: false, error: 'car_limit', max_cars: 2 })
    const res = await handleInstallerActivation(req(LINKED), deps)
    expect(res.status).toBe(409)
    expect((await json(res)).message).toBe(ERROR_MESSAGE.car_limit.replace('{n}', '2'))
  })

  it('the same car again is the same car: the answer counts it once', async () => {
    const { deps } = setup({ ...OK_BEGIN, cars_used: 1, known_car: true }, { ok: true, max_cars: 1, cars_used: 1 })
    expect(await json(await handleInstallerActivation(req(LINKED), deps))).toMatchObject({ ok: true, cars_used: 1, max_cars: 1 })
  })

  it('a begin answer without a usable car is a server error, never a code', async () => {
    for (const bad of [{ ...OK_BEGIN, car_hash: undefined }, { ...OK_BEGIN, car_hash: 'zz' }, { ...OK_BEGIN, car_hash: CAR.toUpperCase() }, { ...OK_BEGIN, car_hash: 5 }]) {
      const { deps, calls, logs } = setup(bad)
      const res = await handleInstallerActivation(req(LINKED), deps)
      expect(res.status).toBe(500)
      expect((await json(res)).error).toBe('server')
      expect(calls).toHaveLength(1)
      expect(logs.join('\n')).not.toContain(CAR)
    }
  })

  it('a request code beside issue_linked is not understood: bad_request, and the car is not taken from it', async () => {
    const { deps, calls } = setup({ ok: false, error: 'bad_request' })
    const res = await handleInstallerActivation(req({ ...LINKED, request_code: 'BYVS-TRMY-CGAQ-5FQR-AH6A' }), deps)
    expect(res.status).toBe(400)
    expect(calls[0].args).toEqual({ p_user: USER, p_car_hash: '', p_parse_error: 'bad_request' })
  })

  it('needs a signed-in account, like every action', async () => {
    const { deps, calls } = setup(OK_BEGIN)
    const res = await handleInstallerActivation(
      new Request('https://example.test/x', { method: 'POST', headers: { Authorization: 'Bearer anon-key' }, body: JSON.stringify(LINKED) }),
      deps
    )
    expect(res.status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it('never logs the car, a hash or a code', async () => {
    const { deps, logs } = setup(null)
    await handleInstallerActivation(req(LINKED), deps)
    expect(logs.length).toBeGreaterThan(0)
    expect(logs.join('\n')).not.toMatch(/[0-9a-f]{20}|[A-Z2-7]{4}-[A-Z2-7]{4}/)
  })
})

// specs/installer-activation.md test plan: the client library. The account's own status, the answers of the function (every error with
// its Spanish text), the request code checked on this device with the contract's vectors, and the moderators' wrappers.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import vectors from '../../supabase/functions/_shared/fixtures/activationVectors.json'

const rpc = vi.fn()
const invoke = vi.fn()
vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: (...a: unknown[]): unknown => rpc(...a) as unknown,
    functions: { invoke: (...a: unknown[]): unknown => invoke(...a) as unknown },
  },
}))

import {
  addActivationAccount,
  carsLine,
  checkRequestCode,
  dateInWords,
  fetchActivationAccounts,
  fetchActivationIssues,
  fetchMyActivation,
  issuedMessage,
  parseActivationAccounts,
  parseActivationIssues,
  parseIssueAnswer,
  parseMyActivation,
  removeActivationCar,
  requestInstallCode,
  setActivationLimits,
  setActivationRevoked,
  shortHash,
} from './installerActivation'
import { ERROR_MESSAGE } from '../../supabase/functions/_shared/installerActivation'

const CODE = 'AEAA-ADRL-FHCZ-QEMB-B2LB-DINS-YPKF-COCR-I35U-76JY-IGOM-ZBEZ-6MKV-AMW5-X24L-32LM-ZMCL-UJL3-I2X7-7OUD-SWVE-TJDV-LGZT-OKNE-MMSY-F4YV-Z7SN-MNPG-3QLM-GHZU-K3GE-Y6AM-T4BJ-BDQZ'
const REQUEST = vectors.car_ids[0].request_code as string

beforeEach(() => {
  rpc.mockReset()
  invoke.mockReset()
})

describe('words', () => {
  it('writes a UTC date as «19 de diciembre»', () => {
    expect(dateInWords('2026-12-19')).toBe('19 de diciembre')
    expect(dateInWords('2027-01-01')).toBe('1 de enero')
    expect(dateInWords('nope')).toBe('nope')
  })

  it('says the contract sentence for a fresh code', () => {
    expect(issuedMessage('2026-12-19')).toBe(
      'Este es tu código de instalación para ese auto. Podés usarlo para activarlo hasta el 19 de diciembre. Pegalo en el instalador.'
    )
  })

  it('says how many cars are left', () => {
    expect(carsLine(0, 1)).toBe('Autos habilitados: 0 de 1. Podés sumar 1 auto más.')
    expect(carsLine(1, 3)).toBe('Autos habilitados: 1 de 3. Podés sumar 2 autos más.')
    expect(carsLine(2, 2)).toBe('Autos habilitados: 2 de 2. No podés sumar otro auto, pero sí pedir un código nuevo para los que ya tenés.')
    expect(carsLine(3, 2)).toContain('No podés sumar otro auto')
  })
})

describe('my status', () => {
  it('parses the three shapes and refuses the rest', () => {
    expect(parseMyActivation({ allowed: false })).toEqual({ allowed: false })
    expect(parseMyActivation({ allowed: true, revoked: false, max_cars: 2, cars_used: 1, validity_days: 14 })).toEqual({
      allowed: true,
      revoked: false,
      maxCars: 2,
      carsUsed: 1,
      validityDays: 14,
    })
    expect(parseMyActivation({ allowed: true, revoked: true, max_cars: 1, cars_used: 0, validity_days: 14 })).toMatchObject({ revoked: true })
    for (const bad of [null, [], 'x', { allowed: 'yes' }, { allowed: true }, { allowed: true, revoked: 'no', max_cars: 1, cars_used: 0, validity_days: 14 }, { allowed: true, revoked: false, max_cars: -1, cars_used: 0, validity_days: 14 }]) {
      expect(parseMyActivation(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  it('reads it with the rpc, and any error (migration not applied yet) is null', async () => {
    rpc.mockResolvedValueOnce({ data: { allowed: false }, error: null })
    expect(await fetchMyActivation()).toEqual({ allowed: false })
    expect(rpc).toHaveBeenCalledWith('my_installer_activation')
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } })
    expect(await fetchMyActivation()).toBeNull()
    rpc.mockRejectedValueOnce(new Error('offline'))
    expect(await fetchMyActivation()).toBeNull()
  })
})

describe('the request code, checked on this device', () => {
  it('lets a good code through, in any case and spacing, and stops a typo with the server texts', async () => {
    expect(await checkRequestCode(REQUEST)).toBeNull()
    expect(await checkRequestCode(' byvs trmy cgaq 5fqr ah6a ')).toBeNull()
    expect(await checkRequestCode('AYVS-TRMY-CGAQ-5FQR-AH6A')).toEqual({ ok: false, error: 'bad_check', message: ERROR_MESSAGE.bad_check })
    expect(await checkRequestCode('ABCD-EFGH')).toEqual({ ok: false, error: 'bad_request', message: ERROR_MESSAGE.bad_request })
    expect(await checkRequestCode('   ')).toMatchObject({ ok: false, error: 'bad_request' })
  })

  it('agrees with every request code of the contract vectors', async () => {
    for (const r of vectors.request_codes) {
      const result = await checkRequestCode(r.text)
      const verdict = result === null ? 'ok' : result.ok ? 'ok' : result.error === 'bad_check' ? 'check' : 'format'
      expect(verdict, r.text).toBe(r.expect === '' ? 'format' : r.expect)
    }
  })
})

describe('the function answer', () => {
  it('reads a code', () => {
    expect(parseIssueAnswer({ ok: true, install_code: CODE, issued: '2026-12-05', expires: '2026-12-19', days: 14, cars_used: 1, max_cars: 2 })).toEqual({
      ok: true,
      code: CODE,
      issued: '2026-12-05',
      expires: '2026-12-19',
      days: 14,
      carsUsed: 1,
      maxCars: 2,
    })
    expect(parseIssueAnswer({ ok: true, install_code: CODE, issued: '2026-12-05', expires: '2026-12-19', days: 14 })).toMatchObject({ carsUsed: null, maxCars: null })
  })

  it('shows the server text of every error code and falls back to the generic one for anything else', () => {
    for (const error of ['bad_request', 'bad_check', 'unauthorized', 'not_allowed', 'revoked', 'car_limit', 'rate_limited', 'server'] as const) {
      expect(parseIssueAnswer({ ok: false, error, message: `texto de ${error}` })).toEqual({ ok: false, error, message: `texto de ${error}` })
      expect(parseIssueAnswer({ ok: false, error })).toMatchObject({ ok: false, error, message: ERROR_MESSAGE[error] })
    }
    for (const bad of [null, 'x', [], { ok: false, error: 'weird' }, { ok: true }, { ok: true, install_code: 'short', issued: '2026-12-05', expires: '2026-12-19', days: 14 }, { ok: true, install_code: CODE, issued: '2026-12-05', expires: 'soon', days: 14 }]) {
      expect(parseIssueAnswer(bad), JSON.stringify(bad)).toEqual({ ok: false, error: 'server', message: ERROR_MESSAGE.server })
    }
  })
})

describe('requestInstallCode', () => {
  it('calls the function with the contract body', async () => {
    invoke.mockResolvedValue({ data: { ok: true, install_code: CODE, issued: '2026-12-05', expires: '2026-12-19', days: 14 }, error: null })
    const result = await requestInstallCode(REQUEST)
    expect(result.ok).toBe(true)
    expect(invoke).toHaveBeenCalledWith('installer-activation', { method: 'POST', body: { v: 1, action: 'issue', request_code: REQUEST } })
  })

  it('reads the body of a refusal (the error carries the Response)', async () => {
    const response = new Response(JSON.stringify({ ok: false, error: 'car_limit', message: 'Tu cuenta ya tiene el máximo de autos habilitados (1). Si necesitás otro, escribinos.' }), { status: 409 })
    invoke.mockResolvedValue({ data: null, error: { name: 'FunctionsHttpError', context: response } })
    expect(await requestInstallCode(REQUEST)).toEqual({ ok: false, error: 'car_limit', message: 'Tu cuenta ya tiene el máximo de autos habilitados (1). Si necesitás otro, escribinos.' })
  })

  it('says «no pudimos generar el código» for a body that is not the contract (a function that is not deployed)', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response('not json', { status: 404 }) } })
    expect(await requestInstallCode(REQUEST)).toEqual({ ok: false, error: 'server', message: ERROR_MESSAGE.server })
  })

  it('says the connection is the problem when the call never got an answer', async () => {
    invoke.mockResolvedValue({ data: null, error: { name: 'FunctionsFetchError' } })
    expect(await requestInstallCode(REQUEST)).toMatchObject({ ok: false, error: 'network' })
    invoke.mockRejectedValue(new Error('boom'))
    expect(await requestInstallCode(REQUEST)).toMatchObject({ ok: false, error: 'network' })
  })
})

describe('moderators', () => {
  const account = {
    user_id: 'u1',
    email: 't1@example.com',
    display_name: 'T',
    account_tag: 2712847316,
    max_cars: 2,
    validity_days: 14,
    daily_limit: 10,
    revoked_at: null,
    created_at: '2026-12-05T10:00:00Z',
    note: 'prueba',
    requests_24h: 3,
    cars: [{ car_hash: '0e2b29c59811810e9611', first_issued_at: 'a', last_issued_at: 'b', issue_count: 2, shared: true }, { nope: true }],
  }

  it('parses accounts with their cars and skips what is not an account', () => {
    const rows = parseActivationAccounts([account, { user_id: 5 }, null])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ userId: 'u1', email: 't1@example.com', accountTag: 2712847316, maxCars: 2, requests24h: 3, note: 'prueba' })
    expect(rows[0].cars).toEqual([{ carHash: '0e2b29c59811810e9611', firstIssuedAt: 'a', lastIssuedAt: 'b', issueCount: 2, shared: true }])
    expect(parseActivationAccounts(null)).toEqual([])
  })

  it('parses issued codes and skips what is not one', () => {
    const rows = parseActivationIssues([
      { id: 4, user_id: 'u1', email: 'x@example.com', account_tag: 7, car_hash: 'aa', key_id: 1, code_ref: 'deadbeef', issued: '2026-12-05', expires: '2026-12-19', active: true, created_at: 'now' },
      { id: 'x' },
    ])
    expect(rows).toEqual([{ id: 4, userId: 'u1', email: 'x@example.com', accountTag: 7, carHash: 'aa', keyId: 1, codeRef: 'deadbeef', issued: '2026-12-05', expires: '2026-12-19', active: true, createdAt: 'now' }])
    expect(shortHash('0e2b29c59811810e9611')).toBe('0e2b29c5')
  })

  it('reads the list; a missing function (migration 0096 not applied) is «missing», not an error', async () => {
    rpc.mockResolvedValueOnce({ data: [account], error: null })
    expect(await fetchActivationAccounts()).toMatchObject({ error: null, missing: false })
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'x' } })
    expect(await fetchActivationAccounts()).toEqual({ rows: [], error: null, missing: true })
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'No autorizado.' } })
    const r = await fetchActivationAccounts()
    expect(r.error).toBeTruthy()
    expect(r.missing).toBe(false)
  })

  it('sends the filters of the issues search', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await fetchActivationIssues({ codeRef: 'deadbeef', accountTag: 7 })
    expect(rpc).toHaveBeenCalledWith('admin_installer_activation_issues', { p_user: undefined, p_code_ref: 'deadbeef', p_car_hash: undefined, p_account_tag: 7, p_limit: 100 })
  })

  it('calls each management function with its arguments and returns the error text, or null', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    expect(await addActivationAccount('t@example.com', ' una nota ')).toBeNull()
    expect(rpc).toHaveBeenLastCalledWith('admin_installer_activation_add', { p_email: 't@example.com', p_note: 'una nota' })
    await addActivationAccount('t@example.com', '  ')
    expect(rpc).toHaveBeenLastCalledWith('admin_installer_activation_add', { p_email: 't@example.com', p_note: undefined })
    expect(await setActivationRevoked('u1', true)).toBeNull()
    expect(rpc).toHaveBeenLastCalledWith('admin_installer_activation_set_revoked', { p_user: 'u1', p_revoked: true })
    expect(await setActivationLimits('u1', { maxCars: 3, validityDays: 30, dailyLimit: 5 })).toBeNull()
    expect(rpc).toHaveBeenLastCalledWith('admin_installer_activation_set_limits', { p_user: 'u1', p_max_cars: 3, p_validity_days: 30, p_daily_limit: 5 })
    expect(await removeActivationCar('u1', 'aa')).toBeNull()
    expect(rpc).toHaveBeenLastCalledWith('admin_installer_activation_remove_car', { p_user: 'u1', p_car_hash: 'aa' })
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'esa cuenta ya está en la lista' } })
    expect(await addActivationAccount('t@example.com', '')).toBe('esa cuenta ya está en la lista')
  })
})

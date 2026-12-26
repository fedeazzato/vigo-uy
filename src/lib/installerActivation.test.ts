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
  agoInWords,
  carStatusLabel,
  carsLine,
  checkRequestCode,
  dateInWords,
  fetchActivationAccounts,
  fetchActivationFlags,
  fetchActivationIssues,
  dayInWords,
  fetchMyActivation,
  issuedMessage,
  licensesLine,
  releasedLabel,
  releasedLines,
  linkConsentMessage,
  parseActivationAccounts,
  parseActivationFlags,
  parseActivationIssues,
  parseIssueAnswer,
  parseLinkConsent,
  parseMyActivation,
  recordLinkConsent,
  removeActivationCar,
  requestInstallCode,
  requestLinkedInstallCode,
  setActivationFlagReviewed,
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
    expect(dateInWords('2040-12-31', true)).toBe('31 de diciembre de 2040')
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
      cars: [],
      linkedCar: null,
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

describe('the consent to connect the screen (0103)', () => {
  it('calls installer_link_consent with the request code and the choice', async () => {
    rpc.mockResolvedValue({ data: { ok: true, consent: true, expires_at: '2026-12-16T10:30:00+00:00' }, error: null })
    expect(await recordLinkConsent(REQUEST, true)).toEqual({ kind: 'on', until: '2026-12-16T10:30:00+00:00' })
    expect(rpc).toHaveBeenCalledWith('installer_link_consent', { p_request: REQUEST, p_consent: true })
    rpc.mockResolvedValue({ data: { ok: true, consent: false }, error: null })
    expect(await recordLinkConsent(REQUEST, false)).toEqual({ kind: 'off' })
  })

  it('reads every refusal, and anything else (0103 not applied, offline) as an error', async () => {
    for (const reason of ['no_vehicle', 'view_only', 'linked', 'no_activation', 'bad_code']) {
      expect(parseLinkConsent({ ok: false, reason })).toEqual({ kind: reason })
    }
    expect(parseLinkConsent({ ok: false, reason: 'something new' })).toEqual({ kind: 'error' })
    expect(parseLinkConsent(null)).toEqual({ kind: 'error' })
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'not found' } })
    expect(await recordLinkConsent(REQUEST, true)).toEqual({ kind: 'error' })
    rpc.mockRejectedValue(new Error('boom'))
    expect(await recordLinkConsent(REQUEST, true)).toEqual({ kind: 'error' })
  })

  it('words: the end of the window, and nothing when the box was unticked', () => {
    expect(linkConsentMessage({ kind: 'on', until: '2026-12-16T13:30:00Z' })).toMatch(
      /^La pantalla del auto se va a conectar sola a tu Vigo la primera vez que tenga internet, hasta el 16 de diciembre a las \d\d:30\./
    )
    expect(linkConsentMessage({ kind: 'on', until: null })).toMatch(/^La pantalla del auto se va a conectar sola/)
    expect(linkConsentMessage({ kind: 'off' })).toBeNull()
    expect(linkConsentMessage({ kind: 'no_activation' })).toMatch(/^No pudimos guardar el permiso/)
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
    expect(rows[0].cars).toEqual([{ carHash: '0e2b29c59811810e9611', firstIssuedAt: 'a', lastIssuedAt: 'b', issueCount: 2, shared: true, status: 'not_seen', lastSeenAt: null, otherAccount: false, releasedAt: null, freesAt: null, freed: false }])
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

// The car's own report of its request code (migration 0097, issue #159): status of the cars, the linked car, the one-click re-issue.
describe('my status with the cars and the linked car', () => {
  const base = { allowed: true, revoked: false, max_cars: 2, cars_used: 1, validity_days: 14 }

  it('reads the status of each car and the linked car', () => {
    const parsed = parseMyActivation({
      ...base,
      cars: [
        { status: 'linked', last_seen_at: '2026-12-05T10:00:00Z', last_issued_at: '2026-12-01T10:00:00Z' },
        { status: 'not_seen', last_seen_at: null, last_issued_at: '2026-12-02T10:00:00Z' },
      ],
      linked_car: { known: true, last_seen_at: '2026-12-05T10:00:00Z' },
    })
    expect(parsed).toMatchObject({
      allowed: true,
      cars: [
        { status: 'linked', lastSeenAt: '2026-12-05T10:00:00Z', lastIssuedAt: '2026-12-01T10:00:00Z' },
        { status: 'not_seen', lastSeenAt: null },
      ],
      linkedCar: { known: true, lastSeenAt: '2026-12-05T10:00:00Z' },
    })
  })

  it('skips a car whose status is not one it knows (a tester never gets another account\'s status)', () => {
    const parsed = parseMyActivation({ ...base, cars: [{ status: 'other_account' }, { status: 'linked', last_issued_at: 'x' }, 7, null] })
    expect(parsed && parsed.allowed ? parsed.cars.map((c) => c.status) : null).toEqual(['linked'])
  })

  it('before the migration there is nothing: no cars, no linked car, and the page still works', () => {
    expect(parseMyActivation(base)).toMatchObject({ cars: [], linkedCar: null })
    expect(parseMyActivation({ ...base, linked_car: { known: 'yes' } })).toMatchObject({ linkedCar: null })
    expect(parseMyActivation({ ...base, linked_car: null })).toMatchObject({ linkedCar: null })
  })
})

describe('a released car (0111, specs/selling-a-car.md R2)', () => {
  const base = { allowed: true, revoked: false, max_cars: 1, cars_used: 1, validity_days: 14 }

  it('reads frees_at, and its absence (before 0111 or not released) as null', () => {
    const parsed = parseMyActivation({
      ...base,
      cars: [
        { status: 'not_seen', last_issued_at: 'a', frees_at: '2027-01-17T15:00:00Z' },
        { status: 'linked', last_issued_at: 'b' },
      ],
    })
    expect(parsed && parsed.allowed ? parsed.cars.map((c) => c.freesAt) : null).toEqual(['2027-01-17T15:00:00Z', null])
  })

  it('says when each released car stops counting, earliest first, and nothing when none waits', () => {
    expect(releasedLines([{ freesAt: '2027-02-01T15:00:00Z' }, { freesAt: null }, { freesAt: '2027-01-17T15:00:00Z' }])).toEqual([
      'Liberaste un auto: todavía cuenta. Se libera el 17 de enero.',
      'Liberaste un auto: todavía cuenta. Se libera el 1 de febrero.',
    ])
    expect(releasedLines([{ freesAt: null }])).toEqual([])
    expect(releasedLines([{ freesAt: 'not a date' }])).toEqual([])
    expect(releasedLines(undefined)).toEqual([])
  })

  it('reads the day in Uruguay (a release late at night counts on that day)', () => {
    expect(dayInWords('2027-01-18T02:00:00Z')).toBe('17 de enero')
  })

  it('gives moderators the released state of a car', () => {
    const [account] = parseActivationAccounts([
      {
        user_id: 'u1', account_tag: 1, max_cars: 1, validity_days: 14, daily_limit: 10,
        cars: [
          { car_hash: 'aa', released_at: '2026-12-18T15:00:00Z', frees_at: '2027-01-17T15:00:00Z', freed: false },
          { car_hash: 'bb', released_at: '2026-11-01T15:00:00Z', frees_at: '2026-12-01T15:00:00Z', freed: true },
          { car_hash: 'cc' },
        ],
      },
    ])
    expect(account.cars.map((c) => [c.releasedAt !== null, c.freed])).toEqual([[true, false], [true, true], [false, false]])
    expect(account.cars.map((c) => releasedLabel(c))).toEqual(['Liberado: cuenta hasta el 17 de enero', 'Liberado: ya no cuenta', null])
  })
})

describe('requestLinkedInstallCode', () => {
  it('calls the function with no request code at all', async () => {
    invoke.mockResolvedValue({ data: { ok: true, install_code: CODE, issued: '2026-12-05', expires: '2026-12-19', days: 14, cars_used: 1, max_cars: 1 }, error: null })
    const result = await requestLinkedInstallCode()
    expect(result).toMatchObject({ ok: true, carsUsed: 1, maxCars: 1 })
    expect(invoke).toHaveBeenCalledWith('installer-activation', { method: 'POST', body: { v: 1, action: 'issue_linked' } })
    expect(JSON.stringify(invoke.mock.calls[0])).not.toContain('request_code')
  })

  it('says why there is no linked car, in the function\'s words', async () => {
    const response = new Response(JSON.stringify({ ok: false, error: 'no_linked_car', message: ERROR_MESSAGE.no_linked_car }), { status: 409 })
    invoke.mockResolvedValue({ data: null, error: { name: 'FunctionsHttpError', context: response } })
    expect(await requestLinkedInstallCode()).toEqual({ ok: false, error: 'no_linked_car', message: ERROR_MESSAGE.no_linked_car })
  })

  it('has the same errors as a pasted code (a limit, a refusal, the connection)', async () => {
    const response = new Response(JSON.stringify({ ok: false, error: 'rate_limited', message: ERROR_MESSAGE.rate_limited }), { status: 429 })
    invoke.mockResolvedValue({ data: null, error: { context: response } })
    expect(await requestLinkedInstallCode()).toMatchObject({ ok: false, error: 'rate_limited' })
    invoke.mockRejectedValue(new Error('boom'))
    expect(await requestLinkedInstallCode()).toMatchObject({ ok: false, error: 'network' })
  })
})

describe('the status of a car for moderators', () => {
  const NOW = Date.parse('2026-12-05T12:00:00Z')
  const car = { status: 'linked' as const, lastSeenAt: '2026-12-05T11:30:00Z', otherAccount: false }

  it('reads the status, the last seen time and the flag from the list', () => {
    const rows = parseActivationAccounts([
      {
        user_id: 'u1', max_cars: 1, validity_days: 14, daily_limit: 10, account_tag: 1,
        cars: [
          { car_hash: 'a'.repeat(20), status: 'other_account', last_seen_at: '2026-12-05T10:00:00Z', other_account: true },
          { car_hash: 'b'.repeat(20), status: 'wat', other_account: 'yes' },
          { car_hash: 'c'.repeat(20) },
        ],
      },
    ])
    expect(rows[0].cars.map((c) => [c.status, c.lastSeenAt, c.otherAccount])).toEqual([
      ['other_account', '2026-12-05T10:00:00Z', true],
      ['not_seen', null, false],
      ['not_seen', null, false],
    ])
  })

  it('says it in words', () => {
    expect(carStatusLabel(car, NOW)).toBe('Vinculado (visto hace 30 min)')
    expect(carStatusLabel({ ...car, otherAccount: true }, NOW)).toBe('Vinculado (visto hace 30 min) · también visto en otra cuenta')
    expect(carStatusLabel({ status: 'other_account', lastSeenAt: '2026-12-03T12:00:00Z', otherAccount: true }, NOW)).toBe('Visto en otra cuenta (visto hace 2 días)')
    expect(carStatusLabel({ status: 'not_seen', lastSeenAt: null, otherAccount: false }, NOW)).toBe('Sin ver')
  })

  it('reads a time as a coarse «hace …»', () => {
    expect(agoInWords('2026-12-05T11:59:40Z', NOW)).toBe('ahora')
    expect(agoInWords('2026-12-05T11:00:00Z', NOW)).toBe('hace 1 h')
    expect(agoInWords('2026-12-05T06:00:00Z', NOW)).toBe('hace 6 h')
    expect(agoInWords('2026-12-01T12:00:00Z', NOW)).toBe('hace 4 días')
    expect(agoInWords('2026-12-06T12:00:00Z', NOW)).toBe('ahora') // a clock a little ahead is never negative
    expect(agoInWords('mañana', NOW)).toBe('sin fecha')
  })
})

// Activation flags (migration 0101, issue #192).
describe('activation flags', () => {
  const flag = {
    id: 7,
    kind: 'shared_code',
    car_hash: '0e2b29c59811810e9611',
    prev_hash: null,
    first_flagged_at: '2026-12-11T10:00:00Z',
    last_flagged_at: '2026-12-11T11:00:00Z',
    reviewed_at: null,
    review_note: null,
    device_id: 'd1',
    linked: true,
    last_seen_at: '2026-12-11T11:00:00Z',
    owner_email: 'o@example.com',
    owner_name: 'O',
    applies_now: true,
    peers: [{ email: 'p@example.com', name: 'P', last_seen_at: 'x' }, 'nope'],
  }

  it('parses a flag with its owner, screen and peers, and skips what is not a flag', () => {
    const rows = parseActivationFlags([flag, { ...flag, id: 8, kind: 'other' }, { ...flag, id: 'x' }, { ...flag, id: 9, car_hash: 5 }, null])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toEqual({
      id: 7,
      kind: 'shared_code',
      carHash: '0e2b29c59811810e9611',
      prevHash: null,
      firstFlaggedAt: '2026-12-11T10:00:00Z',
      lastFlaggedAt: '2026-12-11T11:00:00Z',
      reviewedAt: null,
      reviewNote: null,
      linked: true,
      lastSeenAt: '2026-12-11T11:00:00Z',
      ownerEmail: 'o@example.com',
      ownerName: 'O',
      appliesNow: true,
      peers: [{ email: 'p@example.com', name: 'P', lastSeenAt: 'x' }],
    })
    expect(parseActivationFlags(null)).toEqual([])
  })

  it('knows the three kinds and only those', () => {
    for (const kind of ['never_issued', 'shared_code', 'changed_code'])
      expect(parseActivationFlags([{ ...flag, kind }])[0].kind).toBe(kind)
    expect(parseActivationFlags([{ ...flag, kind: 'blocked' }])).toEqual([])
  })

  it('reads the list with the rpc; a missing function (migration 0101 not applied) is «missing», not an error', async () => {
    rpc.mockResolvedValueOnce({ data: [flag], error: null })
    expect(await fetchActivationFlags()).toMatchObject({ error: null, missing: false, rows: [{ id: 7 }] })
    expect(rpc).toHaveBeenCalledWith('admin_car_activation_flags')
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } })
    expect(await fetchActivationFlags()).toEqual({ rows: [], error: null, missing: true })
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'No autorizado' } })
    const r = await fetchActivationFlags()
    expect(r.missing).toBe(false)
    expect(r.error).toBeTruthy()
  })

  it('marks a flag reviewed (or reopens it) and returns the error message or null', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null })
    expect(await setActivationFlagReviewed(7, true, '  mirado  ')).toBeNull()
    expect(rpc).toHaveBeenLastCalledWith('admin_car_activation_flag_review', { p_flag: 7, p_reviewed: true, p_note: 'mirado' })
    rpc.mockResolvedValueOnce({ data: null, error: null })
    await setActivationFlagReviewed(7, false)
    expect(rpc).toHaveBeenLastCalledWith('admin_car_activation_flag_review', { p_flag: 7, p_reviewed: false, p_note: undefined })
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'esa marca no existe' } })
    expect(await setActivationFlagReviewed(99, true)).toBeTruthy()
  })
})

// specs/licenses.md, "Installation codes" (issue #269): how the page learns that codes use a license.
describe('licenses', () => {
  const status = { allowed: true, revoked: false, max_cars: 2, cars_used: 1, validity_days: 30 }

  it('are on only when the server says exactly so', () => {
    expect(parseMyActivation({ ...status, licenses: true })).toMatchObject({ licenses: true })
    expect(parseMyActivation({ allowed: false, licenses: true })).toEqual({ allowed: false, licenses: true })
    for (const licenses of [undefined, false, null, 'true', 1]) {
      expect(parseMyActivation({ ...status, licenses })).not.toHaveProperty('licenses')
      expect(parseMyActivation({ allowed: false, licenses })).toEqual({ allowed: false })
    }
  })

  it('count in words', () => {
    expect(licensesLine(0, 3)).toBe('Licencias en uso: 0 de 3. Te quedan 3 libres.')
    expect(licensesLine(1, 2)).toBe('Licencias en uso: 1 de 2. Te queda 1 libre.')
    expect(licensesLine(1, 1)).toBe('Licencias en uso: 1 de 1. No te queda ninguna libre, pero podés pedir un código nuevo para un auto que ya usa una.')
    expect(licensesLine(0, 0)).toBe('Tu cuenta no tiene licencias. Si necesitás una, escribinos.')
    expect(releasedLines([{ freesAt: '2027-01-17T12:00:00+00:00' }], true)).toEqual(['Una de tus licencias todavía está en otro auto. Se libera el 17 de enero.'])
  })

  it('the refusals arrive with the text of the server; a date only it knows is never shown as a mark to fill in', () => {
    expect(parseIssueAnswer({ ok: false, error: 'waiting', message: 'x' })).toEqual({ ok: false, error: 'waiting', message: 'x' })
    const r = parseIssueAnswer({ ok: false, error: 'slot_leaving' })
    expect(r).toMatchObject({ ok: false, message: 'Tu cuenta no tiene una licencia libre para este auto. Si necesitás otra, escribinos.' })
  })
})

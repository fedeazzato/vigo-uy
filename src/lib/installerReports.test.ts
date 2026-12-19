// @vitest-environment node
// (Node has the web CompressionStream/DecompressionStream the browser uses.)
// specs/installer-reports.md test plan: the sign-in code as people paste it, claim / revoke / list answers, the reports' list and parts,
// gunzip of a report split like the installer splits it, plain text, delete (and the issue-closing call), labels. Fixtures are synthetic.
import { describe, it, expect, vi, beforeEach } from 'vitest'

type Answer = { data: unknown; error: { message: string } | null }
const db = vi.hoisted(() => {
  const state = {
    rpc: {} as Record<string, unknown>,
    tables: {} as Record<string, unknown>,
    calls: [] as string[],
    invoked: [] as string[],
    deleteError: false,
    throwOn: '' as string,
  }
  const query = (table: string) => {
    const result = (): Promise<Answer> => {
      if (state.throwOn === table) return Promise.reject(new Error('boom'))
      if (state.deleteError && state.calls.includes(`${table}.delete`)) return Promise.resolve({ data: null, error: { message: 'denied' } })
      const rows = state.tables[table]
      return Promise.resolve({ data: rows ?? null, error: rows === undefined ? { message: 'missing' } : null })
    }
    const q = {
      select: () => q,
      eq: (column: string, value: string) => {
        state.calls.push(`${table}.eq(${column},${value})`)
        return q
      },
      in: () => q,
      order: () => q,
      limit: () => q,
      delete: () => {
        state.calls.push(`${table}.delete`)
        return q
      },
      then: <A = Answer, B = never>(ok?: ((v: Answer) => A | PromiseLike<A>) | null, bad?: ((r: unknown) => B | PromiseLike<B>) | null) => result().then(ok, bad),
    }
    return q
  }
  const client = {
    rpc: (fn: string, args?: Record<string, unknown>) => {
      state.calls.push(`rpc:${fn}:${JSON.stringify(args ?? {})}`)
      if (state.throwOn === fn) return Promise.reject(new Error('boom'))
      const a = state.rpc[fn]
      return Promise.resolve(a === undefined ? { data: null, error: { message: 'missing' } } : { data: a, error: null })
    },
    from: (t: string) => query(t),
    functions: {
      invoke: (name: string) => {
        state.invoked.push(name)
        return Promise.resolve({})
      },
    },
  }
  return { state, client }
})
vi.mock('./supabaseClient', () => ({ supabase: db.client }))

import {
  ALLOW_WARNING,
  INVALID_CODE_MESSAGE,
  claimInstallerSignIn,
  deleteInstallerReport,
  disconnectInstaller,
  fetchConnectedInstallers,
  fetchInstallerReport,
  fetchInstallerReports,
  fetchOwnerNames,
  installerReportToText,
  normalizeSignInCode,
  ownerLabel,
  parseInstallerReport,
  reportCode,
  stepLabel,
} from './installerReports'

const ID = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'

// What the installer builds (schema 1, kind «installer»), already redacted on the owner's computer
const REPORT = {
  schema: 1,
  kind: 'installer',
  created_at: '2026-12-09T12:00:00Z',
  bundle: '20261208-abcdef01',
  windows: '10.0.26300.0',
  step: 'instalar',
  ok: false,
  message: 'No se pudo instalar',
  note: 'se trabó al instalar',
  parts: [{ id: 'waze', state: 'skipped', why: 'no viene en este paquete' }],
  files: [{ name: '20261209_120000/instalador.log', text: '12:00:00 paso «instalar» empieza\n12:00:01 adb: ok\n' }],
}

async function b64(s: string): Promise<string> {
  const stream = new Blob([new TextEncoder().encode(s)]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

beforeEach(() => {
  db.state.rpc = {}
  db.state.tables = {}
  db.state.calls = []
  db.state.invoked = []
  db.state.deleteError = false
  db.state.throwOn = ''
})

describe('the sign-in code', () => {
  it('takes what people paste or type', () => {
    expect(normalizeSignInCode('k7q-2m9')).toBe('K7Q2M9')
    expect(normalizeSignInCode(' K7Q 2M9 ')).toBe('K7Q2M9')
    expect(normalizeSignInCode('https://fedeazzato.github.io/vigo-uy/#/mi-vigo/instalador?c=K7Q2M9')).toBe('K7Q2M9')
  })

  it('claims a valid code and says what failed otherwise', async () => {
    db.state.rpc.claim_installer_sign_in = true
    expect(await claimInstallerSignIn('k7q2m9')).toEqual({ ok: true })
    expect(db.state.calls).toContain('rpc:claim_installer_sign_in:{"p_code":"K7Q2M9"}')
    db.state.rpc.claim_installer_sign_in = false
    expect(await claimInstallerSignIn('K7Q2M9')).toEqual({ ok: false, message: INVALID_CODE_MESSAGE })
  })

  it('does not even ask the server about a malformed code', async () => {
    expect(await claimInstallerSignIn('K7Q2M')).toEqual({ ok: false, message: INVALID_CODE_MESSAGE })
    expect(await claimInstallerSignIn('K7Q2MI')).toEqual({ ok: false, message: INVALID_CODE_MESSAGE })
    expect(db.state.calls).toEqual([])
  })

  it('answers a failure instead of throwing', async () => {
    const r = await claimInstallerSignIn('K7Q2M9') // the function is missing: error answer
    expect(r.ok).toBe(false)
    db.state.throwOn = 'claim_installer_sign_in'
    const t = await claimInstallerSignIn('K7Q2M9')
    expect(t).toEqual({ ok: false, message: 'Sin conexión con el servidor.' })
  })

  it('warns, in plain words, to press «Permitir» only when the codes match', () => {
    expect(ALLOW_WARNING).toContain('solo si el instalador de tu computadora muestra este mismo código')
    expect(ALLOW_WARNING).toContain('durante 30 días')
    expect(ALLOW_WARNING).toContain('no puede ver nada de tu cuenta')
  })
})

describe('the connected installers', () => {
  it('lists them, dropping odd rows, and never asks for a hash', async () => {
    db.state.rpc.my_installer_sign_ins = [
      { code: 'K7Q2M9', claimed_at: '2026-12-09T12:00:00Z', token_expires_at: '2027-01-08T12:00:00Z', secret_hash: 'x' },
      { code: 5 },
      'odd',
    ]
    expect(await fetchConnectedInstallers()).toEqual([{ code: 'K7Q2M9', claimedAt: '2026-12-09T12:00:00Z', expiresAt: '2027-01-08T12:00:00Z' }])
  })

  it('is null when the feature is not there', async () => {
    expect(await fetchConnectedInstallers()).toBeNull()
    db.state.rpc.my_installer_sign_ins = 'not a list'
    expect(await fetchConnectedInstallers()).toBeNull()
  })

  it('disconnects one and reports whether it worked', async () => {
    db.state.rpc.revoke_installer_sign_in = true
    expect(await disconnectInstaller('K7Q2M9')).toBe(true)
    db.state.rpc.revoke_installer_sign_in = false
    expect(await disconnectInstaller('K7Q2M9')).toBe(false)
    db.state.throwOn = 'revoke_installer_sign_in'
    expect(await disconnectInstaller('K7Q2M9')).toBe(false)
  })
})

describe('the reports', () => {
  it('lists them, with defaults for odd fields, and null when the table is missing', async () => {
    expect(await fetchInstallerReports()).toBeNull()
    db.state.tables.installer_reports = [
      { id: ID, user_id: 'u1', parts: 2, received: 2, bundle: 'b', step: 'instalar', ok: true, windows: 'w', note: 'n', complete: true, created_at: '2026-12-09T12:00:00Z' },
      { id: 'x' },
      7,
    ]
    const rows = await fetchInstallerReports()
    expect(rows).toHaveLength(1)
    expect(rows?.[0]).toMatchObject({ id: ID, ok: true, complete: true, note: 'n' })
    db.state.throwOn = 'installer_reports'
    expect(await fetchInstallerReports()).toBeNull()
  })

  it('reads the names of the accounts for moderators', async () => {
    db.state.tables.public_profiles = [{ id: 'u1', display_name: ' Ana ' }, { id: 'u2', display_name: null }]
    const names = await fetchOwnerNames(['u1', 'u2'])
    expect(names.get('u1')).toBe('Ana')
    expect(ownerLabel('u1', names)).toBe('Cuenta de Ana')
    expect(ownerLabel('abcdef0123456789', names)).toBe('Cuenta abcdef01')
    expect((await fetchOwnerNames([])).size).toBe(0)
  })

  it('has the first 8 characters of the id as its code, and a label for the step', () => {
    expect(reportCode(ID)).toBe('0b9d6a7e')
    expect(stepLabel('instalar')).toBe('Instalar')
    expect(stepLabel('algo-nuevo')).toBe('algo-nuevo')
    expect(stepLabel('')).toBe('Sin paso')
  })

  it('joins the parts of a report split like the installer splits it, and gunzips it', async () => {
    const encoded = await b64(JSON.stringify(REPORT))
    const cut = Math.ceil(encoded.length / 3 / 4) * 4
    const pieces = [encoded.slice(0, cut), encoded.slice(cut, cut * 2), encoded.slice(cut * 2)]
    db.state.tables.installer_report_parts = pieces.map((data, part) => ({ part, data })).reverse()
    const report = await fetchInstallerReport({ id: ID, parts: 3 })
    expect(report).toMatchObject({ bundle: '20261208-abcdef01', step: 'instalar', ok: false, note: 'se trabó al instalar' })
    expect(report).toMatchObject({ files: [{ text: expect.stringContaining('paso «instalar» empieza') as string }] })
  })

  it('answers null for a missing part, bad data or a report that is not an installer\'s', async () => {
    db.state.tables.installer_report_parts = [{ part: 0, data: 'AAAA' }]
    expect(await fetchInstallerReport({ id: ID, parts: 2 })).toBeNull()
    db.state.tables.installer_report_parts = [{ part: 0, data: 'AAAA' }]
    expect(await fetchInstallerReport({ id: ID, parts: 1 })).toBeNull() // not gzip
    db.state.tables.installer_report_parts = [{ part: 0, data: await b64(JSON.stringify({ ...REPORT, kind: 'car' })) }]
    expect(await fetchInstallerReport({ id: ID, parts: 1 })).toBeNull()
  })

  // Packs and unpacks a little over 4 MB through the web (de)compression streams: about 0.2 s alone, past 5 s on a busy machine
  // (#225). The cap under test is the real default, so the work stays; the timeout is for that work.
  it('says "too_large" for a report that unpacks past the 4 MB cap, and never opens it', { timeout: 30_000 }, async () => {
    db.state.tables.installer_report_parts = [{ part: 0, data: await b64('a'.repeat(4 * 1024 * 1024 + 1)) }]
    expect(await fetchInstallerReport({ id: ID, parts: 1 })).toBe('too_large')
    // a normal report right after still opens
    db.state.tables.installer_report_parts = [{ part: 0, data: await b64(JSON.stringify(REPORT)) }]
    expect(await fetchInstallerReport({ id: ID, parts: 1 })).toMatchObject({ step: 'instalar' })
  })

  it('parses a report defensively', () => {
    expect(parseInstallerReport('not json')).toBeNull()
    expect(parseInstallerReport('[]')).toBeNull()
    expect(parseInstallerReport(JSON.stringify({ schema: 2, kind: 'installer' }))).toBeNull()
    const r = parseInstallerReport(JSON.stringify({ schema: 1, kind: 'installer', parts: [{ id: 'a' }, 'x', { state: 'ok' }], files: [{ name: 7 }, { name: 'f' }], ok: 'yes', step: 7 }))
    expect(r).toMatchObject({ ok: false, step: '', parts: [{ id: 'a', state: '', why: '' }], files: [{ name: 'f', text: '' }] })
  })

  it('writes plain text: header, result, note, parts, files', () => {
    const r = parseInstallerReport(JSON.stringify(REPORT))!
    const text = installerReportToText(r, ID)
    expect(text.split('\n').slice(0, 5)).toEqual([
      'Informe del instalador 0b9d6a7e',
      'Creado: 2026-12-09T12:00:00Z',
      'Paquete: 20261208-abcdef01 · Windows 10.0.26300.0',
      'Último paso: instalar · con problemas',
      'Resultado: No se pudo instalar',
    ])
    expect(text).toContain('Nota: se trabó al instalar')
    expect(text).toContain('  waze: skipped no viene en este paquete')
    expect(text).toContain('===== 20261209_120000/instalador.log =====')
    expect(text).toContain('12:00:01 adb: ok')
  })

  it('deletes a report and asks the server to close its issue, without waiting for that', async () => {
    db.state.tables.installer_reports = []
    expect(await deleteInstallerReport(ID)).toBe(true)
    expect(db.state.calls).toEqual(['installer_reports.delete', `installer_reports.eq(id,${ID})`])
    expect(db.state.invoked).toEqual(['diag-issues'])
  })

  it('does not call the server when the delete failed', async () => {
    db.state.tables.installer_reports = []
    db.state.deleteError = true
    expect(await deleteInstallerReport(ID)).toBe(false)
    expect(db.state.invoked).toEqual([])
  })
})

// @vitest-environment node
// specs/car-release-promote.md: the "same files as beta N" check (size and sha256) and the beta record on the beta cars.
import { describe, it, expect } from 'vitest'
import {
  betaRecord,
  compareForPromotion,
  isRollback,
  parseManifest,
  releaseFiles,
  type CarReleaseRow,
  type CarUpdateAdminRow,
  type ManifestSummary,
} from './carReleases'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)

function manifest(serial: number, lines: string[], head: string[] = []): string {
  return [
    'vigo-update 1',
    `serial ${serial}`,
    'issued 1795000000',
    'expires 1797600000',
    'kill 0',
    ...head,
    `rollout 100 r${serial}`,
    ...lines,
    'end',
    '',
  ].join('\n')
}

const CARGA = ['app com.vigo.carga 41 0.41 app/Carga', `file Carga.apk 1000 ${A} Carga-0.41.apk`]
const MIVIGO = [
  'app com.vigo.accountslauncher 256 2.56 app/MiVigo',
  `file MiVigo.apk 2000 ${B} MiVigo-2.56.apk`,
  `file lib.so 300 ${C} lib-2.56.so`,
]
const BETA = manifest(19, [...CARGA, ...MIVIGO])

function summary(text: string): ManifestSummary {
  const p = parseManifest(text)
  if (!('summary' in p)) throw new Error(p.error)
  return p.summary
}

function row(serial: number, text: string, extra: Partial<CarReleaseRow> = {}): CarReleaseRow {
  return {
    id: `id${serial}`,
    serial,
    channel: 'beta',
    manifest: text,
    is_kill: false,
    rollout_percent: 100,
    rollout_cap: null,
    rollout_salt: `r${serial}`,
    note: null,
    signature: '',
    download_base: '',
    after_serial: null,
    created_by: null,
    created_at: '2026-12-09T12:00:00Z',
    expires_at: '2027-03-09T12:00:00Z',
    withdrawn_at: null,
    withdrawn_by: null,
    ...extra,
  }
}

const check = (rows: CarReleaseRow[], serial: number, promo: string) =>
  compareForPromotion({ serial, ...releaseFiles(rows, serial) }, summary(promo))

describe('parseManifest file lines', () => {
  it('keeps the sha256 of each file', () => {
    expect(summary(BETA).apps[1].files.map((f) => [f.name, f.size, f.sha256])).toEqual([
      ['MiVigo.apk', 2000, B],
      ['lib.so', 300, C],
    ])
  })
})

describe('compareForPromotion', () => {
  const rows = [row(19, BETA)]

  it('same files: a promotion, whatever the order of the apps', () => {
    const r = check(rows, 19, manifest(20, [...MIVIGO, ...CARGA]))
    expect(r).toEqual({ promotion: true, files: 3, differences: [] })
  })

  it('one file of another size, or another sha256: not a promotion, and says which', () => {
    const size = check(
      rows,
      19,
      manifest(20, [...CARGA, ...MIVIGO.map((l) => l.replace('lib.so 300', 'lib.so 301'))])
    )
    expect(size.promotion).toBe(false)
    expect(size.differences).toEqual(['Mi Vigo 2.56: lib.so cambia de tamaño.'])
    const hash = check(rows, 19, manifest(20, [CARGA[0], CARGA[1].replace(A, 'd'.repeat(64)), ...MIVIGO]))
    expect(hash.promotion).toBe(false)
    expect(hash.differences).toEqual(['Carga 0.41: Carga.apk cambia de huella (sha256).'])
  })

  it('a file or an app added or removed: not a promotion', () => {
    expect(check(rows, 19, manifest(20, CARGA)).differences).toEqual(['Falta Mi Vigo 2.56.'])
    expect(check(rows, 19, manifest(20, [...CARGA, ...MIVIGO.slice(0, 2)])).differences).toEqual([
      'Mi Vigo 2.56: falta el archivo lib.so.',
    ])
    const extraFile = check(rows, 19, manifest(20, [...CARGA, ...MIVIGO, `file extra.bin 5 ${A} extra.bin`]))
    expect(extraFile.differences).toEqual(['Mi Vigo 2.56: el archivo extra.bin no está en la beta.'])
    const extraApp = check(
      rows,
      19,
      manifest(20, [...CARGA, ...MIVIGO, 'app com.vigo.copiloto 44 0.44 app/C'])
    )
    expect(extraApp.promotion).toBe(false)
    expect(extraApp.differences[0]).toMatch(/0\.44 no está en la beta\./)
  })

  it('another version of an app: not a promotion', () => {
    const r = check(rows, 19, manifest(20, [CARGA[0].replace('41 0.41', '42 0.42'), CARGA[1], ...MIVIGO]))
    expect(r.differences).toEqual(['Carga: la beta trae 0.41, el manifiesto 0.42.'])
  })

  it('a pasted step, a kill switch or a serial not above the beta is never a promotion', () => {
    expect(check(rows, 19, manifest(20, [...CARGA, ...MIVIGO], ['after 18'])).promotion).toBe(false)
    expect(check(rows, 19, manifest(20, [...CARGA, ...MIVIGO]).replace('kill 0', 'kill 1')).promotion).toBe(
      false
    )
    const low = check(rows, 19, manifest(19, [...CARGA, ...MIVIGO]))
    expect(low.promotion).toBe(false)
    expect(low.differences).toEqual(['El número de versión (19) tiene que ser mayor que el de la beta (19).'])
  })

  it('a beta step is compared with its whole chain, the newest version of each app winning', () => {
    const base = row(
      18,
      manifest(18, [
        ...CARGA,
        ...MIVIGO.map((l) => l.replace(/2\.56|256/g, (m) => (m === '256' ? '255' : '2.55'))),
      ])
    )
    const step = row(19, manifest(19, MIVIGO, ['after 18']), { after_serial: 18 })
    const chain = [step, base]
    expect(check(chain, 19, manifest(20, [...CARGA, ...MIVIGO])).promotion).toBe(true)
    // the step alone is not what -Promote signs: Carga comes from the base
    expect(check(chain, 19, manifest(20, MIVIGO)).differences).toEqual(['Falta Carga 0.41.'])
    // a chain older than the list cannot be compared
    expect(releaseFiles([step], 19).missing).toBe(18)
  })

  it('an empty manifest is not a promotion', () => {
    const r = compareForPromotion({ serial: 19, apps: [], firmware: [] }, summary(manifest(20, [])))
    expect(r.promotion).toBe(false)
    expect(r.differences).toEqual(['El manifiesto no trae ningún archivo.'])
  })
})

describe('betaRecord', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const car = (id: string, extra: Partial<CarUpdateAdminRow>): CarUpdateAdminRow => ({
    vehicle_id: id,
    members: id,
    beta: true,
    channel: 'beta',
    firmware: null,
    installed: {},
    phase: 'IDLE',
    last_line: null,
    serial: 19,
    offered_serial: null,
    checked_at: '2026-12-18T10:00:00Z',
    reported_at: '2026-12-18T10:00:00Z',
    ...extra,
  })

  it('counts the beta cars that have it, went back, or never took it', () => {
    const cars = [
      car('a', {}),
      car('b', { serial: 20 }),
      car('c', { serial: 18, checked_at: '2026-12-12T09:00:00Z' }),
      car('d', { serial: null, checked_at: null }),
      car('e', { beta: false, serial: 17 }),
    ]
    const r = betaRecord(row(19, BETA), cars, [], now)
    expect(r).toMatchObject({
      ageDays: 9,
      expiresInDays: 81,
      betaCars: 4,
      have: 2,
      rollbacks: 0,
      recentRollback: false,
      notYet: 2,
      notYetOldestCheck: '2026-12-12T09:00:00Z',
    })
  })

  it('a rollback on a car, recent or old', () => {
    const back = car('a', { phase: 'ROLLING_BACK' })
    expect(isRollback(back, 19)).toBe(true)
    expect(isRollback(car('a', { last_line: 'ROLLBACK ok' }), 19)).toBe(true)
    expect(isRollback(car('a', { last_line: 'ROLLBACK ok' }), 18)).toBe(false)
    const recent = betaRecord(row(19, BETA), [back], [], now)
    expect(recent).toMatchObject({ have: 0, rollbacks: 1, recentRollback: true })
    const old = betaRecord(row(19, BETA), [{ ...back, reported_at: '2026-12-01T00:00:00Z' }], [], now)
    expect(old).toMatchObject({ rollbacks: 1, recentRollback: false })
  })

  it("reads the moderator's rollback notices of this serial only", () => {
    const notices = [
      { title: 'Rollback en 2 autos (serial 19)', created_at: '2026-12-16T00:00:00Z' },
      { title: 'Rollback en 5 autos (serial 191)', created_at: '2026-12-16T00:00:00Z' },
    ]
    expect(betaRecord(row(19, BETA), [car('a', {})], notices, now)).toMatchObject({
      rollbacks: 2,
      recentRollback: true,
    })
    const old = [{ title: 'Rollback en 1 auto (serial 19)', created_at: '2026-12-01T00:00:00Z' }]
    expect(betaRecord(row(19, BETA), [], old, now)).toMatchObject({ rollbacks: 1, recentRollback: false })
  })
})

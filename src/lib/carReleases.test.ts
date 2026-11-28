// @vitest-environment node
// specs/car-updates.md: manifest reading, the Java-made signature vector (SignManifest.java, DER), notices.
import { describe, it, expect } from 'vitest'
import {
  chainWarning,
  countPhases,
  cutBy,
  derToP1363,
  effectivePercent,
  parseManifest,
  pendingNotices,
  releaseAfter,
  releaseChain,
  verifyManifestSignature,
  withdrawImpact,
  withdrawQuestion,
  type WithdrawRow,
} from './carReleases'

// Made with vigo-hack updater/tools/SignManifest.java and a throwaway key (deleted): DER signature, base64.
const TEST_KEY =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEyEg/36v6Et+Jhju1YUISF8fYbWf0OZszvsNtlDIuMrRAbKcrok3Ng6TatbY2VnmRkQEEA1POmFJLVZ231oHe9Q=='
const TEST_SIG =
  'MEUCIBaZlniUZiyGYNNtXklaEgk8jhtS33LlfpHGpALT7AQqAiEA7kve5G7nW/ch90dDvco4U0XFeYudwls2SZlf1ysXtsU='
const MANIFEST =
  'vigo-update 1\nserial 42\nissued 1795000000\nexpires 1797600000\nkill 0\nrollout 25 r42\n' +
  'app com.vigo.carga 7 0.7 app/Carga\n' +
  `file Carga.apk 1234567 ${'a'.repeat(64)} Carga-0.7.apk\n` +
  'notice com.waze 1061234 Waze_5.30\nend\n'

describe('parseManifest', () => {
  it('reads the header, apps and notices', () => {
    const r = parseManifest(MANIFEST)
    expect('summary' in r).toBe(true)
    if (!('summary' in r)) return
    expect(r.summary.serial).toBe(42)
    expect(r.summary.kill).toBe(false)
    expect(r.summary.rolloutPercent).toBe(25)
    expect(r.summary.rolloutSalt).toBe('r42')
    expect(r.summary.apps[0]).toMatchObject({ pkg: 'com.vigo.carga', versionCode: 7, versionName: '0.7' })
    expect(r.summary.apps[0].files[0].blob).toBe('Carga-0.7.apk')
    expect(r.summary.notices).toEqual([{ pkg: 'com.waze', versionCode: 1061234, label: 'Waze 5.30' }])
  })

  it('accepts the source line release.sh writes (car 2026-11-25: r1 refused as "Línea desconocida")', () => {
    const text = MANIFEST.replace(
      'end\n',
      'source https://github.com/fedeazzato/vigo-releases/releases/download/r1/\nend\n'
    )
    expect('summary' in parseManifest(text)).toBe(true)
  })

  it.each([
    ['CRLF', MANIFEST.replace(/\n/g, '\r\n')],
    ['no header', MANIFEST.replace('vigo-update 1\n', '')],
    ['no end', MANIFEST.replace('end\n', '')],
    ['unknown record', MANIFEST.replace('kill 0\n', 'kill 0\nfoo 1\n')],
    ['missing rollout', MANIFEST.replace('rollout 25 r42\n', '')],
    ['file before app', MANIFEST.replace('app com.vigo.carga 7 0.7 app/Carga\n', '')],
  ])('refuses %s', (_n, text) => {
    expect('error' in parseManifest(text)).toBe(true)
  })
})

describe('withdraw (specs/car-release-withdraw.md)', () => {
  const NOW = Date.parse('2026-12-01T00:00:00Z')
  const row = (serial: number, apps: [string, number][], over: Partial<WithdrawRow> = {}): WithdrawRow => ({
    serial,
    channel: 'beta',
    is_kill: false,
    manifest: [
      'vigo-update 1',
      `serial ${serial}`,
      ...apps.map(([p, v]) => `app com.vigo.${p} ${v} 0.${v} app/X`),
      'end',
      '',
    ].join('\n'),
    expires_at: new Date(NOW + 60 * 86400_000).toISOString(),
    rollout_percent: 100,
    rollout_cap: null,
    withdrawn_at: null,
    ...over,
  })
  const gone = { withdrawn_at: '2026-11-30T00:00:00Z' }
  const old = { expires_at: new Date(NOW - 86400_000).toISOString() }
  // newest first, as fetched: r23 and r22 carry the new Carga 28; r22 brought it
  const r23 = row(23, [
    ['carga', 28],
    ['tts.es', 8],
  ])
  const r22 = row(22, [
    ['carga', 28],
    ['tts.es', 7],
  ])
  const r21 = row(
    21,
    [
      ['carga', 27],
      ['tts.es', 7],
    ],
    { channel: 'stable' }
  )
  const rows = [r23, r22, r21]

  it('names the releases that carry what this one brought, and what could no longer be published', () => {
    expect(withdrawImpact(rows, r22, NOW)).toEqual({
      lost: [],
      alsoIn: [{ serial: 23, apps: ['Carga 0.28'] }],
      cutSteps: [],
      instead: [], // not the newest for anyone: r23 for beta cars, r21 for stable ones
    })
    // Voz 8 is only in r23; Carga 28 also in r22, and r23 did not bring it
    expect(withdrawImpact(rows, r23, NOW)).toMatchObject({ lost: ['Voz en español 0.8'], alsoIn: [] })
    // once r22 is withdrawn, withdrawing r23 leaves Carga 28 nowhere
    expect(withdrawImpact([r23, { ...r22, ...gone }, r21], r23, NOW).lost).toEqual([
      'Carga 0.28',
      'Voz en español 0.8',
    ])
  })

  it('an expired or withdrawn release is not "still offered", but an expired one did publish its files', () => {
    const impact = withdrawImpact([{ ...r23, ...old }, r22, r21], r22, NOW)
    expect(impact.alsoIn).toEqual([])
    expect(impact.lost).toEqual([])
    expect(withdrawImpact([{ ...r23, ...gone }, r22, r21], r22, NOW).alsoIn).toEqual([])
  })

  it('says what each group of cars gets instead', () => {
    expect(withdrawImpact(rows, r23, NOW).instead).toEqual([
      { cars: 'beta', next: { serial: 22, kill: false, apps: ['Carga 0.28', 'Voz en español 0.7'] } },
    ])
    // the newest stable release is also the newest for stable cars only: beta cars have r23
    expect(withdrawImpact(rows, r21, NOW).instead).toEqual([{ cars: 'stable', next: null }])
    const stable = row(24, [['carga', 29]], { channel: 'stable' })
    expect(
      withdrawImpact([stable, ...rows], stable, NOW).instead.map((i) => [i.cars, i.next?.serial])
    ).toEqual([
      ['stable', 21],
      ['beta', 23],
    ])
    expect(withdrawImpact([stable], stable, NOW).instead).toEqual([{ cars: 'all', next: null }])
    // paused: a stable car was never offered it; a beta car was
    const paused = { ...stable, rollout_cap: 0 }
    expect(withdrawImpact([paused, ...rows], paused, NOW).instead.map((i) => i.cars)).toEqual(['beta'])
  })

  it('warns when a kill switch comes back', () => {
    const kill = row(25, [], { is_kill: true })
    const after = row(26, [['carga', 30]])
    const impact = withdrawImpact([after, kill, ...rows], after, NOW)
    expect(impact.instead).toEqual([{ cars: 'beta', next: { serial: 25, kill: true, apps: [] } }])
    expect(withdrawQuestion(26, impact)).toContain('vuelven a recibir el kill switch 25')
  })

  it('writes the question', () => {
    const q = withdrawQuestion(22, withdrawImpact(rows, r22, NOW))
    expect(q).toContain('¿Retirar la versión 22?')
    expect(q).toContain('no se puede deshacer'.slice(1))
    expect(q).toContain('puede instalarla igual')
    expect(q).toContain('la versión 23 también trae Carga 0.28')
    expect(q).toContain('«release r22» en updater/withdrawn.txt')
    expect(q).not.toContain('volver a publicar')
    const q23 = withdrawQuestion(23, withdrawImpact(rows, r23, NOW))
    expect(q23).toContain('los autos beta que no instalaron la 23 reciben la 22 (Carga 0.28')
    expect(q23).toContain('volver a publicar con el mismo número de versión: Voz en español 0.8')
  })

  const step = (serial: number, after: number, apps: [string, number][], over: Partial<WithdrawRow> = {}) => {
    const r = row(serial, apps, over)
    return { ...r, manifest: r.manifest.replace(`serial ${serial}\n`, `serial ${serial}\nafter ${after}\n`) }
  }

  it('names the steps that stop with it, once, and says what happens to those cars', () => {
    const s24 = step(24, 23, [['carga', 29]])
    const s25 = step(25, 24, [['carga', 30]])
    const impact = withdrawImpact([s25, s24, ...rows], r23, NOW)
    expect(impact.cutSteps).toEqual([24, 25])
    // cars without steps never saw them: what they get instead comes from the fully contained releases only
    expect(impact.instead).toEqual([
      { cars: 'beta', next: { serial: 22, kill: false, apps: ['Carga 0.28', 'Voz en español 0.7'] } },
    ])
    expect(withdrawQuestion(23, impact)).toContain('los pasos que dependen de esta: 24, 25')
    // a step in the middle of the chain cuts only what comes after it
    expect(withdrawImpact([s25, s24, ...rows], s24, NOW)).toMatchObject({ cutSteps: [25], instead: [] })
    // an already cut step is not offered any more: it is not named again
    expect(withdrawImpact([s25, { ...s24, ...gone }, ...rows], r23, NOW).cutSteps).toEqual([])
    expect(withdrawQuestion(22, withdrawImpact(rows, r22, NOW))).not.toContain('los pasos que dependen')
  })

  it('a cut step is not listed as another release that carries the file', () => {
    // r24 (a step after r23) carries the file r23 brought: withdrawing r23 stops r24 anyway
    const s24 = step(24, 23, [
      ['tts.es', 8],
      ['carga', 31],
    ])
    expect(withdrawImpact([s24, ...rows], r23, NOW)).toMatchObject({ cutSteps: [24], alsoIn: [] })
    // a step on another chain that carries it is listed
    const other = step(24, 22, [['tts.es', 8]])
    expect(withdrawImpact([other, ...rows], r23, NOW)).toMatchObject({
      cutSteps: [],
      alsoIn: [{ serial: 24, apps: ['Voz en español 0.8'] }],
    })
  })
})

describe('steps (specs/car-updates-incremental.md)', () => {
  const stepText = MANIFEST.replace('kill 0\n', 'kill 0\nafter 41\n')

  it('reads the "after" line; without one the release is fully contained', () => {
    const r = parseManifest(stepText)
    expect('summary' in r && r.summary.after).toBe(41)
    const f = parseManifest(MANIFEST)
    expect('summary' in f && f.summary.after).toBeUndefined()
    expect(releaseAfter(stepText)).toBe(41)
    expect(releaseAfter(MANIFEST)).toBeNull()
  })

  it.each([
    ['repeated', stepText.replace('after 41\n', 'after 41\nafter 40\n')],
    ['zero', stepText.replace('after 41', 'after 0')],
    ['not a number', stepText.replace('after 41', 'after r41')],
    ['an extra field', stepText.replace('after 41', 'after 41 40')],
    ['not earlier', stepText.replace('after 41', 'after 42')],
    ['on a kill switch', stepText.replace('kill 0', 'kill 1')],
  ])('refuses an "after" line that is %s', (_n, text) => {
    expect('error' in parseManifest(text)).toBe(true)
  })

  const NOW = Date.parse('2026-12-01T00:00:00Z')
  const row = (serial: number, after: number | null, days: number, channel = 'stable') => ({
    serial,
    channel,
    is_kill: false,
    manifest: `vigo-update 1\nserial ${serial}\n${after ? `after ${after}\n` : ''}end\n`,
    expires_at: new Date(NOW + days * 86400_000).toISOString(),
  })

  it('walks the chain back to the fully contained release', () => {
    const rows = [row(22, 21, 80), row(21, 20, 70), row(20, null, 60)]
    expect(releaseChain(rows, 22).serials).toEqual([20, 21, 22])
    expect(releaseChain(rows, 20).serials).toEqual([20])
    expect(releaseChain(rows.slice(0, 2), 22).serials).toEqual([20, 21, 22]) // older than the loaded list
  })

  it('warns when a release a step still needs expires within 30 days', () => {
    const rows = [row(22, 21, 80), row(21, 20, 70), row(20, null, 10)]
    expect(chainWarning(rows, rows[0], NOW)).toContain('La versión 20 de la cadena vence el')
    expect(
      chainWarning([row(22, 21, 80), row(21, 20, 70), row(20, null, -1)], row(22, 21, 80), NOW)
    ).toContain('venció')
    expect(
      chainWarning([row(22, 21, 80), row(21, 20, 70), row(20, null, 40)], row(22, 21, 80), NOW)
    ).toBeNull()
    expect(chainWarning(rows, rows[2], NOW)).toBeNull() // not a step
  })

  it('says nothing once a later fully contained release replaces the chain for those cars', () => {
    const rows = [row(22, 21, 80), row(21, 20, 70), row(20, null, 10)]
    expect(chainWarning([row(23, null, 90), ...rows], rows[0], NOW)).toBeNull()
    // a beta release replaces nothing for stable cars
    expect(chainWarning([row(23, null, 90, 'beta'), ...rows], rows[0], NOW)).not.toBeNull()
  })

  it('says when a release the step depends on was withdrawn', () => {
    const rows = [row(22, 21, 80), row(21, 20, 70), { ...row(20, null, 60), withdrawn_at: '2026-11-30' }]
    expect(chainWarning(rows, rows[0], NOW)).toBe(
      'La versión 20 de la cadena está retirada: este paso ya no se ofrece.'
    )
    expect(cutBy(rows, rows[0])).toBe(20)
    expect(cutBy(rows, rows[2])).toBeNull()
    // the withdrawn step itself says nothing (it has its own badge)
    expect(chainWarning(rows, { ...rows[0], withdrawn_at: '2026-11-30' }, NOW)).toBeNull()
  })

  const kill = (serial: number, days = 60, channel = 'stable') => ({
    ...row(serial, null, days, channel),
    is_kill: true,
  })

  it('says when a kill switch put the step, or part of its chain, out of reach', () => {
    const rows = [row(22, 21, 80), row(21, 20, 70), row(20, null, 60)]
    // after the step: nobody gets it
    expect(chainWarning([kill(23), ...rows], rows[0], NOW)).toContain('El kill switch 23 frenó este paso')
    // a beta kill switch after a stable step: only beta cars lose it
    expect(chainWarning([kill(23, 60, 'beta'), ...rows], rows[0], NOW)).toContain(
      'Los autos beta que no instalaron la versión 22'
    )
    // between the chain and the step (published late): a car below it never gets there
    const gap = [row(23, 21, 80), row(21, 20, 70), row(20, null, 60)]
    expect(chainWarning([kill(22), ...gap], gap[0], NOW)).toContain(
      'Los autos que no instalaron la versión 21 ya no pueden recibirla (kill switch 22)'
    )
    // an expired kill switch holds nothing back; a later full release replaces the chain
    expect(chainWarning([kill(23, -1), ...rows], rows[0], NOW)).toBeNull()
    expect(chainWarning([row(24, null, 90), kill(23), ...rows], rows[0], NOW)).toBeNull()
  })
})

describe('verifyManifestSignature', () => {
  it('accepts the Java-made signature of the exact bytes', async () => {
    expect(await verifyManifestSignature(MANIFEST, TEST_SIG, [TEST_KEY])).toBe(true)
  })

  it('refuses a one-character change, a wrong key and garbage', async () => {
    expect(
      await verifyManifestSignature(MANIFEST.replace('rollout 25', 'rollout 26'), TEST_SIG, [TEST_KEY])
    ).toBe(false)
    expect(await verifyManifestSignature(MANIFEST, TEST_SIG)).toBe(false) // not signed by the trusted keys
    expect(await verifyManifestSignature(MANIFEST, 'not base64!', [TEST_KEY])).toBe(false)
  })

  it('derToP1363 refuses malformed DER', () => {
    expect(derToP1363(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(derToP1363(new Uint8Array([0x30, 6, 0x02, 1, 1, 0x02, 1, 1, 9]))).toBeNull()
    expect(derToP1363(new Uint8Array([0x30, 6, 0x02, 1, 1, 0x02, 1, 1]))?.length).toBe(64)
  })
})

describe('rollout, phases and notices', () => {
  it('caps never raise the signed percent', () => {
    expect(effectivePercent({ rollout_percent: 25, rollout_cap: null })).toBe(25)
    expect(effectivePercent({ rollout_percent: 25, rollout_cap: 0 })).toBe(0)
    expect(effectivePercent({ rollout_percent: 25, rollout_cap: 80 })).toBe(25)
  })

  it('counts phases in Spanish', () => {
    expect(countPhases([{ phase: 'IDLE' }, { phase: 'IDLE' }, { phase: null }])).toEqual({
      'Al día': 2,
      'Sin datos': 1,
    })
  })

  it('shows a notice only when the car has an older version (or none reported)', () => {
    const n = [
      { package: 'com.waze', version_code: 100, label: 'Waze 5' },
      { package: 'com.google.android.gms', version_code: 200, label: 'GMS' },
    ]
    expect(
      pendingNotices(n, { 'com.waze': 100, 'com.google.android.gms': 150 }).map((x) => x.package)
    ).toEqual(['com.google.android.gms'])
    expect(pendingNotices(n, {})).toHaveLength(2)
  })
})

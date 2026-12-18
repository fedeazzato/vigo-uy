// Car updates (specs/car-updates.md): the signed release list the moderator page publishes, the per-car status, and
// the Google notices for "Estado del auto". The server never signs: the maintainer signs each manifest offline
// (vigo-hack updater/tools/SignManifest.java) and this page only checks the signature before publishing, so a wrong
// paste is refused early. The car verifies again with its own compiled-in keys (the real boundary).
import { supabase } from './supabaseClient'
import { appName } from './carReleaseNotes'
import { toFriendlyError } from './errors'
import type { Json, Tables } from './database.types'

export type CarReleaseRow = Tables<'car_releases'>
export type CarUpdateStatusRow = Tables<'car_update_status'>

/** The maintainer's public keys: identical to vigo-hack updater core Crypto.TRUSTED_KEYS (primary + spare, owner O1). */
export const TRUSTED_RELEASE_KEYS = [
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAENbMebmBR2dCXoCgVlX8AmUPnBlnk6t/SJ0i9J2pD7J252Q7KeibgBj1zHD5Ksm+GF4f+GUeVgoTTRTnY4rViWQ==',
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEwaoeGFe0cG6knbwuxI/Wr++JL6aIjjao/ilV/ga0b5OqyTOpbZa52Z2ZcrpZ3jq/35AlLuS7wPmT9RBTyT8vQQ==',
]

export const MANIFEST_HEADER = 'vigo-update 1'
export const GITHUB_DOWNLOAD_BASE =
  // owner 2026-11-23: release files live only in the public fedeazzato/vigo-releases repo
  /^https:\/\/github\.com\/fedeazzato\/vigo-releases\/releases\/download\/[A-Za-z0-9_.+-]+\/$/

export interface ManifestApp {
  pkg: string
  versionCode: number
  versionName: string
  /** sha256 = the hex digest the signed `file` line carries (the car checks every download against it). */
  files: { name: string; size: number; sha256: string; blob: string }[]
}

export interface ManifestNotice {
  pkg: string
  versionCode: number
  label: string
}

export interface ManifestSummary {
  serial: number
  issued: number
  expires: number
  kill: boolean
  /** A step: the release a car must have applied before this one. Absent = a fully contained release. */
  after?: number
  rolloutPercent: number
  rolloutSalt: string
  firmware: string[]
  apps: ManifestApp[]
  notices: ManifestNotice[]
}

/**
 * Reads the manifest text the way the car does (updater core Manifest.parse, structure only: the car re-checks every
 * field). Returns an error text in Spanish for the moderator, or the summary.
 */
export function parseManifest(text: string): { summary: ManifestSummary } | { error: string } {
  if (text.includes('\r'))
    return { error: 'El texto tiene saltos de línea CRLF: pegá el archivo tal cual (LF).' }
  if (!text.startsWith(MANIFEST_HEADER + '\n')) return { error: 'Falta la primera línea "vigo-update 1".' }
  if (!text.endsWith('end\n'))
    return { error: 'El manifiesto debe terminar en una línea "end" y un salto de línea.' }
  if (new TextEncoder().encode(text).length > 65536) return { error: 'El manifiesto supera 64 KB.' }
  const s: Partial<ManifestSummary> = { firmware: [], apps: [], notices: [] }
  const lines = text.split('\n').slice(1, -1)
  let cur: ManifestApp | null = null
  for (const l of lines) {
    const f = l.split(' ')
    const n = (i: number) => (/^[0-9]{1,18}$/.test(f[i] ?? '') ? Number(f[i]) : NaN)
    switch (f[0]) {
      case 'serial':
        s.serial = n(1)
        break
      case 'issued':
        s.issued = n(1)
        break
      case 'expires':
        s.expires = n(1)
        break
      case 'kill':
        s.kill = f[1] === '1'
        break
      case 'after':
        if (s.after !== undefined) return { error: 'La línea "after" está repetida.' }
        if (f.length !== 2 || !(n(1) > 0)) return { error: `Línea "after" inválida: ${l.slice(0, 60)}` }
        s.after = n(1)
        break
      case 'rollout':
        s.rolloutPercent = n(1)
        s.rolloutSalt = f[2]
        break
      case 'firmware':
        s.firmware!.push(f[1])
        break
      case 'app':
        cur = { pkg: f[1], versionCode: n(2), versionName: f[3], files: [] }
        s.apps!.push(cur)
        break
      case 'file':
        if (!cur) return { error: `Línea "file" antes de una "app": ${l}` }
        cur.files.push({ name: f[1], size: n(2), sha256: f[3] ?? '', blob: f[4] })
        break
      case 'notice':
        s.notices!.push({ pkg: f[1], versionCode: n(2), label: (f[3] ?? '').replace(/_/g, ' ') })
        break
      case 'source': // download folder (updater Manifest.java); the publish form checks it equals the folder field
        break
      case 'end':
        break
      default:
        return { error: `Línea desconocida: ${l.slice(0, 60)}` }
    }
  }
  for (const k of ['serial', 'issued', 'expires', 'rolloutPercent'] as const) {
    if (s[k] === undefined || Number.isNaN(s[k])) return { error: `Falta o es inválido: ${k}` }
  }
  if (s.kill === undefined || !s.rolloutSalt) return { error: 'Faltan "kill" o "rollout".' }
  if ((s.rolloutPercent as number) > 100) return { error: 'El porcentaje de rollout es mayor a 100.' }
  if (s.after !== undefined && s.kill) return { error: 'Un kill switch no puede ser un paso ("after").' }
  if (s.after !== undefined && s.after >= (s.serial as number))
    return { error: 'La línea "after" tiene que nombrar una versión anterior.' }
  return { summary: s as ManifestSummary }
}

// ---- steps (specs/car-updates-incremental.md) ----

/** The release a step comes after, from its signed text; null for a fully contained one. */
export function releaseAfter(manifest: string): number | null {
  const m = /^after ([0-9]{1,15})$/m.exec(manifest)
  return m ? Number(m[1]) : null
}

type ChainRow = Pick<CarReleaseRow, 'serial' | 'manifest' | 'expires_at' | 'channel' | 'is_kill'> & {
  /** Missing before migration 0088. */
  withdrawn_at?: string | null
}

/** A release's chain, oldest first: the fully contained release it starts at, then each step up to this one. */
export function releaseChain<T extends ChainRow>(
  rows: T[],
  serial: number
): { serials: number[]; links: T[] } {
  const serials: number[] = []
  const links: T[] = []
  let at: number | null = serial
  while (at !== null) {
    serials.unshift(at)
    const row = rows.find((r) => r.serial === at)
    if (!row) break // older than the loaded list
    links.unshift(row)
    const after = releaseAfter(row.manifest)
    at = after !== null && after < at ? after : null
  }
  return { serials, links }
}

/** The withdrawn release a step depends on: such a step is offered to no car. null = none. */
export function cutBy(rows: ChainRow[], row: ChainRow): number | null {
  const links = releaseChain(rows, row.serial).links
  return links.find((r) => r.serial !== row.serial && r.withdrawn_at)?.serial ?? null
}

/**
 * The newest live kill switch after `serial` among those cars of `channel` see (beta cars see every one, stable cars the
 * stable ones). No car is offered anything older than a kill switch it sees.
 */
function killAfter(rows: ChainRow[], serial: number, channel: string, now: number): ChainRow | null {
  const kills = rows.filter(
    (r) =>
      r.is_kill &&
      r.serial > serial &&
      Date.parse(r.expires_at) > now &&
      (channel === 'beta' || r.channel === 'stable')
  )
  return kills.sort((a, b) => b.serial - a.serial)[0] ?? null
}

/** How long a release that a chain still needs should have to live (the release tool asks the same). */
export const CHAIN_WARN_DAYS = 30

/**
 * A warning for a step cars may still need: a release it depends on was withdrawn, a kill switch put the step or part of its
 * chain out of reach, or a release of the chain expires soon or has expired; nothing once a later fully contained release
 * replaces the chain for those cars. null = nothing to say.
 */
export function chainWarning(rows: ChainRow[], row: ChainRow, now: number = Date.now()): string | null {
  if (releaseAfter(row.manifest) === null || row.withdrawn_at) return null
  if (Date.parse(row.expires_at) <= now) return null // the step itself is no longer offered
  const gone = cutBy(rows, row)
  if (gone !== null) return `La versión ${gone} de la cadena está retirada: este paso ya no se ofrece.`
  const replaced = rows.some(
    (r) =>
      r.serial > row.serial &&
      !r.is_kill &&
      !r.withdrawn_at &&
      releaseAfter(r.manifest) === null &&
      (row.channel === 'beta' || r.channel === 'stable') &&
      Date.parse(r.expires_at) > now
  )
  if (replaced) return null
  const stopped = killAfter(rows, row.serial, row.channel, now)
  if (stopped)
    return `El kill switch ${stopped.serial} frenó este paso: ya no se ofrece. Publicá una versión completa y después volvé a publicar el paso.`
  const links = releaseChain(rows, row.serial).links
  // any kill switch above the base of the chain (a beta one stops beta cars even on a stable step)
  const above = links.length > 0 ? killAfter(rows, links[0].serial, 'beta', now) : null
  const out = above ? links.filter((r) => r.serial < above.serial).pop() : undefined
  if (above && out) {
    const who = row.channel === 'stable' && above.channel === 'beta' ? 'Los autos beta' : 'Los autos'
    return `${who} que no instalaron la versión ${out.serial} ya no pueden recibirla (kill switch ${above.serial}): publicá una versión completa.`
  }
  const soon = links
    .filter((r) => Date.parse(r.expires_at) - now < CHAIN_WARN_DAYS * 86400_000)
    .sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at))[0]
  if (!soon) return null
  const when = new Date(soon.expires_at).toLocaleDateString('es-UY')
  return Date.parse(soon.expires_at) <= now
    ? `La versión ${soon.serial} de la cadena venció el ${when}: los autos que no la instalaron quedan frenados. Publicá una versión completa.`
    : `La versión ${soon.serial} de la cadena vence el ${when}: publicá una versión completa antes.`
}

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> | null {
  try {
    const bin = atob(b64.trim())
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

/** DER ECDSA signature (Java SHA256withECDSA) to the 64-byte r||s form WebCrypto verifies. null when malformed. */
export function derToP1363(der: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (der.length < 8 || der[0] !== 0x30) return null
  let i = 2
  if (der[1] & 0x80) i = 2 + (der[1] & 0x7f)
  const out = new Uint8Array(64)
  for (let part = 0; part < 2; part++) {
    if (der[i] !== 0x02) return null
    const len = der[i + 1]
    let v = der.subarray(i + 2, i + 2 + len)
    if (v.length !== len) return null
    while (v.length > 32 && v[0] === 0) v = v.subarray(1)
    if (v.length > 32) return null
    out.set(v, part * 32 + (32 - v.length))
    i += 2 + len
  }
  return i === der.length ? out : null
}

/** True when `signatureB64` (DER, base64, as SignManifest prints it) signs the exact manifest bytes with a trusted key. */
export async function verifyManifestSignature(
  manifest: string,
  signatureB64: string,
  keys: string[] = TRUSTED_RELEASE_KEYS
): Promise<boolean> {
  const der = b64ToBytes(signatureB64)
  const sig = der ? derToP1363(der) : null
  if (!sig) return false
  const data = new TextEncoder().encode(manifest)
  for (const k of keys) {
    try {
      const spki = b64ToBytes(k)
      if (!spki) continue
      const key = await crypto.subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
        'verify',
      ])
      if (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, data)) return true
    } catch {
      // try the next key
    }
  }
  return false
}

/** Effective rollout percent: the signed one, capped by the server-side withhold. */
export function effectivePercent(r: Pick<CarReleaseRow, 'rollout_percent' | 'rollout_cap'>): number {
  return r.rollout_cap == null ? r.rollout_percent : Math.min(r.rollout_percent, r.rollout_cap)
}

export const PHASE_LABEL: Record<string, string> = {
  IDLE: 'Al día',
  STAGING: 'Descargando',
  STAGED: 'Lista para instalar',
  APPLYING: 'Instalando',
  TRIAL: 'Probando la actualización',
  ROLLING_BACK: 'Volviendo a la versión anterior',
}

export function phaseLabel(phase: string | null): string {
  return phase ? (PHASE_LABEL[phase] ?? phase) : 'Sin datos'
}

/** Counts per phase (moderator summary); cars that never checked count as "Sin datos". */
export function countPhases(rows: { phase: string | null }[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) {
    const k = phaseLabel(r.phase)
    out[k] = (out[k] ?? 0) + 1
  }
  return out
}

export interface CarUpdateAdminRow {
  vehicle_id: string
  members: string | null
  beta: boolean
  channel: string | null
  firmware: string | null
  installed: Json
  phase: string | null
  last_line: string | null
  serial: number | null
  offered_serial: number | null
  checked_at: string | null
  reported_at: string | null
  /** Missing before migration 0091. */
  applied?: number | null
  accepts_after?: boolean | null
}

/** The newest releases; the default is enough to follow every chain still alive (releases live 90 days). */
export async function fetchReleases(limit = 100): Promise<{ rows: CarReleaseRow[]; error: string | null }> {
  if (!supabase) return { rows: [], error: null }
  const { data, error } = await supabase
    .from('car_releases')
    .select('*')
    .order('serial', { ascending: false })
    .limit(limit)
  return { rows: data ?? [], error: error ? toFriendlyError(error) : null }
}

// ---- withdraw (specs/car-release-withdraw.md) ----

export type WithdrawRow = Pick<
  CarReleaseRow,
  'serial' | 'channel' | 'is_kill' | 'manifest' | 'expires_at' | 'rollout_percent' | 'rollout_cap'
> & {
  /** Missing before migration 0088. */
  withdrawn_at?: string | null
}

/** The "app" lines of a manifest: "package versionCode" → the name owners know and the version name. */
function appFiles(manifest: string): Map<string, string> {
  return new Map(
    [...manifest.matchAll(/^app (\S+) ([0-9]+) (\S+) \S+$/gm)].map((m) => [
      `${m[1]} ${m[2]}`,
      `${appName(m[1])} ${m[3]}`,
    ])
  )
}

export interface WithdrawNext {
  /** The cars for which the withdrawn release was the newest one. */
  cars: 'all' | 'stable' | 'beta'
  /** The newest release left for them; null = none. */
  next: { serial: number; kill: boolean; apps: string[] } | null
}

export interface WithdrawImpact {
  /** File versions that no other release (withdrawn ones aside) carries: they cannot be published again. */
  lost: string[]
  /** Releases still offered that carry a file version first published in this one (the cut steps aside). */
  alsoIn: { serial: number; apps: string[] }[]
  /** Steps that stop being offered because they depend on this release. */
  cutSteps: number[]
  /** What cars get instead, when they would stop being offered this release. */
  instead: WithdrawNext[]
}

/** What the publisher should know before withdrawing `row`. `rows` = every published release. */
export function withdrawImpact(
  rows: WithdrawRow[],
  row: WithdrawRow,
  now: number = Date.now()
): WithdrawImpact {
  const mine = appFiles(row.manifest)
  const others = rows.filter((r) => r.serial !== row.serial && !r.is_kill)
  // a step that depends on a withdrawn release is offered to no car (car_update_check)
  const offered = (r: WithdrawRow) =>
    !r.withdrawn_at && Date.parse(r.expires_at) > now && cutBy(rows, r) === null
  const cutSteps = others
    .filter(
      (r) =>
        offered(r) &&
        r.serial > row.serial &&
        releaseAfter(r.manifest) !== null &&
        killAfter(rows, r.serial, r.channel, now) === null &&
        releaseChain(rows, r.serial).serials.includes(row.serial)
    )
    .map((r) => r.serial)
    .sort((a, b) => a - b)
  const kept = new Set(others.filter((r) => !r.withdrawn_at).flatMap((r) => [...appFiles(r.manifest).keys()]))
  const earlier = new Set(
    others.filter((r) => r.serial < row.serial).flatMap((r) => [...appFiles(r.manifest).keys()])
  )
  const added = [...mine].filter(([file]) => !earlier.has(file))

  const alsoIn = others
    .filter((r) => offered(r) && !cutSteps.includes(r.serial))
    .map((r) => {
      const has = appFiles(r.manifest)
      return { serial: r.serial, apps: added.filter(([file]) => has.has(file)).map(([, label]) => label) }
    })
    .filter((r) => r.apps.length > 0)
    .sort((a, b) => a.serial - b.serial)

  // as car-device chooses: a stable car takes stable releases it is not held back from, a beta car takes any of them. A car
  // without steps only ever sees fully contained releases and kill switches
  const newestFor = (sees: (r: WithdrawRow) => boolean, without?: number) =>
    rows
      .filter((r) => offered(r) && releaseAfter(r.manifest) === null && sees(r) && r.serial !== without)
      .sort((a, b) => b.serial - a.serial)[0]
  const groups = [
    ['stable', (r: WithdrawRow) => r.channel === 'stable' && (r.is_kill || effectivePercent(r) > 0)],
    ['beta', () => true],
  ] as const
  const instead: WithdrawNext[] = []
  for (const [cars, sees] of groups) {
    if (newestFor(sees)?.serial !== row.serial) continue
    const n = newestFor(sees, row.serial)
    const next = n ? { serial: n.serial, kill: n.is_kill, apps: [...appFiles(n.manifest).values()] } : null
    const same = instead.find((i) => i.next?.serial === next?.serial)
    if (same) same.cars = 'all'
    else instead.push({ cars, next })
  }

  return {
    lost: [...mine].filter(([file]) => !kept.has(file)).map(([, label]) => label),
    alsoIn,
    cutSteps,
    instead,
  }
}

const CARS: Record<WithdrawNext['cars'], string> = {
  all: 'los autos',
  stable: 'los autos estables',
  beta: 'los autos beta',
}

/** The question asked before withdrawing: one paragraph per thing to know. */
export function withdrawQuestion(serial: number, impact: WithdrawImpact): string {
  const parts = [
    `¿Retirar la versión ${serial}? Ningún auto la va a recibir de acá en adelante, tampoco los beta. No se puede deshacer.`,
    'Lo que ya está en un auto no cambia. Si la instaló, se queda así (el kill switch solo la deshace mientras está a prueba, los primeros 15 minutos). Si la descargó y todavía no la instaló, puede instalarla igual: para frenarlo, publicá el kill switch. Para corregir una app, publicala arreglada con un número de versión más alto.',
  ]
  for (const { cars, next } of impact.instead) {
    if (!next) parts.push(`Después no queda ninguna versión para ofrecerles a ${CARS[cars]}.`)
    else if (next.kill)
      parts.push(
        `Ojo: ${CARS[cars]} que no instalaron la ${serial} vuelven a recibir el kill switch ${next.serial}: quedan frenados hasta que publiques una versión más nueva.`
      )
    else
      parts.push(
        `Después, ${CARS[cars]} que no instalaron la ${serial} reciben la ${next.serial}${next.apps.length > 0 ? ` (${next.apps.join(', ')})` : ''}.`
      )
  }
  if (impact.cutSteps.length > 0)
    parts.push(
      `También dejan de ofrecerse los pasos que dependen de esta: ${impact.cutSteps.join(', ')}. Los autos que ya la instalaron siguen como están y salen con la próxima versión completa.`
    )
  for (const r of impact.alsoIn)
    parts.push(
      `Ojo: la versión ${r.serial} también trae ${r.apps.join(', ')}. Si el problema es eso, retirá también la ${r.serial}.`
    )
  if (impact.lost.length > 0)
    parts.push(
      `No vas a poder volver a publicar con el mismo número de versión: ${impact.lost.join(', ')} (aunque no tengan ningún problema).`
    )
  parts.push(
    `Después, en la laptop, anotá «release r${serial}» en updater/withdrawn.txt y guardá el cambio (commit).`
  )
  return parts.join('\n\n')
}

export async function withdrawRelease(id: string): Promise<string | null> {
  if (!supabase) return 'Sin conexión con el servidor.'
  const { error } = await supabase.rpc('admin_withdraw_car_release', { p_release: id })
  return error ? toFriendlyError(error) : null
}

// ---- promote a beta to stable (specs/car-release-promote.md) ----

/**
 * The apps a release brings with its chain (the fully contained base and each step up to it), newest version per package,
 * and the files lines of each. `missing` names a release of the chain that is not in `rows` (then the files are incomplete).
 */
export function releaseFiles(
  rows: Pick<CarReleaseRow, 'serial' | 'manifest' | 'expires_at' | 'channel' | 'is_kill'>[],
  serial: number
): { apps: ManifestApp[]; firmware: string[]; missing: number | null } {
  const { serials, links } = releaseChain(rows, serial)
  const byPkg = new Map<string, ManifestApp>()
  let firmware: string[] = []
  for (const r of links) {
    const p = parseManifest(r.manifest)
    if (!('summary' in p)) continue
    for (const a of p.summary.apps) byPkg.set(a.pkg, a)
    if (p.summary.firmware.length > 0) firmware = p.summary.firmware
  }
  const missing = serials.length > links.length ? serials[0] : null
  return { apps: [...byPkg.values()], firmware, missing }
}

export interface PromotionCheck {
  /** True only when the paste brings exactly the beta's files: the only case the page calls a promotion. */
  promotion: boolean
  /** Files lines in the pasted manifest. */
  files: number
  /** What differs, one line each, in Spanish. */
  differences: string[]
}

/** Compares a pasted manifest with the files of beta `betaSerial` (apps from `releaseFiles`), by size and sha256. */
export function compareForPromotion(
  beta: { serial: number; apps: ManifestApp[]; firmware: string[] },
  promo: ManifestSummary
): PromotionCheck {
  const diff: string[] = []
  if (promo.kill) diff.push('Es un kill switch, no una versión con archivos.')
  if (promo.after !== undefined)
    diff.push(`Es un paso (después de la ${promo.after}): para estable hace falta una versión completa.`)
  if (promo.serial <= beta.serial)
    diff.push(
      `El número de versión (${promo.serial}) tiene que ser mayor que el de la beta (${beta.serial}).`
    )
  const label = (a: ManifestApp) => `${appName(a.pkg)} ${a.versionName}`
  const mine = new Map(promo.apps.map((a) => [a.pkg, a]))
  const theirs = new Map(beta.apps.map((a) => [a.pkg, a]))
  for (const b of beta.apps) {
    const p = mine.get(b.pkg)
    if (!p) {
      diff.push(`Falta ${label(b)}.`)
      continue
    }
    if (p.versionCode !== b.versionCode) {
      diff.push(`${appName(b.pkg)}: la beta trae ${b.versionName}, el manifiesto ${p.versionName}.`)
      continue
    }
    const pf = new Map(p.files.map((f) => [f.name, f]))
    for (const bf of b.files) {
      const f = pf.get(bf.name)
      if (!f) diff.push(`${label(b)}: falta el archivo ${bf.name}.`)
      else if (f.size !== bf.size) diff.push(`${label(b)}: ${bf.name} cambia de tamaño.`)
      else if (f.sha256.toLowerCase() !== bf.sha256.toLowerCase())
        diff.push(`${label(b)}: ${bf.name} cambia de huella (sha256).`)
    }
    const bNames = new Set(b.files.map((f) => f.name))
    for (const f of p.files)
      if (!bNames.has(f.name)) diff.push(`${label(p)}: el archivo ${f.name} no está en la beta.`)
  }
  for (const p of promo.apps) if (!theirs.has(p.pkg)) diff.push(`${label(p)} no está en la beta.`)
  if (promo.firmware.join(' ') !== beta.firmware.join(' ')) diff.push('Cambian las líneas de firmware.')
  return {
    promotion: diff.length === 0 && promo.apps.length > 0,
    files: promo.apps.reduce((n, a) => n + a.files.length, 0),
    differences:
      diff.length === 0 && promo.apps.length === 0 ? ['El manifiesto no trae ningún archivo.'] : diff,
  }
}

/** A car that reported going back from release `serial` (the rule car_update_report notifies by, 0059). */
export function isRollback(
  car: Pick<CarUpdateAdminRow, 'serial' | 'phase' | 'last_line'>,
  serial: number
): boolean {
  return car.serial === serial && (car.phase === 'ROLLING_BACK' || /^rollback/i.test(car.last_line ?? ''))
}

export interface RollbackNotice {
  title: string
  created_at: string
}

/** How recent a rollback must be to ask for a confirmation before promoting. */
export const ROLLBACK_WARN_DAYS = 7
const DAY = 86400_000

export interface BetaRecord {
  ageDays: number
  expiresInDays: number
  betaCars: number
  /** Beta cars that report this release or a newer one (and are not going back from it). */
  have: number
  rollbacks: number
  /** A rollback of this release seen in the last ROLLBACK_WARN_DAYS days. */
  recentRollback: boolean
  /** Beta cars on an older release or none, and the oldest last check among them. */
  notYet: number
  notYetOldestCheck: string | null
}

/** How a beta release did on the beta cars (admin_list_car_updates rows + the moderator's own rollback notices). */
export function betaRecord(
  release: Pick<CarReleaseRow, 'serial' | 'created_at' | 'expires_at'>,
  cars: CarUpdateAdminRow[],
  notices: RollbackNotice[],
  now: number = Date.now()
): BetaRecord {
  const s = release.serial
  const beta = cars.filter((c) => c.beta)
  const back = cars.filter((c) => isRollback(c, s))
  const have = beta.filter((c) => c.serial != null && c.serial >= s && !isRollback(c, s))
  const notYet = beta.filter((c) => c.serial == null || c.serial < s)
  const mine = notices.filter((n) => n.title.endsWith(`(serial ${s})`))
  // "Rollback en N autos (serial S)": N counts the cars at the time of the notice
  const noticed = Math.max(0, ...mine.map((n) => Number(/Rollback en (\d+)/.exec(n.title)?.[1] ?? 1)))
  const recent = (iso: string | null) => !!iso && now - Date.parse(iso) < ROLLBACK_WARN_DAYS * DAY
  const checks = notYet.map((c) => c.checked_at).filter((x): x is string => !!x)
  return {
    ageDays: Math.max(0, Math.floor((now - Date.parse(release.created_at)) / DAY)),
    expiresInDays: Math.ceil((Date.parse(release.expires_at) - now) / DAY),
    betaCars: beta.length,
    have: have.length,
    rollbacks: Math.max(back.length, noticed),
    recentRollback: back.some((c) => recent(c.reported_at)) || mine.some((n) => recent(n.created_at)),
    notYet: notYet.length,
    notYetOldestCheck: checks.length > 0 ? checks.sort()[0] : null,
  }
}

/** The moderator's own rollback notices of the last 30 days; any error reads as none (the record still shows the cars). */
export async function fetchRollbackNotices(): Promise<RollbackNotice[]> {
  if (!supabase) return []
  try {
    const { data, error } = await supabase
      .from('notifications')
      .select('title, created_at')
      .eq('kind', 'car_rollback')
      .gte('created_at', new Date(Date.now() - 30 * DAY).toISOString())
    return error || !data ? [] : data
  } catch {
    return []
  }
}

export async function fetchCarUpdates(): Promise<{ rows: CarUpdateAdminRow[]; error: string | null }> {
  if (!supabase) return { rows: [], error: null }
  const { data, error } = await supabase.rpc('admin_list_car_updates')
  return { rows: data ?? [], error: error ? toFriendlyError(error) : null }
}

/** The server asks the publisher to confirm (a fully contained release over apps that went out as steps). */
export const CONFIRM_PREFIX = 'Confirmación necesaria:'
export const STEPS_NOT_READY =
  'El servidor todavía no admite versiones por pasos (falta aplicar la migración 0091). No se publicó nada.'

export async function publishRelease(args: {
  channel: 'stable' | 'beta'
  manifest: string
  signature: string
  downloadBase: string
  note: string
  /** Reach limit set in the same step: null = none, 0 = paused, n = at most n %. */
  cap?: number | null
  /** A step: the manifest's "after" line. */
  after?: number
  /** The publisher confirms what the server asked about (CONFIRM_PREFIX). */
  confirm?: boolean
}): Promise<string | null> {
  if (!supabase) return 'Sin conexión con el servidor.'
  const { error } = await supabase.rpc('admin_publish_car_release', {
    p_channel: args.channel,
    p_manifest: args.manifest,
    p_signature: args.signature.trim(),
    p_download_base: args.downloadBase.trim(),
    p_note: args.note,
    // sent only when set, so publishing without a limit also works before migration 0087
    ...(args.cap === null || args.cap === undefined ? {} : { p_cap: args.cap }),
    // a step is published only through a function that knows steps (0091): an older database has none and refuses
    ...(args.after === undefined ? {} : { p_after: args.after }),
    ...(args.confirm ? { p_confirm: true } : {}),
  })
  if (!error) return null
  if (args.after !== undefined && error.code === 'PGRST202') return STEPS_NOT_READY
  return toFriendlyError(error)
}

export async function setReleaseCap(id: string, cap: number | null): Promise<string | null> {
  if (!supabase) return 'Sin conexión con el servidor.'
  // null = no cap; the generated RPC arg type omits null
  const { error } = await supabase.rpc('admin_set_car_release_cap', { p_release: id, p_cap: cap as number })
  return error ? toFriendlyError(error) : null
}

export async function setCarBeta(vehicleId: string, beta: boolean): Promise<string | null> {
  if (!supabase) return 'Sin conexión con el servidor.'
  const { error } = await supabase.rpc('admin_set_car_beta', { p_vehicle: vehicleId, p_beta: beta })
  return error ? toFriendlyError(error) : null
}

// ---- "Estado del auto" (members) ----

export interface GoogleNotice {
  package: string
  version_code: number
  label: string
}

/** Google apps we watch for "Estado del auto" (owner O6), with the names owners know. */
export const GOOGLE_APP_NAMES: Record<string, string> = {
  'com.google.android.gms': 'Servicios de Google Play',
  'com.waze': 'Waze',
}

/** The member's own car update row (RLS); null when there is none or before migration 0059. */
export async function fetchMyCarUpdate(): Promise<CarUpdateStatusRow | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.from('car_update_status').select('*').limit(1).maybeSingle()
    return error ? null : data
  } catch {
    return null
  }
}

export async function fetchUpdateNotices(): Promise<GoogleNotice[]> {
  if (!supabase) return []
  try {
    const { data, error } = await supabase.rpc('car_update_notices')
    return error || !data ? [] : data
  } catch {
    return []
  }
}

/** The notices whose versionCode is newer than what the car reported installed (unknown installed = shown). */
export function pendingNotices(notices: GoogleNotice[], installed: Json | null | undefined): GoogleNotice[] {
  const inst =
    installed && typeof installed === 'object' && !Array.isArray(installed)
      ? (installed as Record<string, Json>)
      : {}
  return notices.filter((n) => {
    const v = inst[n.package]
    return typeof v !== 'number' || v < n.version_code
  })
}

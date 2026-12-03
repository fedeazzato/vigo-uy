// Car data manifests (specs/car-data-manifests.md): the second signed stream next to the car releases, header "vigo-data 1".
// Like a release, the maintainer signs it offline and this page only checks the signature before publishing (verifyManifestSignature,
// the same trusted keys); the car checks it again, and the car alone decides what a kit may change. The kit names are opaque ids here.
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import { GITHUB_DOWNLOAD_BASE } from './carReleases'
import type { Tables } from './database.types'

export type CarDataManifestRow = Tables<'car_data_manifests'>

export const DATA_MANIFEST_HEADER = 'vigo-data 1'
/** The name under which a car says it understands data manifests (update_check "formats"). */
export const DATA_FORMAT = 'data'

export interface DataManifestKit {
  id: string
  revision: number
  files: number
}

export interface DataManifestSummary {
  serial: number
  issued: number
  expires: number
  kill: boolean
  rolloutPercent: number
  rolloutSalt: string
  firmware: string[]
  /** The signed download folder, when the manifest has one. */
  source?: string
  kits: DataManifestKit[]
}

const NUM = /^[0-9]{1,18}$/
const TOKEN = /^[A-Za-z0-9._+-]{1,64}$/
const KIT_ID = /^[a-z][a-z0-9-]{0,31}$/

/**
 * Reads a data manifest the way the server and the car do (structure only: the car re-checks every field against the kit table
 * that only it has). Returns a Spanish error for the moderator, or the summary.
 */
export function parseDataManifest(text: string): { summary: DataManifestSummary } | { error: string } {
  const bad = (what: string) => ({ error: `Manifiesto de datos inválido: ${what}.` })
  if (text.includes('\r')) return { error: 'El texto tiene saltos de línea CRLF: pegá el archivo tal cual (LF).' }
  if (!text.startsWith(DATA_MANIFEST_HEADER + '\n')) return { error: 'Falta la primera línea "vigo-data 1".' }
  if (!text.endsWith('\nend\n')) return { error: 'El manifiesto debe terminar en una línea "end" y un salto de línea.' }
  if (new TextEncoder().encode(text).length > 65536) return { error: 'El manifiesto supera 64 KB.' }
  if (/[^\n -~]/.test(text)) return bad('solo texto ASCII con saltos de línea LF')
  const lines = text.split('\n').slice(1, -2) // header off; "end" and the empty tail off
  const seen = new Set<string>()
  const s: Partial<DataManifestSummary> = { firmware: [], kits: [] }
  let kill: boolean | undefined
  let filesInKit = 0
  let total = 0
  for (const l of lines) {
    if (l.length > 1024) return bad('línea demasiado larga')
    const f = l.split(' ')
    if (['serial', 'issued', 'expires', 'kill', 'rollout', 'source'].includes(f[0])) {
      if (seen.has(f[0])) return bad(`la línea "${f[0]}" está repetida`)
      seen.add(f[0])
    }
    switch (f[0]) {
      case 'serial':
      case 'issued':
      case 'expires':
        if (f.length !== 2 || !NUM.test(f[1])) return bad(`la línea "${f[0]}"`)
        s[f[0]] = Number(f[1])
        break
      case 'kill':
        if (f.length !== 2 || (f[1] !== '0' && f[1] !== '1')) return bad('la línea "kill"')
        kill = f[1] === '1'
        break
      case 'rollout':
        if (f.length !== 3 || !/^[0-9]{1,3}$/.test(f[1]) || Number(f[1]) > 100 || !TOKEN.test(f[2]))
          return bad('la línea "rollout"')
        s.rolloutPercent = Number(f[1])
        s.rolloutSalt = f[2]
        break
      case 'firmware':
        if (f.length !== 2 || !TOKEN.test(f[1])) return bad('la línea "firmware"')
        s.firmware!.push(f[1])
        break
      case 'source':
        if (f.length !== 2 || !GITHUB_DOWNLOAD_BASE.test(f[1]) || f[1].includes('..'))
          return bad(
            'la línea "source" tiene que ser https://github.com/fedeazzato/vigo-releases/releases/download/<tag>/'
          )
        s.source = f[1]
        break
      case 'kit':
        if (f.length !== 3 || !KIT_ID.test(f[1]) || !/^[0-9]{1,6}$/.test(f[2]) || Number(f[2]) < 1)
          return bad('la línea "kit"')
        if (s.kits!.length > 0 && filesInKit === 0) return bad('un kit sin archivos')
        s.kits!.push({ id: f[1], revision: Number(f[2]), files: 0 })
        filesInKit = 0
        break
      case 'file':
        if (s.kits!.length === 0) return bad('una línea "file" antes de un "kit"')
        if (f.length < 7 || f.some((x) => x === '')) return bad('la línea "file"')
        s.kits![s.kits!.length - 1].files++
        filesInKit++
        total++
        break
      default:
        return bad(`línea desconocida "${l.slice(0, 40)}"`)
    }
  }
  for (const k of ['serial', 'issued', 'expires'] as const) {
    if (s[k] === undefined) return bad('faltan serial, issued, expires, kill o rollout')
  }
  if (kill === undefined || s.rolloutPercent === undefined) return bad('faltan serial, issued, expires, kill o rollout')
  if ((s.serial as number) < 1) return bad('el serial tiene que ser mayor que 0')
  if ((s.expires as number) <= (s.issued as number)) return bad('vence antes de emitirse')
  if (s.kits!.length === 0 || total === 0 || filesInKit === 0) return bad('tiene que traer al menos un kit con archivos')
  s.kill = kill
  return { summary: s as DataManifestSummary }
}

/** Is a data manifest still offered to cars? Not withdrawn and not expired. */
export function dataLive(r: Pick<CarDataManifestRow, 'withdrawn_at' | 'expires_at'>, now: number = Date.now()): boolean {
  return !r.withdrawn_at && Date.parse(r.expires_at) > now
}

/** The table of 0095 is missing on this database (the site was deployed before the migration). */
function tableMissing(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === 'PGRST205' || error.code === '42P01')
}

export async function fetchDataManifests(
  limit = 50
): Promise<{ rows: CarDataManifestRow[]; error: string | null; missing: boolean }> {
  if (!supabase) return { rows: [], error: null, missing: false }
  const { data, error } = await supabase
    .from('car_data_manifests')
    .select('*')
    .order('serial', { ascending: false })
    .limit(limit)
  if (tableMissing(error)) return { rows: [], error: null, missing: true }
  return { rows: data ?? [], error: error ? toFriendlyError(error) : null, missing: false }
}

export const DATA_NOT_READY =
  'El servidor todavía no admite manifiestos de datos (falta aplicar la migración 0095). No se publicó nada.'

export async function publishDataManifest(args: {
  channel: 'stable' | 'beta'
  manifest: string
  signature: string
  note: string
}): Promise<string | null> {
  if (!supabase) return 'Sin conexión con el servidor.'
  const { error } = await supabase.rpc('admin_publish_car_data', {
    p_channel: args.channel,
    p_manifest: args.manifest,
    p_signature: args.signature.trim(),
    p_note: args.note,
  })
  if (!error) return null
  if (error.code === 'PGRST202') return DATA_NOT_READY
  return toFriendlyError(error)
}

export async function withdrawDataManifest(id: string): Promise<string | null> {
  if (!supabase) return 'Sin conexión con el servidor.'
  const { error } = await supabase.rpc('admin_withdraw_car_data', { p_id: id })
  return error ? toFriendlyError(error) : null
}

/** How many linked cars understand data manifests, and how many do not. null = not available (before 0095, or no connection). */
export async function fetchDataCounts(): Promise<{ cars: number; withData: number } | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.rpc('admin_car_data_counts')
    const row = Array.isArray(data) ? data[0] : null
    return error || !row ? null : { cars: row.cars, withData: row.with_data }
  } catch {
    return null
  }
}

/** The question asked before withdrawing a data manifest. `others` = the published data manifests. */
export function dataWithdrawQuestion(
  row: Pick<CarDataManifestRow, 'serial' | 'channel'>,
  others: CarDataManifestRow[]
): string {
  const parts = [
    `Retirar el manifiesto de datos ${row.serial}: dejará de ofrecerse a todos los autos, también a los beta. No se puede deshacer: para reemplazarlo hay que publicar uno más nuevo.`,
    'Un auto que ya lo descargó o lo aplicó se queda como está: para devolverle lo que tenía, publicá un manifiesto más nuevo o el kill switch.',
  ]
  // what the cars that saw it get instead: the next older one they may take (a beta manifest was seen by beta cars only)
  const instead = others
    .filter((r) => r.serial < row.serial && dataLive(r) && (row.channel === 'beta' || r.channel === 'stable'))
    .sort((a, b) => b.serial - a.serial)[0]
  parts.push(
    instead
      ? `Los autos que lo recibían pasan a ver el manifiesto ${instead.serial}${instead.is_kill ? ' (un kill switch)' : ''}.`
      : 'Después no queda ningún manifiesto de datos para ofrecer.'
  )
  return parts.join('\n\n')
}

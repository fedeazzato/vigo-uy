// Problem reports sent by the Windows installer (specs/installer-reports.md, issue #180): confirm a sign-in code, list the connected
// installers, list / read / download / delete the reports. Migration 0099 holds the rules (who reads, the limits); the Edge Function
// `installer-report` takes the uploads. Every read error, including the migration not being applied yet, is an answer the page can show;
// nothing throws.
//
// The generated database types do not know these tables until `npm run gen:types` has run after the migration is applied, so the calls go
// through a small hand-written interface (switch to the typed client in the commit that regenerates the types).
import { supabase } from './supabaseClient'
import { gunzipBase64, joinParts, ReportTooLargeError } from './carDiagnostics'
import { isValidPairingCode, normalizePairingCode } from './carLink'

export const INSTALLER_PATH = '/mi-vigo/instalador'
/** Days a confirmed sign-in lets the installer send reports (migration 0099). */
export const SIGN_IN_DAYS = 30
/** New reports one account can send per 24 hours (migration 0099). */
export const REPORTS_PER_DAY = 3
/** Days a report is kept (migration 0099). */
export const KEEP_DAYS = 90

interface Failure {
  message: string
}
interface Query extends PromiseLike<{ data: unknown; error: Failure | null }> {
  select(columns: string): Query
  eq(column: string, value: string): Query
  in(column: string, values: string[]): Query
  order(column: string, options: { ascending: boolean }): Query
  limit(count: number): Query
  delete(): Query
}
interface Client {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: Failure | null }>
  from(table: string): Query
  functions: { invoke(name: string, options: { method: 'POST' }): PromiseLike<unknown> }
}
const client = (): Client | null => supabase as unknown as Client | null

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

// ---- the sign-in ---------------------------------------------------------------------------------------------------------------------

/** What people paste or type: "k7q2m9", "K7Q-2M9", or the whole link the installer opened (".../#/mi-vigo/instalador?c=K7Q2M9"). */
export const normalizeSignInCode = normalizePairingCode
export const isValidSignInCode = isValidPairingCode

export const INVALID_CODE_MESSAGE = 'Código no válido o vencido. Pedí otro en el instalador.'

/** The sentence next to «Permitir» (the counter-measure of the known risk: someone sends a link with their own code). */
export const ALLOW_WARNING = `Tocá «Permitir» solo si el instalador de tu computadora muestra este mismo código. Va a poder mandar informes a tu nombre durante ${SIGN_IN_DAYS} días; no puede ver nada de tu cuenta.`

export type ClaimResult = { ok: true } | { ok: false; message: string }

/** claim_installer_sign_in: true = the installer is connected; false = unknown, used or expired code (or too many wrong tries). */
export async function claimInstallerSignIn(rawCode: string): Promise<ClaimResult> {
  const code = normalizeSignInCode(rawCode)
  if (!isValidSignInCode(code)) return { ok: false, message: INVALID_CODE_MESSAGE }
  const db = client()
  if (!db) return { ok: false, message: 'Conectar el instalador no está disponible en este momento.' }
  try {
    const { data, error } = await db.rpc('claim_installer_sign_in', { p_code: code })
    if (error) return { ok: false, message: 'No pudimos conectar el instalador. Probá de nuevo.' }
    return data === true ? { ok: true } : { ok: false, message: INVALID_CODE_MESSAGE }
  } catch {
    return { ok: false, message: 'Sin conexión con el servidor.' }
  }
}

export interface ConnectedInstaller {
  code: string
  claimedAt: string
  expiresAt: string
}

/** The caller's own connected installers (never anyone else's); `null` = the feature is not there. */
export async function fetchConnectedInstallers(): Promise<ConnectedInstaller[] | null> {
  const db = client()
  if (!db) return null
  try {
    const { data, error } = await db.rpc('my_installer_sign_ins')
    if (error || !Array.isArray(data)) return null
    return data.flatMap((row): ConnectedInstaller[] => {
      const o = record(row)
      if (!o || typeof o.code !== 'string' || typeof o.claimed_at !== 'string' || typeof o.token_expires_at !== 'string') return []
      return [{ code: o.code, claimedAt: o.claimed_at, expiresAt: o.token_expires_at }]
    })
  } catch {
    return null
  }
}

export async function disconnectInstaller(code: string): Promise<boolean> {
  const db = client()
  if (!db) return false
  try {
    const { data, error } = await db.rpc('revoke_installer_sign_in', { p_code: code })
    return !error && data === true
  } catch {
    return false
  }
}

// ---- the reports ---------------------------------------------------------------------------------------------------------------------

export interface InstallerReportRow {
  id: string
  user_id: string
  parts: number
  received: number
  bundle: string
  step: string
  ok: boolean
  windows: string
  note: string
  complete: boolean
  created_at: string
}

const COLUMNS = 'id, user_id, parts, received, bundle, step, ok, windows, note, complete, created_at'

/** The first 8 characters of the upload id: the «código del informe» the installer shows. */
export function reportCode(id: string): string {
  return id.slice(0, 8)
}

function toRow(v: unknown): InstallerReportRow[] {
  const o = record(v)
  if (!o || typeof o.id !== 'string' || typeof o.created_at !== 'string') return []
  return [
    {
      id: o.id,
      user_id: str(o.user_id),
      parts: typeof o.parts === 'number' ? o.parts : 1,
      received: typeof o.received === 'number' ? o.received : 0,
      bundle: str(o.bundle),
      step: str(o.step),
      ok: o.ok === true,
      windows: str(o.windows),
      note: str(o.note),
      complete: o.complete === true,
      created_at: o.created_at,
    },
  ]
}

/** Newest first, at most 50. `null` = the feature is not there (table missing, signed out, any error). */
export async function fetchInstallerReports(): Promise<InstallerReportRow[] | null> {
  const db = client()
  if (!db) return null
  try {
    const { data, error } = await db.from('installer_reports').select(COLUMNS).order('created_at', { ascending: false }).limit(50)
    if (error || !Array.isArray(data)) return null
    return data.flatMap(toRow)
  } catch {
    return null
  }
}

/** Display names of the accounts behind some reports, for moderators (the public profile view: id and display name only). */
export async function fetchOwnerNames(userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const db = client()
  if (!db || userIds.length === 0) return out
  try {
    const { data, error } = await db.from('public_profiles').select('id, display_name').in('id', userIds)
    if (error || !Array.isArray(data)) return out
    for (const row of data) {
      const o = record(row)
      if (o && typeof o.id === 'string' && typeof o.display_name === 'string' && o.display_name.trim()) out.set(o.id, o.display_name.trim())
    }
    return out
  } catch {
    return out
  }
}

/** What a moderator reads as «whose»: the display name, or «Cuenta» and the first 8 characters of the id. */
export function ownerLabel(userId: string, names: Map<string, string>): string {
  const name = names.get(userId)
  return name ? `Cuenta de ${name}` : `Cuenta ${userId.slice(0, 8)}`
}

export interface InstallerReportPart {
  id: string
  state: string
  why: string
}

export interface InstallerReportFile {
  name: string
  text: string
}

export interface InstallerReport {
  schema: number
  created_at: string
  bundle: string
  windows: string
  step: string
  ok: boolean
  message: string
  note: string
  parts: InstallerReportPart[]
  files: InstallerReportFile[]
}

/** The report JSON the installer built (schema 1, kind «installer»); null if it is not one. Anything odd inside is dropped. */
export function parseInstallerReport(json: string): InstallerReport | null {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return null
  }
  const o = record(raw)
  if (!o || o.schema !== 1 || o.kind !== 'installer') return null
  const parts = (Array.isArray(o.parts) ? o.parts : []).flatMap((p): InstallerReportPart[] => {
    const x = record(p)
    return x && typeof x.id === 'string' ? [{ id: x.id, state: str(x.state), why: str(x.why) }] : []
  })
  const files = (Array.isArray(o.files) ? o.files : []).flatMap((f): InstallerReportFile[] => {
    const x = record(f)
    return x && typeof x.name === 'string' ? [{ name: x.name, text: str(x.text) }] : []
  })
  return {
    schema: 1,
    created_at: str(o.created_at),
    bundle: str(o.bundle),
    windows: str(o.windows),
    step: str(o.step),
    ok: o.ok === true,
    message: str(o.message),
    note: str(o.note),
    parts,
    files,
  }
}

/**
 * Reads one report: parts -> report. `null` when it cannot be read (missing parts, bad data, no access); `'too_large'` when what it
 * unpacks to passes the cap (GUNZIP_MAX_BYTES): it is never opened.
 */
export async function fetchInstallerReport(row: Pick<InstallerReportRow, 'id' | 'parts'>): Promise<InstallerReport | 'too_large' | null> {
  const db = client()
  if (!db) return null
  try {
    const { data, error } = await db.from('installer_report_parts').select('part, data').eq('report_id', row.id).order('part', { ascending: true })
    if (error || !Array.isArray(data)) return null
    const rows = data.flatMap((p): { part: number; data: string }[] => {
      const o = record(p)
      return o && typeof o.part === 'number' && typeof o.data === 'string' ? [{ part: o.part, data: o.data }] : []
    })
    const b64 = joinParts(rows, row.parts)
    if (b64 === null) return null
    return parseInstallerReport(await gunzipBase64(b64))
  } catch (e) {
    return e instanceof ReportTooLargeError ? 'too_large' : null
  }
}

/**
 * Deletes a report (its owner, or a moderator) and asks the server to close its private GitHub issue (`diag-issues` works the queue the
 * database filled). Best effort for the second part: if it fails, the next upload closes it.
 */
export async function deleteInstallerReport(id: string): Promise<boolean> {
  const db = client()
  if (!db) return false
  try {
    const { error } = await db.from('installer_reports').delete().eq('id', id)
    if (error) return false
    void Promise.resolve(db.functions.invoke('diag-issues', { method: 'POST' })).catch(() => undefined)
    return true
  } catch {
    return false
  }
}

/** Plain text for «Descargar»: header, result, note, the parts and each file. */
export function installerReportToText(r: InstallerReport, id: string): string {
  const lines: string[] = [
    `Informe del instalador ${reportCode(id)}`,
    `Creado: ${r.created_at || '?'}`,
    `Paquete: ${r.bundle || '?'} · Windows ${r.windows || '?'}`,
    `Último paso: ${r.step || '?'} · ${r.ok ? 'bien' : 'con problemas'}`,
    ...(r.message ? [`Resultado: ${r.message}`] : []),
    `Nota: ${r.note || '(sin nota)'}`,
    '',
  ]
  for (const p of r.parts) lines.push(`  ${p.id}: ${p.state}${p.why ? ` ${p.why}` : ''}`)
  if (r.parts.length > 0) lines.push('')
  for (const f of r.files) {
    lines.push(`===== ${f.name} =====`)
    lines.push(f.text.trimEnd())
    lines.push('')
  }
  return lines.join('\n')
}

/** What the last step was, in the owner's words. */
export const STEP_LABELS: Record<string, string> = {
  instalar: 'Instalar',
  revisar: 'Revisar mi auto',
  conectar: 'Conectar',
  preparar: 'Preparar el auto',
  reiniciar: 'Reiniciar',
  pin: 'Tu PIN',
  quitar: 'Quitar todo',
  service: 'Service',
  soporte: 'Ayuda',
}

export function stepLabel(step: string): string {
  return STEP_LABELS[step] ?? (step || 'Sin paso')
}

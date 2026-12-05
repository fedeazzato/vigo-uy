// «Activar el instalador» (specs/installer-activation.md, issue #154). A signed-in account that a moderator put on the allow list
// pastes the request code the installer shows and gets a signed install code for that one car. The Edge Function
// `installer-activation` does the work (migration 0096 holds the rules); this file calls it, reads the account's own status and
// wraps the moderators' functions. Every read error -- including the function or the migration not being deployed yet -- is an
// answer the page can show; nothing throws.
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import {
  ERROR_MESSAGE,
  parseRequestCode,
  type ActivationErrorCode,
} from '../../supabase/functions/_shared/installerActivation'

export const ACTIVATION_PATH = '/mi-vigo/activar-instalador'

const NO_CONNECTION = 'Sin conexión con el servidor.'

// ---- what the page says --------------------------------------------------------------------------------------------------------

/** «19 de diciembre» for a UTC date (YYYY-MM-DD). */
export function dateInWords(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('es-UY', { day: 'numeric', month: 'long', timeZone: 'UTC' })
}

/** The line shown with a fresh code (contract 6.2, key `issued`). */
export function issuedMessage(expires: string): string {
  return `Este es tu código de instalación para ese auto. Podés usarlo para activarlo hasta el ${dateInWords(expires)}. Pegalo en el instalador.`
}

/** What the page tells about the account's cars: «Autos habilitados: 1 de 3. Podés pedir códigos para 2 más.» */
export function carsLine(carsUsed: number, maxCars: number): string {
  const left = Math.max(0, maxCars - carsUsed)
  const rest =
    left === 0
      ? 'No podés sumar otro auto, pero sí pedir un código nuevo para los que ya tenés.'
      : left === 1
        ? 'Podés sumar 1 auto más.'
        : `Podés sumar ${left} autos más.`
  return `Autos habilitados: ${carsUsed} de ${maxCars}. ${rest}`
}

// ---- the account's own status ------------------------------------------------------------------------------------------------------

export type MyActivation =
  | { allowed: false }
  | { allowed: true; revoked: boolean; maxCars: number; carsUsed: number; validityDays: number }

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)

/** my_installer_activation's JSON, checked field by field; null for anything unexpected. */
export function parseMyActivation(raw: unknown): MyActivation | null {
  const o = record(raw)
  if (!o || typeof o.allowed !== 'boolean') return null
  if (!o.allowed) return { allowed: false }
  const maxCars = count(o.max_cars)
  const carsUsed = count(o.cars_used)
  const validityDays = count(o.validity_days)
  if (typeof o.revoked !== 'boolean' || maxCars === null || carsUsed === null || validityDays === null) return null
  return { allowed: true, revoked: o.revoked, maxCars, carsUsed, validityDays }
}

/** Null when it cannot be read (before the migration is applied, or offline): the page then just lets the person ask. */
export async function fetchMyActivation(): Promise<MyActivation | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.rpc('my_installer_activation')
    if (error) return null
    return parseMyActivation(data)
  } catch {
    return null
  }
}

// ---- asking for a code ----------------------------------------------------------------------------------------------------------------

export type IssueResult =
  | { ok: true; code: string; issued: string; expires: string; days: number; carsUsed: number | null; maxCars: number | null }
  | { ok: false; error: ActivationErrorCode | 'network'; message: string }

const ERROR_CODES = Object.keys(ERROR_MESSAGE) as ActivationErrorCode[]

/** The function's answer (any status) as a result. Anything that is not the contract's shape is the generic server error. */
export function parseIssueAnswer(body: unknown): IssueResult {
  const server: IssueResult = { ok: false, error: 'server', message: ERROR_MESSAGE.server }
  const o = record(body)
  if (!o) return server
  if (o.ok === true) {
    const days = count(o.days)
    if (
      typeof o.install_code !== 'string' ||
      typeof o.issued !== 'string' ||
      typeof o.expires !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(o.expires) ||
      days === null ||
      !/^[A-Za-z2-7-]{136,200}$/.test(o.install_code)
    ) {
      return server
    }
    return { ok: true, code: o.install_code, issued: o.issued, expires: o.expires, days, carsUsed: count(o.cars_used), maxCars: count(o.max_cars) }
  }
  const error = ERROR_CODES.find((c) => c === o.error)
  if (!error) return server
  return { ok: false, error, message: typeof o.message === 'string' && o.message ? o.message : ERROR_MESSAGE[error] }
}

/** The request code checked on this device first (20 characters and its 20 check bits): a typo costs a request of the day when it
 * reaches the server, so it is stopped here with the same messages. Null when it looks right. */
export async function checkRequestCode(text: string): Promise<IssueResult | null> {
  if (!text.trim()) return { ok: false, error: 'bad_request', message: ERROR_MESSAGE.bad_request }
  const parsed = await parseRequestCode(text)
  if (parsed.ok) return null
  return { ok: false, error: parsed.reason, message: ERROR_MESSAGE[parsed.reason] }
}

export async function requestInstallCode(requestCode: string): Promise<IssueResult> {
  if (!supabase) return { ok: false, error: 'network', message: NO_CONNECTION }
  try {
    const result = await supabase.functions.invoke('installer-activation', {
      method: 'POST',
      body: { v: 1, action: 'issue', request_code: requestCode },
    })
    const error: unknown = result.error
    if (!error) return parseIssueAnswer(result.data as unknown)
    // A refusal (4xx, 5xx) arrives as an error whose `context` is the Response; its JSON is the contract's error body.
    const context = (error as { context?: unknown } | null)?.context
    if (context instanceof Response) return parseIssueAnswer(await context.json().catch(() => null))
    return { ok: false, error: 'network', message: 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.' }
  } catch {
    return { ok: false, error: 'network', message: 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.' }
  }
}

// ---- moderators (Moderación › Instalador) ---------------------------------------------------------------------------------------------

export interface ActivationCar {
  carHash: string
  firstIssuedAt: string
  lastIssuedAt: string
  issueCount: number
  /** The same car is also in another account's set (information, not a block). */
  shared: boolean
}

export interface ActivationAccount {
  userId: string
  email: string | null
  displayName: string | null
  accountTag: number
  maxCars: number
  validityDays: number
  dailyLimit: number
  revokedAt: string | null
  createdAt: string
  note: string | null
  requests24h: number
  cars: ActivationCar[]
}

export interface ActivationIssue {
  id: number
  userId: string | null
  email: string | null
  accountTag: number
  carHash: string
  keyId: number
  codeRef: string
  issued: string
  expires: string
  active: boolean
  createdAt: string
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

export function parseActivationAccounts(raw: unknown): ActivationAccount[] {
  if (!Array.isArray(raw)) return []
  const out: ActivationAccount[] = []
  for (const item of raw) {
    const o = record(item)
    if (!o) continue
    const maxCars = count(o.max_cars)
    const validityDays = count(o.validity_days)
    const dailyLimit = count(o.daily_limit)
    const accountTag = count(o.account_tag)
    if (typeof o.user_id !== 'string' || maxCars === null || validityDays === null || dailyLimit === null || accountTag === null) continue
    const cars: ActivationCar[] = []
    for (const c of Array.isArray(o.cars) ? o.cars : []) {
      const r = record(c)
      if (!r || typeof r.car_hash !== 'string') continue
      cars.push({
        carHash: r.car_hash,
        firstIssuedAt: str(r.first_issued_at) ?? '',
        lastIssuedAt: str(r.last_issued_at) ?? '',
        issueCount: count(r.issue_count) ?? 1,
        shared: r.shared === true,
      })
    }
    out.push({
      userId: o.user_id,
      email: str(o.email),
      displayName: str(o.display_name),
      accountTag,
      maxCars,
      validityDays,
      dailyLimit,
      revokedAt: str(o.revoked_at),
      createdAt: str(o.created_at) ?? '',
      note: str(o.note),
      requests24h: count(o.requests_24h) ?? 0,
      cars,
    })
  }
  return out
}

export function parseActivationIssues(raw: unknown): ActivationIssue[] {
  if (!Array.isArray(raw)) return []
  const out: ActivationIssue[] = []
  for (const item of raw) {
    const o = record(item)
    if (!o) continue
    const id = count(o.id)
    const accountTag = count(o.account_tag)
    const keyId = count(o.key_id)
    if (id === null || accountTag === null || keyId === null || typeof o.car_hash !== 'string' || typeof o.code_ref !== 'string') continue
    out.push({
      id,
      userId: str(o.user_id),
      email: str(o.email),
      accountTag,
      carHash: o.car_hash,
      keyId,
      codeRef: o.code_ref,
      issued: str(o.issued) ?? '',
      expires: str(o.expires) ?? '',
      active: o.active === true,
      createdAt: str(o.created_at) ?? '',
    })
  }
  return out
}

/** The first characters of a car hash, enough to tell cars apart on a screen (the whole hash is in the title). */
export const shortHash = (hash: string): string => hash.slice(0, 8)

export async function fetchActivationAccounts(): Promise<{ rows: ActivationAccount[]; error: string | null; missing: boolean }> {
  if (!supabase) return { rows: [], error: null, missing: true }
  const { data, error } = await supabase.rpc('admin_installer_activation_list')
  // PGRST202 = function not found: migration 0096 is not applied yet, so the section has nothing to show.
  if (error && (error as { code?: string }).code === 'PGRST202') return { rows: [], error: null, missing: true }
  return { rows: parseActivationAccounts(data), error: error ? toFriendlyError(error) : null, missing: false }
}

export interface IssueFilters {
  user?: string
  codeRef?: string
  carHash?: string
  accountTag?: number
}

export async function fetchActivationIssues(f: IssueFilters = {}): Promise<{ rows: ActivationIssue[]; error: string | null }> {
  if (!supabase) return { rows: [], error: null }
  const { data, error } = await supabase.rpc('admin_installer_activation_issues', {
    p_user: f.user,
    p_code_ref: f.codeRef,
    p_car_hash: f.carHash,
    p_account_tag: f.accountTag,
    p_limit: 100,
  })
  return { rows: parseActivationIssues(data), error: error ? toFriendlyError(error) : null }
}

/** Each returns an error message, or null when it worked. */
export async function addActivationAccount(email: string, note: string): Promise<string | null> {
  if (!supabase) return NO_CONNECTION
  const { error } = await supabase.rpc('admin_installer_activation_add', { p_email: email, p_note: note.trim() || undefined })
  return error ? toFriendlyError(error) : null
}

export async function setActivationRevoked(user: string, revoked: boolean): Promise<string | null> {
  if (!supabase) return NO_CONNECTION
  const { error } = await supabase.rpc('admin_installer_activation_set_revoked', { p_user: user, p_revoked: revoked })
  return error ? toFriendlyError(error) : null
}

export async function setActivationLimits(
  user: string,
  limits: { maxCars: number; validityDays: number; dailyLimit: number }
): Promise<string | null> {
  if (!supabase) return NO_CONNECTION
  const { error } = await supabase.rpc('admin_installer_activation_set_limits', {
    p_user: user,
    p_max_cars: limits.maxCars,
    p_validity_days: limits.validityDays,
    p_daily_limit: limits.dailyLimit,
  })
  return error ? toFriendlyError(error) : null
}

export async function removeActivationCar(user: string, carHash: string): Promise<string | null> {
  if (!supabase) return NO_CONNECTION
  const { error } = await supabase.rpc('admin_installer_activation_remove_car', { p_user: user, p_car_hash: carHash })
  return error ? toFriendlyError(error) : null
}

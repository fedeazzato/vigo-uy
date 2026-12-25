// «Activar el instalador» (specs/installer-activation.md, issue #154). A signed-in account that a moderator put on the allow list
// pastes the request code the installer shows and gets a signed install code for that one car. The Edge Function
// `installer-activation` does the work (migration 0096 holds the rules); this file calls it, reads the account's own status and
// wraps the moderators' functions. Every read error -- including the function or the migration not being deployed yet -- is an
// answer the page can show; nothing throws.
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import {
  dateInWords,
  ERROR_MESSAGE,
  parseRequestCode,
  type ActivationErrorCode,
} from '../../supabase/functions/_shared/installerActivation'

export const ACTIVATION_PATH = '/mi-vigo/activar-instalador'

const NO_CONNECTION = 'Sin conexión con el servidor.'

// ---- what the page says --------------------------------------------------------------------------------------------------------

export { dateInWords }

/** An ordinary code ends within 60 days; a last code (specs/licenses.md) ends years later, and its date is said with the year. */
export const needsYear = (days: number): boolean => days > 60

/** The line shown with a fresh code (contract 6.2, key `issued`). */
export function issuedMessage(expires: string, withYear = false): string {
  return `Este es tu código de instalación para ese auto. Podés usarlo para activarlo hasta el ${dateInWords(expires, withYear)}. Pegalo en el instalador.`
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

/** The same, when codes use a license: «Licencias en uso: 1 de 2. Te queda 1 libre.» */
export function licensesLine(used: number, total: number): string {
  if (total === 0) return 'Tu cuenta no tiene licencias. Si necesitás una, escribinos.'
  const left = Math.max(0, total - used)
  const rest =
    left === 0
      ? 'No te queda ninguna libre, pero podés pedir un código nuevo para un auto que ya usa una.'
      : left === 1
        ? 'Te queda 1 libre.'
        : `Te quedan ${left} libres.`
  return `Licencias en uso: ${used} de ${total}. ${rest}`
}

/** «19 de diciembre» for a timestamp (any ISO time), read in Uruguay. */
export function dayInWords(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('es-UY', { day: 'numeric', month: 'long', timeZone: 'America/Montevideo' })
}

/**
 * The cars the family released that still count (specs/selling-a-car.md R2): «Liberaste un auto: todavía cuenta. Se libera el 17 de
 * enero.» One line per car, earliest first; none when nothing waits.
 */
export function releasedLines(cars: Pick<MyActivationCar, 'freesAt'>[] = [], licenses = false): string[] {
  return cars
    .map((c) => c.freesAt)
    .filter((f): f is string => typeof f === 'string' && !Number.isNaN(Date.parse(f)))
    .sort((a, b) => Date.parse(a) - Date.parse(b))
    .map((f) => `${licenses ? 'Una de tus licencias todavía está en otro auto.' : 'Liberaste un auto: todavía cuenta.'} Se libera el ${dayInWords(f)}.`)
}

// ---- the account's own status ------------------------------------------------------------------------------------------------------

export interface MyActivationCar {
  /** Linked now (a screen of the account's own vehicle reports it) or not seen. Never anything about another account. */
  status: 'linked' | 'not_seen'
  lastSeenAt: string | null
  lastIssuedAt: string
  /** When a car the family released (0110) stops counting (migration 0111); null when it was not released, or before 0111. */
  freesAt: string | null
}

/** The car a linked screen of the account's own vehicle reports: already in the account's set (`known`) or not, and when it was last seen. */
export interface MyLinkedCar {
  known: boolean
  lastSeenAt: string | null
}

/** `licenses`: the server's switch is on, so a code uses a license (specs/licenses.md, migration 0147), and maxCars / carsUsed / cars are those of
 * the account's licenses. Absent before that migration and while the switch is off: the page then promises no license. */
export type MyActivation =
  | { allowed: false; licenses?: true }
  | {
      allowed: true
      licenses?: true
      revoked: boolean
      maxCars: number
      carsUsed: number
      validityDays: number
      cars: MyActivationCar[]
      linkedCar: MyLinkedCar | null
    }

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/** my_installer_activation's JSON, checked field by field; null for anything unexpected. */
export function parseMyActivation(raw: unknown): MyActivation | null {
  const o = record(raw)
  if (!o || typeof o.allowed !== 'boolean') return null
  const mode = o.licenses === true ? { licenses: true as const } : {}
  if (!o.allowed) return { allowed: false, ...mode }
  const maxCars = count(o.max_cars)
  const carsUsed = count(o.cars_used)
  const validityDays = count(o.validity_days)
  if (typeof o.revoked !== 'boolean' || maxCars === null || carsUsed === null || validityDays === null) return null
  // the status of the cars and the linked car came with migration 0097: before it they are absent, and that is fine
  const cars: MyActivationCar[] = []
  for (const c of Array.isArray(o.cars) ? o.cars : []) {
    const r = record(c)
    if (!r || (r.status !== 'linked' && r.status !== 'not_seen')) continue
    cars.push({ status: r.status, lastSeenAt: str(r.last_seen_at), lastIssuedAt: str(r.last_issued_at) ?? '', freesAt: str(r.frees_at) })
  }
  const lc = record(o.linked_car)
  const linkedCar: MyLinkedCar | null = lc && typeof lc.known === 'boolean' ? { known: lc.known, lastSeenAt: str(lc.last_seen_at) } : null
  return { allowed: true, revoked: o.revoked, maxCars, carsUsed, validityDays, cars, linkedCar, ...mode }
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
  | { ok: true; code: string; issued: string; expires: string; days: number; carsUsed: number | null; maxCars: number | null; license?: true }
  | { ok: false; error: ActivationErrorCode | 'network'; message: string }

// slot_leaving has a date that only the server knows; without its text, the one that needs none.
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
    return { ok: true, code: o.install_code, issued: o.issued, expires: o.expires, days, carsUsed: count(o.cars_used), maxCars: count(o.max_cars), ...(o.license === true ? { license: true as const } : {}) }
  }
  const error = ERROR_CODES.find((c) => c === o.error)
  if (!error) return server
  return { ok: false, error, message: typeof o.message === 'string' && o.message ? o.message : ERROR_MESSAGE[error === 'slot_leaving' ? 'no_license' : error] }
}

/** The request code checked on this device first (20 characters and its 20 check bits): a typo costs a request of the day when it
 * reaches the server, so it is stopped here with the same messages. Null when it looks right. */
export async function checkRequestCode(text: string): Promise<IssueResult | null> {
  if (!text.trim()) return { ok: false, error: 'bad_request', message: ERROR_MESSAGE.bad_request }
  const parsed = await parseRequestCode(text)
  if (parsed.ok) return null
  return { ok: false, error: parsed.reason, message: ERROR_MESSAGE[parsed.reason] }
}

export function requestInstallCode(requestCode: string): Promise<IssueResult> {
  return callActivation({ v: 1, action: 'issue', request_code: requestCode })
}

/** «Pedir un código nuevo para mi auto vinculado»: no request code is pasted; the car is the one a linked screen of the account's own
 * vehicle reports. The same rules as a pasted code (allow list, daily limit, distinct cars). */
export function requestLinkedInstallCode(): Promise<IssueResult> {
  return callActivation({ v: 1, action: 'issue_linked' })
}

// ---- connecting the screen by itself (migration 0103, issue #202) -----------------------------------------------------------------

/** What the consent call answered: `on` (recorded, until `until`), `off` (withdrawn), a refusal reason, or `error` (offline, or 0103 not
 * applied yet: the install code is shown anyway and the screen connects from Mi Vigo as before). */
export type LinkConsentResult =
  | { kind: 'on'; until: string | null }
  | { kind: 'off' }
  | { kind: 'no_vehicle' | 'view_only' | 'linked' | 'no_activation' | 'bad_code' | 'error' }

export function parseLinkConsent(raw: unknown): LinkConsentResult {
  const o = record(raw)
  if (!o) return { kind: 'error' }
  if (o.ok === true) {
    if (o.consent === false) return { kind: 'off' }
    return { kind: 'on', until: typeof o.expires_at === 'string' ? o.expires_at : null }
  }
  const reasons = ['no_vehicle', 'view_only', 'linked', 'no_activation', 'bad_code'] as const
  const reason = reasons.find((r) => r === o.reason)
  return { kind: reason ?? 'error' }
}

/** Records (or withdraws) the consent to connect the screen of the car behind `requestCode` to the account's vehicle, right after its
 * install code was issued. Never throws. */
export async function recordLinkConsent(requestCode: string, consent: boolean): Promise<LinkConsentResult> {
  if (!supabase) return { kind: 'error' }
  try {
    const { data, error } = await supabase.rpc('installer_link_consent', { p_request: requestCode, p_consent: consent })
    if (error) return { kind: 'error' }
    return parseLinkConsent(data)
  } catch {
    return { kind: 'error' }
  }
}

/** «16 de diciembre a las 10:30» in the viewer's time zone, for the end of the consent window. */
export function untilInWords(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const day = d.toLocaleDateString('es-UY', { day: 'numeric', month: 'long' })
  const time = d.toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false })
  return `${day} a las ${time}`
}

/** The line under the install code about the screen (null when the owner did not ask for it and nothing was withdrawn). */
export function linkConsentMessage(r: LinkConsentResult): string | null {
  switch (r.kind) {
    case 'on':
      return r.until
        ? `La pantalla del auto se va a conectar sola a tu Vigo la primera vez que tenga internet, hasta el ${untilInWords(r.until)}. Después la ves en «Pantalla y mejoras», donde la podés desconectar.`
        : 'La pantalla del auto se va a conectar sola a tu Vigo la primera vez que tenga internet. Después la ves en «Pantalla y mejoras», donde la podés desconectar.'
    case 'off':
      return null
    case 'no_vehicle':
      return 'La pantalla no se va a conectar sola: todavía no creaste tu Vigo ni te uniste a una familia en WikiVigo. Podés conectarla después desde Mi Vigo, en el auto.'
    case 'view_only':
      return 'La pantalla no se va a conectar sola: en tu familia solo tenés permiso para ver. Pedile a quien administra la familia que te dé control, o que la conecte esa persona.'
    case 'linked':
      return 'Ya hay una pantalla de este auto conectada a tu Vigo, así que no se conecta otra sola. Si reinstalaste, conectá la nueva desde Mi Vigo con el código que muestra: reemplaza a la anterior.'
    default:
      return 'No pudimos guardar el permiso para conectar la pantalla. Podés conectarla después desde Mi Vigo, en el auto.'
  }
}

async function callActivation(payload: Record<string, unknown>): Promise<IssueResult> {
  if (!supabase) return { ok: false, error: 'network', message: NO_CONNECTION }
  try {
    const result = await supabase.functions.invoke('installer-activation', { method: 'POST', body: payload })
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
  /** From the screens linked now (migration 0097): linked to this account's vehicle, only to another account's, or not seen. */
  status: 'linked' | 'other_account' | 'not_seen'
  lastSeenAt: string | null
  /** Another account's screen reports this car (a flag, also when this account's own does too: never a block). */
  otherAccount: boolean
  /** Released by the account's family (migration 0111): when, when it stops counting, and whether it already did. */
  releasedAt: string | null
  freesAt: string | null
  freed: boolean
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
        status: r.status === 'linked' || r.status === 'other_account' ? r.status : 'not_seen',
        lastSeenAt: str(r.last_seen_at),
        otherAccount: r.other_account === true,
        releasedAt: str(r.released_at),
        freesAt: str(r.frees_at),
        freed: r.freed === true,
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

/** What a moderator reads for a car's status (the car's own screen, linked now, in the last column of «Instalador»). */
export function carStatusLabel(c: Pick<ActivationCar, 'status' | 'lastSeenAt' | 'otherAccount'>, now: number = Date.now()): string {
  const seen = c.lastSeenAt ? ` (visto ${agoInWords(c.lastSeenAt, now)})` : ''
  if (c.status === 'linked') return `Vinculado${seen}${c.otherAccount ? ' · también visto en otra cuenta' : ''}`
  if (c.status === 'other_account') return `Visto en otra cuenta${seen}`
  return 'Sin ver'
}

/** «hace 5 min», «hace 3 h», «hace 2 días» (a coarse, plain reading of a timestamp). */
export function agoInWords(iso: string, now: number = Date.now()): string {
  const ms = now - Date.parse(iso)
  if (!Number.isFinite(ms)) return 'sin fecha'
  const min = Math.max(0, Math.round(ms / 60_000))
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} días`
}

/** What a moderator reads about a released car: «Liberado: cuenta hasta el 17 de enero» or «Liberado: ya no cuenta»; null if not released. */
export function releasedLabel(c: Pick<ActivationCar, 'freesAt' | 'freed'>): string | null {
  if (c.freed) return 'Liberado: ya no cuenta'
  if (c.freesAt) return `Liberado: cuenta hasta el ${dayInWords(c.freesAt)}`
  return null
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

// ---- activation flags (Moderación › Instalador; specs/installer-activation.md, addendum #192; migration 0101) ---------------------------
// A record for moderators of a car whose request code looks cloned. Flag only: nothing is refused, an owner sees nothing, and reviewing a
// flag changes no account or car. The hash is the pseudonym behind a request code; the site never has a serial.

export type ActivationFlagKind = 'never_issued' | 'shared_code' | 'changed_code'

export interface ActivationFlagPeer {
  email: string | null
  name: string | null
  lastSeenAt: string | null
}

export interface ActivationFlag {
  id: number
  kind: ActivationFlagKind
  /** The 10-byte hash (hex) behind the request code the screen reported; for `changed_code` the new one. */
  carHash: string
  prevHash: string | null
  firstFlaggedAt: string
  lastFlaggedAt: string
  reviewedAt: string | null
  reviewNote: string | null
  /** The screen is still linked to its vehicle. */
  linked: boolean
  lastSeenAt: string | null
  ownerEmail: string | null
  ownerName: string | null
  /** The finding is still true now (the code was issued since, the other screen was unlinked, the screen reports another code...). */
  appliesNow: boolean
  /** `shared_code`: the other screens that report the same code now. */
  peers: ActivationFlagPeer[]
}

const FLAG_KINDS: ActivationFlagKind[] = ['never_issued', 'shared_code', 'changed_code']

export const FLAG_TITLE: Record<ActivationFlagKind, string> = {
  never_issued: 'Código sin emitir',
  shared_code: 'Mismo código en dos pantallas',
  changed_code: 'Una pantalla cambió de código',
}

export const FLAG_EXPLANATION: Record<ActivationFlagKind, string> = {
  never_issued: 'La pantalla informó un código de pedido para el que no se emitió ningún código de instalación.',
  shared_code: 'Dos pantallas vinculadas informan el mismo código de pedido.',
  changed_code: 'La pantalla informaba otro código de pedido antes: pudo pasar a otro auto.',
}

/** admin_car_activation_flags' JSON, checked field by field; anything unexpected is skipped. */
export function parseActivationFlags(raw: unknown): ActivationFlag[] {
  if (!Array.isArray(raw)) return []
  const out: ActivationFlag[] = []
  for (const item of raw) {
    const o = record(item)
    if (!o) continue
    const id = count(o.id)
    const kind = FLAG_KINDS.find((k) => k === o.kind)
    if (id === null || !kind || typeof o.car_hash !== 'string') continue
    const peers: ActivationFlagPeer[] = []
    for (const p of Array.isArray(o.peers) ? o.peers : []) {
      const r = record(p)
      if (r) peers.push({ email: str(r.email), name: str(r.name), lastSeenAt: str(r.last_seen_at) })
    }
    out.push({
      id,
      kind,
      carHash: o.car_hash,
      prevHash: str(o.prev_hash),
      firstFlaggedAt: str(o.first_flagged_at) ?? '',
      lastFlaggedAt: str(o.last_flagged_at) ?? '',
      reviewedAt: str(o.reviewed_at),
      reviewNote: str(o.review_note),
      linked: o.linked === true,
      lastSeenAt: str(o.last_seen_at),
      ownerEmail: str(o.owner_email),
      ownerName: str(o.owner_name),
      appliesNow: o.applies_now === true,
      peers,
    })
  }
  return out
}

/** `missing` when migration 0101 is not applied yet (the section then says so instead of failing). */
export async function fetchActivationFlags(): Promise<{ rows: ActivationFlag[]; error: string | null; missing: boolean }> {
  if (!supabase) return { rows: [], error: null, missing: true }
  const { data, error } = await supabase.rpc('admin_car_activation_flags')
  if (error && (error as { code?: string }).code === 'PGRST202') return { rows: [], error: null, missing: true }
  return { rows: parseActivationFlags(data), error: error ? toFriendlyError(error) : null, missing: false }
}

/** Marks a flag reviewed (or reopens it). A mark on the record only: it does nothing to any account or car. Returns an error message or null. */
export async function setActivationFlagReviewed(flag: number, reviewed: boolean, note?: string): Promise<string | null> {
  if (!supabase) return NO_CONNECTION
  const { error } = await supabase.rpc('admin_car_activation_flag_review', {
    p_flag: flag,
    p_reviewed: reviewed,
    p_note: note?.trim() || undefined,
  })
  return error ? toFriendlyError(error) : null
}

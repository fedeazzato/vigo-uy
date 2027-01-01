// "Control remoto" (specs/car-remote-e3.md R6): remote orders for the linked car and its connection state. The status row is
// read only to drive the controls (stop button, limit stepper); "Estado del auto" (carStatus.ts) is the one that shows it.
// Fetch helpers + Spanish wording. The car picks an order up only while it is awake and online; an order it does not pick
// up within 2 minutes (a destination: 15, #290) expires (server side, and shown as expired here as soon as the time has passed).
import { supabase } from './supabaseClient'
import { CHOOSE_CAR_MESSAGE, toFriendlyError } from './errors'
import { fetchAuthorNames } from './communityData'
import { formatRelativeTime } from './format'
import type { CarOrder } from '../types'
import type { IconName } from '../components/Icon'

export { formatRemain, isLiveFresh, LIVE_FRESH_MS } from './carStatus'

export type CarOrderKind =
  | 'windows_open_all'
  | 'windows_close_all'
  | 'ventilate'
  | 'charge_limit'
  | 'charge_stop'
  | 'navigate'
  | 'clear_pin'

/** A destination for a `navigate` order (specs/car-navigate-b2.md R1): coordinates plus the name the car shows. */
export interface CarDestination {
  lat: number
  lon: number
  label: string
}

// Explicit columns only (as every car table).
const ORDER_COLUMNS =
  'id, kind, args, state, created_by, created_at, expires_at, taken_at, finished_at, result_code, result_text'

export const ORDER_LIST_SIZE = 10
/** Re-read of the orders (and of the shared status) while one is on its way to the car or waiting for its result. */
export const POLL_MS = 3000
/** How long an order is followed at POLL_MS while it waits: the 2 minutes every order but a destination has. */
export const FAST_WAIT_MS = 120_000
/** Re-read while only a destination still waits after that (up to 15 minutes, #290): the car asks every 10 s. */
export const SLOW_POLL_MS = 10_000
/** Re-read of the order list when none is on its way: a family member may have sent one from another phone. */
export const IDLE_POLL_MS = 30_000
/**
 * "En línea" when the car called within this time. It polls every 10 s while on or charging; 35 s (30 s plus a margin)
 * tolerates one late poll without flipping to "Sin conexión".
 */
export const ONLINE_MS = 35_000
/**
 * A taken order with no result after this long (since taken_at, server clock) shows as "Sin respuesta del auto". Display
 * only: the row stays `taken` and a late result still updates it.
 */
export const NO_RESPONSE_MS = 60_000
export const LIMIT_MIN = 60
export const LIMIT_MAX = 100
export const LIMIT_STEP = 5

export interface CarOrdersData {
  orders: CarOrder[]
  /** created_by -> display name. */
  names: Record<string, string>
}

/**
 * The last orders of the caller's vehicle and who sent them (RLS: members only). Devices and status come from the shared car link
 * (context/CarLinkContext). Any error -- including the table not existing yet because migration 0052 is not applied -- yields
 * `null`: the card stays hidden.
 */
export async function fetchCarOrders(): Promise<CarOrdersData | null> {
  const client = supabase
  if (!client) return null
  try {
    const orders = await client
      .from('car_orders')
      .select(ORDER_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(ORDER_LIST_SIZE)
    if (orders.error) return null
    const list = orders.data ?? []
    const ids = [...new Set(list.map((o) => o.created_by).filter((id): id is string => Boolean(id)))]
    const names = ids.length > 0 ? await fetchAuthorNames(ids) : {}
    return { orders: list, names }
  } catch {
    return null
  }
}

const CREATE_ERRORS: Record<string, string> = {
  no_car: 'Todavía no hay una pantalla del auto conectada.',
  choose_car: CHOOSE_CAR_MESSAGE,
  rate_limited: 'Mandaste muchas órdenes seguidas. Esperá un minuto y probá de nuevo.',
  bad_request: 'Esa orden no es válida.',
}
const CANCEL_ERRORS: Record<string, string> = {
  not_queued: 'Ya no se puede cancelar: el auto la recibió o la orden venció.',
  not_found: 'No encontramos esa orden.',
}
const UNAVAILABLE = 'El control remoto no está disponible en este momento.'

function rpcError(data: unknown, table: Record<string, string>): string | null {
  const row = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null
  if (!row) return UNAVAILABLE
  if (typeof row.error === 'string') return table[row.error] ?? UNAVAILABLE
  return row.ok === true ? null : UNAVAILABLE
}

/**
 * Queues an order; a newer destination replaces a queued one, and any other newer order a queued one that is not a
 * destination (0153): the car runs the latest of each. `navigate` takes its destination through sendDestination
 * (carNavigate.ts), which calls this with `dest`.
 */
export async function createCarOrder(
  kind: CarOrderKind,
  pct?: number,
  dest?: CarDestination
): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE }
  const p_args =
    kind === 'charge_limit'
      ? { pct: pct ?? 0 }
      : kind === 'navigate'
        ? { lat: dest?.lat ?? 0, lon: dest?.lon ?? 0, label: dest?.label ?? '' }
        : {}
  const { data, error } = await supabase.rpc('create_car_order', { p_kind: kind, p_args })
  if (error) return { error: toFriendlyError(error) }
  return { error: rpcError(data, CREATE_ERRORS) }
}

export async function cancelCarOrder(id: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE }
  const { data, error } = await supabase.rpc('cancel_car_order', { p_id: id })
  if (error) return { error: toFriendlyError(error) }
  return { error: rpcError(data, CANCEL_ERRORS) }
}

// ---------------------------------------------------------------------------------------------- wording

export function isOnline(lastSeenAt: string | null, now: Date = new Date()): boolean {
  if (!lastSeenAt) return false
  const t = new Date(lastSeenAt).getTime()
  return Number.isFinite(t) && now.getTime() - t < ONLINE_MS
}

/** "En línea" / "Sin conexión — visto hace 2 h" / "Sin conexión — todavía no se conectó". */
export function connectionLabel(lastSeenAt: string | null, now: Date = new Date()): string {
  if (isOnline(lastSeenAt, now)) return 'En línea'
  if (!lastSeenAt) return 'Sin conexión — todavía no se conectó'
  return `Sin conexión — visto ${formatRelativeTime(new Date(lastSeenAt), now)}`
}

/** Clamp to 60..100 on the 5 % grid of the stepper. */
export function clampLimit(pct: number): number {
  const stepped = Math.round(pct / LIMIT_STEP) * LIMIT_STEP
  return Math.min(LIMIT_MAX, Math.max(LIMIT_MIN, stepped))
}

function argPct(args: unknown): number | null {
  const pct = typeof args === 'object' && args !== null ? (args as Record<string, unknown>).pct : null
  return typeof pct === 'number' ? pct : null
}

/** The order in words: "Cerrar todas las ventanas", "Límite de carga: 80 %". */
export function orderKindLabel(o: Pick<CarOrder, 'kind' | 'args'>): string {
  switch (o.kind) {
    case 'windows_open_all':
      return 'Abrir todas las ventanas'
    case 'windows_close_all':
      return 'Cerrar todas las ventanas'
    case 'ventilate':
      return 'Ventilar'
    case 'charge_stop':
      return 'Detener la carga'
    case 'charge_limit': {
      const pct = argPct(o.args)
      return pct == null ? 'Límite de carga' : `Límite de carga: ${pct} %`
    }
    case 'clear_pin':
      return 'Quitar el PIN'
    case 'navigate': {
      const label =
        typeof o.args === 'object' && o.args !== null ? (o.args as Record<string, unknown>).label : null
      return typeof label === 'string' && label ? `Navegar a ${label}` : 'Navegar a un destino'
    }
    default:
      return o.kind
  }
}

/** R3 result codes in words (why an order failed or expired). */
export const RESULT_WORDS: Record<string, string> = {
  remote_off: 'los comandos remotos están apagados en Copiloto',
  not_parked: 'el auto no estaba en P y detenido',
  not_calibrated: 'falta calibrar «Ventilar» en Copiloto',
  car_wash: 'el modo lavadero no deja abrir las ventanas',
  not_charging: 'el auto no estaba cargando',
  car_error: 'el auto no pudo hacerlo',
  busy: 'demasiadas órdenes seguidas en el auto',
  no_executor: 'Copiloto no respondió (¿está instalado?)',
  expired_on_car: 'le llegó tarde al auto y no la ejecutó',
  no_app: 'Waze no está instalado en el auto o no abrió el destino',
  // clear_pin (specs/car-clear-pin.md R2): the car keeps a PIN chosen after it was linked to this family.
  pin_current: 'el PIN se eligió después de conectar el auto a tu familia; se cambia desde el auto',
  no_pin: 'el auto no tiene PIN',
  // orderStateView says in how many minutes
  not_picked_up: 'el auto no la recibió a tiempo',
  superseded: 'la reemplazó una orden más nueva',
}

export type OrderPhase = 'queued' | 'taken' | 'no_response' | 'done' | 'failed' | 'expired' | 'cancelled'

/**
 * The state to show: a queued order past expires_at is already expired (the server marks it on the next order call); a taken
 * order without a result for more than NO_RESPONSE_MS is "no_response" (the server keeps it taken).
 */
export function orderPhase(
  o: Pick<CarOrder, 'state' | 'expires_at' | 'taken_at'>,
  now: Date = new Date()
): OrderPhase {
  if (o.state === 'queued' && new Date(o.expires_at).getTime() <= now.getTime()) return 'expired'
  if (o.state === 'taken' && o.taken_at && now.getTime() - new Date(o.taken_at).getTime() > NO_RESPONSE_MS) {
    return 'no_response'
  }
  switch (o.state) {
    case 'queued':
    case 'taken':
    case 'done':
    case 'failed':
    case 'expired':
    case 'cancelled':
      return o.state
    default:
      return 'failed'
  }
}

/** When to read the orders again (the card's timer). */
export function nextPollMs(
  orders: Pick<CarOrder, 'state' | 'created_at' | 'expires_at' | 'taken_at'>[],
  now: Date = new Date()
): number {
  let next = IDLE_POLL_MS
  for (const o of orders) {
    const phase = orderPhase(o, now)
    if (phase === 'taken') return POLL_MS
    if (phase !== 'queued') continue
    if (now.getTime() - new Date(o.created_at).getTime() <= FAST_WAIT_MS) return POLL_MS
    next = SLOW_POLL_MS
  }
  return next
}

/** The minutes an order waits for the car, from its own times (15 for a destination, 2 for the rest); null when they say nothing. */
function waitMinutes(o: Pick<CarOrder, 'created_at' | 'expires_at'>): number | null {
  const min = Math.round((new Date(o.expires_at).getTime() - new Date(o.created_at).getTime()) / 60_000)
  return Number.isFinite(min) && min > 0 ? min : null
}

export interface OrderStateView {
  /** A line glyph of `components/Icon.tsx` (W6, #54). */
  icon: IconName
  label: string
  /** Muted explanation: the failure / expiry reason in words. */
  detail: string | null
}

export function orderStateView(o: CarOrder, now: Date = new Date()): OrderStateView {
  const phase = orderPhase(o, now)
  const reason = o.result_code ? (RESULT_WORDS[o.result_code] ?? null) : null
  const minutes = waitMinutes(o)
  switch (phase) {
    case 'queued':
      return {
        icon: 'clock',
        label: 'En cola',
        detail: minutes ? `Esperando que el auto la reciba (hasta ${minutes} minutos)` : 'Esperando que el auto la reciba',
      }
    case 'taken':
      return { icon: 'refresh', label: 'Recibida', detail: 'El auto la está ejecutando' }
    case 'no_response':
      return { icon: 'info', label: 'Sin respuesta del auto', detail: 'La recibió pero no avisó si la hizo' }
    case 'done':
      return { icon: 'success', label: 'Hecha', detail: null }
    case 'failed':
      return { icon: 'warning', label: 'Falló', detail: reason }
    case 'expired':
      if (reason && o.result_code !== 'not_picked_up') return { icon: 'danger', label: 'Vencida', detail: reason }
      return {
        icon: 'danger',
        label: 'Vencida',
        detail: minutes ? `el auto no la recibió en ${minutes} minutos` : RESULT_WORDS.not_picked_up,
      }
    case 'cancelled':
      return { icon: 'close', label: 'Cancelada', detail: null }
  }
}

/** "Ana · hace 5 min" (who sent it, when). */
export function orderMeta(o: CarOrder, names: Record<string, string>, now: Date = new Date()): string {
  const who = o.created_by ? (names[o.created_by] ?? 'un miembro') : 'una cuenta borrada'
  return `${who} · ${formatRelativeTime(new Date(o.created_at), now)}`
}

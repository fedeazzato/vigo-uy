// Status of the linked car (specs/car-status-e1.md R4): fetch + wording. "Estado del auto" is the only place the site shows
// the car's status (battery, range, cable and, for a fresh live row, time to full and charge limit); "Control remoto" reads
// the row only to drive its controls.
import { supabase } from './supabaseClient'
import { formatRelativeTime } from './format'
import type { CarStatus } from '../types'

const CAR_STATUS_COLUMNS =
  'vehicle_id, event, soc, range_km, charging, plugged, charge_end_reason, remain_charge_min, limit_pct, observed_at, received_at'
// Columns of migration 0054 that other Mi Vigo cards read from the same row (service reminder, own firmware line, "Enviar al
// auto"). They come in the same request; before 0054 is applied the read falls back to the base columns.
const CAR_STATUS_EXTRA_COLUMNS = `${CAR_STATUS_COLUMNS}, odometer_km, remote_on, fw_version`
// The cycle of the range (migration 0141, specs/range-cycle.md R2): a step of its own, so before 0141 the 0054 columns still come.
const CAR_STATUS_CYCLE_COLUMNS = `${CAR_STATUS_EXTRA_COLUMNS}, range_cycle`
const UNDEFINED_COLUMN = '42703'

/** The status row plus the 0054 and 0141 columns when the database has them (absent before those migrations). */
export type CarLinkStatus = CarStatus & {
  odometer_km?: number | null
  remote_on?: boolean | null
  fw_version?: string | null
  range_cycle?: string | null
}

/** A live snapshot older than this (server receive time) is not shown as live (specs/car-remote-e3.md R2). */
export const LIVE_FRESH_MS = 2 * 60_000

/**
 * "En línea" with no recent live row: after this long without one (server receive time) the card says the car is not sending
 * its battery. 3 min, a margin over LIVE_FRESH_MS: a live row arrives about once a minute, so one late poll must not flash the
 * hint (vigo-hack#1077, lead decision 2026-12-09).
 */
export const NOT_SHARING_AFTER_MS = 3 * 60_000

/**
 * Age of the data from which the card explains it: 6 h, so a car parked overnight already shows it (vigo-hack#1077, lead
 * decision 2026-12-13; it was 24 h, where `formatRelativeTime` starts saying «hace N días»).
 */
export const SLEEP_NOTE_AFTER_MS = 6 * 3_600_000

export const NOT_SHARING_HINT =
  'El auto está en línea, pero no está enviando su batería. Activá «Compartir estado del auto» en Mi Vigo, en los Ajustes de la pantalla del auto.'
export const SLEEP_NOTE = 'El auto duerme cuando está apagado.'
/**
 * Said right after the sleep note, on the same line (vigo-hack#1077, Q18, lead 2026-12-13): a car that charges at home stays
 * awake while it charges, so with the home Wi-Fi saved it keeps sending its battery.
 */
export const HOME_WIFI_TIP =
  'Si lo cargás en casa, guardá el Wi-Fi de tu casa en el auto: así, mientras carga, ves la batería al día.'

export interface CarStatusNotes {
  /** The car is online but has no recent live row (the switch in Mi Vigo is off): ask to turn it on. */
  hint: string | null
  /** The car is not online and its data is 6 h old or more: that is normal, it sleeps when off; then the home Wi-Fi tip. */
  sleepNote: string | null
}

/**
 * What the card says about the gap between the connection line and the age of the battery row. Pure: `online` is
 * `isOnline(last_seen_at)`. Online with no row, or a row that is not a live one received under 3 min ago: the hint. Offline is
 * never a hint (an old row is normal then); offline with data 6 h old or more: the sleep note and the home Wi-Fi tip. They never show together.
 */
export function carStatusNotes(
  status: Pick<CarStatus, 'event' | 'received_at' | 'observed_at'> | null,
  online: boolean,
  now: Date = new Date()
): CarStatusNotes {
  if (online) {
    const received = status?.event === 'live' ? new Date(status.received_at).getTime() : NaN
    const recent = Number.isFinite(received) && now.getTime() - received < NOT_SHARING_AFTER_MS
    return { hint: recent ? null : NOT_SHARING_HINT, sleepNote: null }
  }
  const observed = status ? new Date(status.observed_at).getTime() : NaN
  const old = Number.isFinite(observed) && now.getTime() - observed >= SLEEP_NOTE_AFTER_MS
  return { hint: null, sleepNote: old ? `${SLEEP_NOTE} ${HOME_WIFI_TIP}` : null }
}

/**
 * The caller's vehicle status row (RLS: members of that vehicle only). Any error -- including the table not existing yet
 * because migration 0048 is not applied -- yields `null`: the card simply stays hidden, the page never breaks.
 */
export async function fetchCarStatus(): Promise<CarLinkStatus | null> {
  const client = supabase
  if (!client) return null
  const read = async (columns: string) => {
    try {
      const { data, error } = await client.from('car_status').select(columns).maybeSingle()
      if (error) return { row: null, failed: true, code: (error as { code?: string }).code }
      return { row: (data as unknown as CarLinkStatus | null) ?? null, failed: false, code: undefined }
    } catch {
      return { row: null, failed: true, code: undefined }
    }
  }
  if (extraColumnsWork && cycleColumnWorks) {
    const all = await read(CAR_STATUS_CYCLE_COLUMNS)
    if (!all.failed) return all.row
    // Only a missing column says the database is older; the reads below then find out which one. Anything else is asked again next time.
    if (all.code === UNDEFINED_COLUMN) cycleColumnWorks = false
    else return (await read(CAR_STATUS_COLUMNS)).row
  }
  if (extraColumnsWork) {
    const full = await read(CAR_STATUS_EXTRA_COLUMNS)
    if (!full.failed) return full.row
    // Any other failure (network, a timeout) keeps asking for the columns: only a missing column means 0054 is not applied.
    const base = await read(CAR_STATUS_COLUMNS)
    if (!base.failed && full.code === UNDEFINED_COLUMN) extraColumnsWork = false
    return base.row
  }
  return (await read(CAR_STATUS_COLUMNS)).row
}

let extraColumnsWork = true
let cycleColumnWorks = true

/** Test hook: ask for the 0054 and 0141 columns again. */
export function resetCarStatusColumns(): void {
  extraColumnsWork = true
  cycleColumnWorks = true
}

/** True for a live snapshot the server received recently (server clock: the car's clock may be off). */
export function isLiveFresh<T extends Pick<CarStatus, 'event' | 'received_at'>>(
  s: T | null,
  now: Date = new Date()
): s is T {
  if (!s || s.event !== 'live') return false
  const t = new Date(s.received_at).getTime()
  return Number.isFinite(t) && now.getTime() - t < LIVE_FRESH_MS
}

/** 95 -> "~1 h 35 min", 120 -> "~2 h", 40 -> "~40 min", 0 -> "menos de 1 min". */
export function formatRemain(minutes: number): string {
  if (minutes < 1) return 'menos de 1 min'
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `~${m} min`
  return m === 0 ? `~${h} h` : `~${h} h ${m} min`
}

const REASON_WORDS: Record<string, string> = {
  completa: 'carga completa',
  limite: 'llegó al límite',
  desenchufado: 'lo desenchufaron',
  fallo: 'con un fallo',
  detenida: 'se detuvo',
}

export interface CarStatusView {
  battery: string | null
  range: string | null
  /** The label of `range`: "Autonomía (NEDC)", or "Autonomía" when the car did not say which cycle it is. */
  rangeLabel: string
  plug: string | null
  when: string
  /** A fresh live row: the car is on and sending right now. */
  live: boolean
  /** "Carga completa en ~1 h 35 min": fresh live row while charging only. */
  remain: string | null
  /** "Límite de carga 90 %": fresh live row only. */
  limit: string | null
}

/**
 * Spanish wording of a status row: "Batería 80 %", "Autonomía 266 km" (or "Autonomía (NEDC)", specs/range-cycle.md), "Enchufado", "al terminar una carga: llegó al límite · hace 2 h";
 * for a fresh live row also "Carga completa en ~1 h 35 min" (while charging) and "Límite de carga 90 %".
 */
export function describeCarStatus(s: CarStatus & Pick<CarLinkStatus, 'range_cycle'>, now: Date = new Date()): CarStatusView {
  const plug = s.charging === true ? 'Cargando' : s.plugged === true ? 'Enchufado' : s.plugged === false ? 'Desenchufado' : null
  // 'live' (specs/car-remote-e3.md R2): a snapshot the car sent while awake, with its orders poll.
  let event =
    s.event === 'charge_end'
      ? 'al terminar una carga'
      : s.event === 'live'
        ? 'con el auto encendido'
        : 'al terminar un viaje'
  const reason = s.event === 'charge_end' && s.charge_end_reason ? REASON_WORDS[s.charge_end_reason] : undefined
  if (reason) event += `: ${reason}`
  const observed = new Date(s.observed_at)
  const ago = Number.isNaN(observed.getTime()) ? '' : ` · ${formatRelativeTime(observed, now)}`
  const live = isLiveFresh(s, now)
  return {
    battery: s.soc == null ? null : `${s.soc} %`,
    range: s.range_km == null ? null : `${s.range_km} km`,
    rangeLabel: s.range_cycle ? `Autonomía (${s.range_cycle})` : 'Autonomía',
    plug,
    when: `${event}${ago}`,
    live,
    remain:
      live && s.charging === true && s.remain_charge_min != null
        ? `Carga completa en ${formatRemain(s.remain_charge_min)}`
        : null,
    limit: live && s.limit_pct != null ? `Límite de carga ${s.limit_pct} %` : null,
  }
}

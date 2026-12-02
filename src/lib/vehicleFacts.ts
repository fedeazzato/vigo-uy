// The facts a Vigo owner sees about the car, each with its source (specs/my-vigo-ia.md 3.1, issue #47): what the connected
// screen reported (odometer, software, online), what the owner chose (model, colour, plate) and what the site works out
// from the car's data (battery capacity). Inside Mi Vigo the facts are worked out from the shared car link (CarLinkContext, #48):
// `factsFromLink` plus the two reads that do not come with it (`fetchFactsExtras`). `fetchVehicleFacts` is the same read for a
// page outside the provider. Callers only use `useVehicleFacts`.
import { supabase } from './supabaseClient'
import { CAR_DEVICE_COLUMNS } from './carLink'
import type { CarLinkSnapshot } from './carLinkStore'
import { fetchMyCarUpdate } from './carReleases'
import { capacityEstimate, capacityPoints, fetchMyCarData, fmt } from './carData'
import { formatRelativeTime } from './format'
import { isOnline } from './carRemote'
import type { CarDevice, Model } from '../types'

/** What each model is (the nominal battery is a fact about the model, not about the owner's car). */
export const MODEL_INFO: Record<Model, { nominalKwh: number; extra: string }> = {
  E2: { nominalKwh: 44.94, extra: 'Autonomía estándar' },
  'E2+': { nominalKwh: 51.87, extra: 'Mayor autonomía · Pack ADAS' },
}

export interface VehicleFacts {
  /** The vehicle has a linked screen that is not revoked. */
  hasCar: boolean
  /** The car's odometer: the status row's reading, or the newest daily reading when the status has none. */
  odometer: { km: number; at: string | null } | null
  /** Newest `last_seen_at` among the active screens. */
  lastSeenAt: string | null
  /** The head unit's own software version (`car_status.fw_version`). */
  firmware: string | null
  /** The Mi Vigo app version on the screen (`car_devices.app_version`). */
  appVersion: string | null
  /** The community upgrades' version the car's updater installed. */
  updateSerial: number | null
  /**
   * The model the car says it is. The site reads none today (`car_status` has no such column), so this is always null; the
   * model editor already compares it with the owner's choice, so a future column only has to fill this in.
   */
  reportedModel: Model | null
}

const NONE: VehicleFacts = {
  hasCar: false,
  odometer: null,
  lastSeenAt: null,
  firmware: null,
  appVersion: null,
  updateSerial: null,
  reportedModel: null,
}

const CACHE_MS = 5_000
let cache: { at: number; value: Promise<VehicleFacts> } | null = null

/** Test hook: forget the cached read. */
export function resetVehicleFactsCache(): void {
  cache = null
}

async function loadVehicleFacts(): Promise<VehicleFacts> {
  const client = supabase
  if (!client) return NONE
  try {
    // RLS: members read their own vehicle's rows only. Every read is optional: a failure only leaves its facts out.
    const [devices, status, update] = await Promise.all([
      client.from('car_devices').select(CAR_DEVICE_COLUMNS),
      client.from('car_status').select('odometer_km, observed_at, fw_version').maybeSingle(),
      fetchMyCarUpdate(),
    ])
    const active = (devices.error ? [] : (devices.data ?? []))
      .filter((d) => !d.revoked_at)
      .sort((a, b) => (b.last_seen_at ?? '').localeCompare(a.last_seen_at ?? ''))
    const st = status.error ? null : status.data
    let odometer: VehicleFacts['odometer'] = null
    if (st?.odometer_km != null) odometer = { km: st.odometer_km, at: st.observed_at }
    else if (active.length > 0) {
      const log = await client
        .from('car_odometer_log')
        .select('day, odometer_km')
        .order('day', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (!log.error && log.data) odometer = { km: log.data.odometer_km, at: null }
    }
    return {
      hasCar: active.length > 0,
      odometer,
      lastSeenAt: active[0]?.last_seen_at ?? null,
      firmware: st?.fw_version ?? null,
      appVersion: active.find((d) => d.app_version)?.app_version ?? null,
      updateSerial: update?.serial ?? null,
      reportedModel: null,
    }
  } catch {
    return NONE
  }
}

export interface FactsExtras {
  /** The updater's installed serial (car_update_status). */
  updateSerial: number | null
  /** The newest daily odometer reading, read only when the status row has none. */
  odometerLog: number | null
}

const EXTRAS_CACHE_MS = 5_000
let extrasCache: { at: number; needLog: boolean; value: Promise<FactsExtras> } | null = null

/** Test hook: forget the cached extras. */
export function resetFactsExtrasCache(): void {
  extrasCache = null
}

async function readOdometerLog(): Promise<number | null> {
  const client = supabase
  if (!client) return null
  try {
    const log = await client
      .from('car_odometer_log')
      .select('day, odometer_km')
      .order('day', { ascending: false })
      .limit(1)
      .maybeSingle()
    return log.error || !log.data ? null : log.data.odometer_km
  } catch {
    return null
  }
}

async function loadFactsExtras(needLog: boolean): Promise<FactsExtras> {
  const [update, odometerLog] = await Promise.all([
    fetchMyCarUpdate().catch(() => null),
    needLog ? readOdometerLog() : Promise.resolve(null),
  ])
  return { updateSerial: update?.serial ?? null, odometerLog }
}

/**
 * The two facts that do not come with the shared car link: the updater's version and, when the status row has no odometer, the
 * newest daily reading. Cached for 5 s so cards mounted together share one read.
 */
export function fetchFactsExtras(needLog: boolean, now: number = Date.now()): Promise<FactsExtras> {
  if (!extrasCache || extrasCache.needLog !== needLog || now - extrasCache.at > EXTRAS_CACHE_MS) {
    extrasCache = { at: now, needLog, value: loadFactsExtras(needLog) }
  }
  return extrasCache.value
}

/** The facts from what the shared car link already read, plus the extras. Same result as `fetchVehicleFacts`. */
export function factsFromLink(
  link: Pick<CarLinkSnapshot, 'devices' | 'status'>,
  extras: FactsExtras
): VehicleFacts {
  const active: CarDevice[] = (link.devices ?? [])
    .filter((d) => !d.revoked_at)
    .sort((a, b) => (b.last_seen_at ?? '').localeCompare(a.last_seen_at ?? ''))
  const st = link.status
  let odometer: VehicleFacts['odometer'] = null
  if (st?.odometer_km != null) odometer = { km: st.odometer_km, at: st.observed_at }
  else if (active.length > 0 && extras.odometerLog != null) odometer = { km: extras.odometerLog, at: null }
  return {
    hasCar: active.length > 0,
    odometer,
    lastSeenAt: active[0]?.last_seen_at ?? null,
    firmware: st?.fw_version ?? null,
    appVersion: active.find((d) => d.app_version)?.app_version ?? null,
    updateSerial: extras.updateSerial,
    reportedModel: null,
  }
}

/** The caller's facts, cached for 5 s so cards mounted together share one read. */
export function fetchVehicleFacts(now: number = Date.now()): Promise<VehicleFacts> {
  if (!cache || now - cache.at > CACHE_MS) cache = { at: now, value: loadVehicleFacts() }
  return cache.value
}

/** Usable battery estimated from the car's charges (kWh per 100 %), or null while there are too few. */
export async function fetchBatteryEstimate(): Promise<number | null> {
  const data = await fetchMyCarData()
  return data ? capacityEstimate(capacityPoints(data.battery)) : null
}

// ---------------------------------------------------------------------------------------------- wording

/** "18.420 km". */
export function formatKm(km: number): string {
  return `${km.toLocaleString('es-UY')} km`
}

/** "hace 1 min" for a car fact with a time; undefined when the time is unknown. */
export function whenLabel(at: string | null | undefined, now: Date = new Date()): string | undefined {
  if (!at) return undefined
  const t = new Date(at)
  return Number.isNaN(t.getTime()) ? undefined : formatRelativeTime(t, now)
}

/** "Pantalla 1.4.2 · Mi Vigo 2.38 · Mejoras: versión 12": three different things, named once; null when nothing is known. */
export function softwareSummary(f: Pick<VehicleFacts, 'firmware' | 'appVersion' | 'updateSerial'>): string | null {
  const parts = [
    f.firmware && `Pantalla ${f.firmware}`,
    f.appVersion && `Mi Vigo ${f.appVersion}`,
    f.updateSerial != null && `Mejoras: versión ${f.updateSerial}`,
  ].filter((p): p is string => Boolean(p))
  return parts.length > 0 ? parts.join(' · ') : null
}

export interface ConnectionView {
  online: boolean
  value: string
  note: string | null
}

/** One «en línea / visto hace…» per screen: "En línea", or "Sin conexión" with when it was last seen. */
export function connectionView(lastSeenAt: string | null, now: Date = new Date()): ConnectionView {
  if (isOnline(lastSeenAt, now)) return { online: true, value: 'En línea', note: null }
  const seen = whenLabel(lastSeenAt, now)
  return { online: false, value: 'Sin conexión', note: seen ? `Visto ${seen}.` : 'Todavía no se conectó.' }
}

export interface BatteryFact {
  value: string
  source: 'user' | 'estimate'
  note: string
}

/**
 * Battery capacity, once: the estimate from the car's charges when there is one (with the factory figure of the model as its
 * basis), otherwise the factory figure of the model the owner chose. Null with neither.
 */
export function batteryFact(model: Model | null, estimateKwh: number | null): BatteryFact | null {
  const nominal = model ? `${fmt(MODEL_INFO[model].nominalKwh, 2)} kWh` : null
  if (estimateKwh != null) {
    return {
      value: `≈ ${fmt(estimateKwh)} kWh útiles`,
      source: 'estimate',
      note: nominal
        ? `Lo calculamos con las cargas de tu auto. De fábrica el ${model} trae ${nominal}.`
        : 'Lo calculamos con las cargas de tu auto. Elegí tu modelo para compararlo con lo que trae de fábrica.',
    }
  }
  if (!nominal) return null
  return {
    value: nominal,
    source: 'user',
    note: `De fábrica, según el ${model} que elegiste. Con las cargas de tu auto vamos a estimar cuánto rinde hoy.`,
  }
}

export type ModelComparison =
  | { kind: 'none' }
  | { kind: 'user-only'; chosen: Model }
  | { kind: 'car-only'; reported: Model }
  | { kind: 'agree'; chosen: Model }
  | { kind: 'differs'; chosen: Model; reported: Model }

/**
 * The owner's model against the one the car reports (if it ever does). The car's value is applied only when the owner taps
 * «Usar el del auto»: nothing is overwritten silently.
 */
export function compareModel(chosen: Model | null, reported: Model | null): ModelComparison {
  if (!reported) return chosen ? { kind: 'user-only', chosen } : { kind: 'none' }
  if (!chosen) return { kind: 'car-only', reported }
  return chosen === reported ? { kind: 'agree', chosen } : { kind: 'differs', chosen, reported }
}

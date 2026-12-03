// The facts a Vigo owner sees about the car, each with its source (specs/my-vigo-ia.md 3.1, issue #47): what the connected
// screen reported (odometer, software, online), what the owner chose (model, colour, plate) and what the site works out
// from the car's data (battery capacity). Inside Mi Vigo the facts are worked out from the shared car link (CarLinkContext, #48):
// `factsFromLink` plus the two reads that do not come with it (`fetchFactsExtras`). `fetchVehicleFacts` is the same read for a
// page outside the provider. Callers only use `useVehicleFacts`.
import { supabase } from './supabaseClient'
import { selectCarDevices } from './carLink'
import type { CarLinkSnapshot } from './carLinkStore'
import { fetchMyCarUpdate } from './carReleases'
import { capacityEstimate, capacityPoints, fetchMyCarData, fmt } from './carData'
import { formatRelativeTime } from './format'
import { isOnline } from './carRemote'
import { COLORS, MODELS } from '../context/UserPrefsContext'
import type { CarDevice, Color, Model } from '../types'

/** What each model is (the nominal battery is a fact about the model, not about the owner's car). */
export const MODEL_INFO: Record<Model, { nominalKwh: number; extra: string }> = {
  E2: { nominalKwh: 44.94, extra: 'Autonomía estándar' },
  'E2+': { nominalKwh: 51.87, extra: 'Mayor autonomía · Pack ADAS' },
}

/**
 * What the connected screens report about the car's model and paint (migration 0094, specs/car-model-color.md): the newest
 * report among the ACTIVE screens, per pair. The trim and the paint index are kept as numbers so a model or a color the site
 * does not know yet can be named later. Two active screens that disagree set the conflict flag: the newest is still named, but
 * nothing is applied automatically.
 */
export interface ReportedCar {
  /** The site's model (E2 / E2+), when the car reported one. */
  model: Model | null
  /** The trim number the car reported (any number, known to the site or not). */
  trim: number | null
  modelAt: string | null
  modelConflict: boolean
  /** The site's color, when the car reported a name the site has. */
  color: Color | null
  /** The paint index the car reported (any number, named by the site or not). */
  colorIndex: number | null
  colorAt: string | null
  colorConflict: boolean
}

export const NO_REPORT: ReportedCar = {
  model: null,
  trim: null,
  modelAt: null,
  modelConflict: false,
  color: null,
  colorIndex: null,
  colorAt: null,
  colorConflict: false,
}

function oneOf<T extends string>(list: readonly T[], v: unknown): T | null {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null
}

/**
 * The car's report from the screens' rows: per pair (model + trim, color + paint index) the newest `reported_at` among the
 * active (not revoked) screens that reported it. A revoked screen is ignored.
 */
export function reportedFromDevices(devices: readonly CarDevice[] | null | undefined): ReportedCar {
  const reporting = (devices ?? [])
    .filter((d) => !d.revoked_at && d.reported_at)
    .sort((a, b) => (b.reported_at ?? '').localeCompare(a.reported_at ?? ''))
  const withModel = reporting.filter((d) => d.reported_model != null || d.reported_trim != null)
  const withColor = reporting.filter((d) => d.reported_color != null || d.reported_color_index != null)
  const modelKey = (d: CarDevice) => `${d.reported_model ?? ''}|${d.reported_trim ?? ''}`
  const colorKey = (d: CarDevice) => `${d.reported_color ?? ''}|${d.reported_color_index ?? ''}`
  const m = withModel[0]
  const c = withColor[0]
  return {
    model: m ? oneOf(MODELS, m.reported_model) : null,
    trim: m?.reported_trim ?? null,
    modelAt: m?.reported_at ?? null,
    modelConflict: m ? withModel.some((d) => modelKey(d) !== modelKey(m)) : false,
    color: c ? oneOf(COLORS, c.reported_color) : null,
    colorIndex: c?.reported_color_index ?? null,
    colorAt: c?.reported_at ?? null,
    colorConflict: c ? withColor.some((d) => colorKey(d) !== colorKey(c)) : false,
  }
}

/** The model the site may apply by itself: one the car reported and every active screen agrees on. */
export function autoModel(r: ReportedCar): Model | null {
  return r.model && !r.modelConflict ? r.model : null
}

/**
 * The color the site may apply by itself: one the car reported, every active screen agrees on, and that is not white. White
 * (paint index 1) is also what a car nobody ever set reports, so it is shown with «Usar el del auto» but never applied silently.
 */
export function autoColor(r: ReportedCar): Color | null {
  return r.color && !r.colorConflict && r.color !== 'Blanco' && r.colorIndex !== 1 ? r.color : null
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
  /** The model the car says it is (`car_devices.reported_model`, newest active screen); null before 0094 or when it reports none. */
  reportedModel: Model | null
  /** The color the car says it is (`car_devices.reported_color`); null when it reports none or one the site has no name for. */
  reportedColor: Color | null
  /** The whole report: the trim and paint numbers, when, and whether the screens disagree. */
  reported: ReportedCar
}

const NONE: VehicleFacts = {
  hasCar: false,
  odometer: null,
  lastSeenAt: null,
  firmware: null,
  appVersion: null,
  updateSerial: null,
  reportedModel: null,
  reportedColor: null,
  reported: NO_REPORT,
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
      selectCarDevices(),
      client.from('car_status').select('odometer_km, observed_at, fw_version').maybeSingle(),
      fetchMyCarUpdate(),
    ])
    const reported = reportedFromDevices(devices.error ? [] : devices.data)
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
      reportedModel: reported.model,
      reportedColor: reported.color,
      reported,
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
  const reported = reportedFromDevices(link.devices)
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
    reportedModel: reported.model,
    reportedColor: reported.color,
    reported,
  }
}

const REPORTED_CACHE_MS = 5_000
let reportedCache: { at: number; value: Promise<ReportedCar> } | null = null

/** Test hook: forget the cached report. */
export function resetReportedCarCache(): void {
  reportedCache = null
}

/**
 * Only the car's report (one read of the screens), for the one place that is not a card: the rule that applies the car's model
 * once (ProfilePrefsSync). Any failure is «nothing reported». Cached for 5 s.
 */
export function fetchReportedCar(now: number = Date.now()): Promise<ReportedCar> {
  if (!reportedCache || now - reportedCache.at > REPORTED_CACHE_MS) {
    const value = selectCarDevices()
      .then((r) => (r.error ? NO_REPORT : reportedFromDevices(r.data)))
      .catch(() => NO_REPORT)
    reportedCache = { at: now, value }
  }
  return reportedCache.value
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

export type Comparison<T extends string> =
  | { kind: 'none' }
  | { kind: 'user-only'; chosen: T }
  | { kind: 'car-only'; reported: T }
  | { kind: 'agree'; chosen: T }
  | { kind: 'differs'; chosen: T; reported: T }
export type ModelComparison = Comparison<Model>
export type ColorComparison = Comparison<Color>

/**
 * The owner's choice (model or color) against the one the car reports. Past the one-time rule of ProfilePrefsSync the car's value
 * is applied only when the owner taps «Usar el del auto»: a choice is never overwritten silently.
 */
export function compareReported<T extends string>(chosen: T | null, reported: T | null): Comparison<T> {
  if (!reported) return chosen ? { kind: 'user-only', chosen } : { kind: 'none' }
  if (!chosen) return { kind: 'car-only', reported }
  return chosen === reported ? { kind: 'agree', chosen } : { kind: 'differs', chosen, reported }
}

export const compareModel = (chosen: Model | null, reported: Model | null): ModelComparison =>
  compareReported(chosen, reported)
export const compareColor = (chosen: Color | null, reported: Color | null): ColorComparison =>
  compareReported(chosen, reported)

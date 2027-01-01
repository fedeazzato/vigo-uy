// Publishing a trip sent from the car (specs/trip-publish.md, #292). The database decides what is hidden and cuts the route
// (migration 0154: trip_publish_preview / trip_publish); this file asks it, reads its answer and proposes the fields that it cannot
// know: the towns and how much to hide. The towns come from our own list, compared here: the ends of a trip are never sent to a map or
// search service.
import { CITY_COORDINATES } from '../../supabase/functions/_shared/cityCoordinates'
import { supabase } from './supabaseClient'
import { haversineKm } from './geo'
import { draftRoute } from './carTripDrafts'
import { toFriendlyError } from './errors'
import type { CarTripDraftRow, ChargingStation, Model, TripChargingStop, TripDrive, TripLog } from '../types'
import type { Json } from './database.types'

export type LatLng = [number, number]
export type HideKm = 1 | 2 | 5 | 10
export const HIDE_KM: HideKm[] = [1, 2, 5, 10]

/** What the owner decided. What it does not say stays as the database proposes: both ends hidden. */
export interface PublishChoice {
  km?: HideKm
  /** `start`, `end`, `charge:N`, `halt:N` */
  places?: Record<string, 'hide' | 'show'>
  drives_out?: number[]
  stops_out?: number[]
  /** charge N -> the station the owner picked */
  stations?: Record<string, string>
  route?: false
}

/** What everybody will read. */
export interface PublicTrip {
  distance_km: number | null
  distance_approx: boolean
  consumption_kwh_100km: number | null
  average_speed_kmh: number | null
  starting_charge_percentage: number | null
  ending_charge_percentage: number | null
  climate_pct: number | null
  outside_temp_c: number | null
  outside_temp_approx: boolean
  drives: TripDrive[] | null
  charging_stops: TripChargingStop[]
  lines: LatLng[][]
  start_hidden: boolean
  end_hidden: boolean
  hidden_stops: number
  has_gap: boolean
}

export interface PublishPlace {
  key: string
  hidden: boolean
  default: boolean
  /** Hidden in another published trip: this one cannot show it. */
  locked: boolean
  reason?: 'no_station' | 'long_stay' | 'gap' | null
  at?: number
  stay_min?: number
  station?: string | null
}

export interface PublishCharge {
  n: number
  started_at: number
  ended_at: number
  start_soc: number | null
  end_soc: number | null
  station_id: string | null
  station_name: string | null
  included: boolean
  hidden: boolean
  located: boolean
}

export interface PublishPreview {
  public: PublicTrip
  own: {
    km: HideKm
    areas: { lat: number; lng: number; r: number }[]
    places: PublishPlace[]
    charges: PublishCharge[]
    drives_in: number[]
  }
  fingerprint: string
}

export interface DraftDrive {
  started_at: number
  ended_at: number
  distance_km: number
  points: number
  start_soc?: number
  end_soc?: number
  climate_pct?: number
  temp_c?: number
  temp_approx?: boolean
}

export interface PublishDraft {
  row: CarTripDraftRow
  /** The drives as sent; a draft of an older car counts as one (`realDrives: false`). */
  drives: DraftDrive[]
  realDrives: boolean
  tripId: string | null
  choice: PublishChoice | null
}

const DRAFT_COLUMNS =
  'id, vehicle_id, device_id, client_id, started_at, ended_at, trip_count, distance_km, energy_kwh, start_soc, end_soc, avg_speed_kmh, route, charges, status, used_at, received_at'

/** `unavailable`: the database does not know how to publish yet (before 0154), so the trip form is offered instead. */
export async function fetchPublishDraft(id: string): Promise<PublishDraft | 'unavailable' | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.from('car_trip_drafts').select(`${DRAFT_COLUMNS}, drives, trip_id, choice`).eq('id', id).maybeSingle()
    if (error) return error.code === '42703' || error.code === 'PGRST204' ? 'unavailable' : null
    if (!data || data.status === 'discarded') return null
    const { drives, trip_id, choice, ...row } = data
    return toPublishDraft(row, drives, trip_id, choice)
  } catch {
    return null
  }
}

/** The draft alone, for the form, where publishing is not available. */
export async function fetchDraftRow(id: string): Promise<CarTripDraftRow | null> {
  if (!supabase) return null
  const { data } = await supabase.from('car_trip_drafts').select(DRAFT_COLUMNS).eq('id', id).maybeSingle()
  return data
}

export function toPublishDraft(row: CarTripDraftRow, drives: Json, tripId: string | null, choice: Json): PublishDraft {
  const real = Array.isArray(drives) && drives.length > 0
  return {
    row,
    realDrives: real,
    drives: real
      ? (drives as unknown as DraftDrive[])
      : [
          {
            started_at: Date.parse(row.started_at),
            ended_at: Date.parse(row.ended_at),
            distance_km: Number(row.distance_km),
            points: draftRoute(row).length,
            start_soc: row.start_soc ?? undefined,
            end_soc: row.end_soc ?? undefined,
          },
        ],
    tripId,
    choice: choice && typeof choice === 'object' && !Array.isArray(choice) ? choice : null,
  }
}

/** The draft's own route, a line per drive; only the drives in `included`. */
export function driveLines(draft: PublishDraft, included: number[]): LatLng[][] {
  const route = draftRoute(draft.row)
  let from = 0
  return draft.drives
    .map((d) => route.slice(from, (from += d.points)))
    .filter((line, i) => included.includes(i) && line.length > 0)
}

// ── The calls ────────────────────────────────────────────────────────────

const ERRORS: Record<string, string> = {
  not_found: 'No encontramos este viaje. Puede que otra persona de la familia lo haya descartado.',
  nothing_left: 'Dejá al menos un tramo.',
  too_many_stops: 'Un viaje muestra hasta 20 paradas. Sacá algunas en «Qué incluye».',
  missing_city: 'Falta el origen o el destino.',
  missing_model: 'Falta elegir el modelo.',
  other_author: 'Este viaje ya lo publicó otra persona de tu familia. Solo esa persona puede cambiarlo.',
  changed: 'Algo cambió desde que lo miraste. Revisalo de nuevo y publicalo.',
}
const GENERIC = 'No pudimos preparar el viaje. Revisá tu conexión y probá de nuevo.'

export interface CallError {
  error: string
  code: string
}

function callError(code: string): CallError {
  return { code, error: ERRORS[code] ?? GENERIC }
}

function failed(error: { code?: string; message: string }): CallError {
  if (error.code === 'PGRST202' || error.code === '42883') return callError('unavailable')
  return { code: 'failed', error: error.code === 'P0001' ? toFriendlyError(error) : GENERIC }
}

export async function previewTrip(draftId: string, choice: PublishChoice): Promise<PublishPreview | CallError> {
  if (!supabase) return callError('failed')
  try {
    const { data, error } = await supabase.rpc('trip_publish_preview', { p_draft: draftId, p_choice: choice as unknown as Json })
    if (error) return failed(error)
    const r = data as unknown as (PublishPreview & { error?: string }) | null
    return !r || r.error ? callError(r?.error ?? 'failed') : r
  } catch {
    return callError('failed')
  }
}

export interface PublishFields {
  origin: string
  destination: string
  trip_date: string
  model: Model | null
  rating: number | null
  notes: string
  is_public: boolean
}

export async function publishTrip(draftId: string, choice: PublishChoice, fields: PublishFields, fingerprint: string): Promise<{ tripId: string } | CallError> {
  if (!supabase) return callError('failed')
  try {
    const { data, error } = await supabase.rpc('trip_publish', {
      p_draft: draftId,
      p_choice: choice as unknown as Json,
      p_fields: fields as unknown as Json,
      p_fingerprint: fingerprint,
    })
    if (error) return failed(error)
    const r = data as unknown as { trip_id?: string; error?: string } | null
    return r?.trip_id ? { tripId: r.trip_id } : callError(r?.error ?? 'failed')
  } catch {
    return callError('failed')
  }
}

/** Deletes the draft with its full route. What is published stays as it is. */
export async function deleteFullRoute(draftId: string): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.from('car_trip_drafts').delete().eq('id', draftId)
  return !error
}

export type TripFields = Pick<TripLog, 'id' | 'user_id' | 'origin' | 'destination' | 'trip_date' | 'model' | 'rating' | 'notes' | 'is_public'>

export async function fetchTripFields(tripId: string): Promise<TripFields | null> {
  if (!supabase) return null
  const { data } = await supabase
    .from('trip_logs')
    .select('id, user_id, origin, destination, trip_date, model, rating, notes, is_public')
    .eq('id', tripId)
    .maybeSingle()
  return data ? { ...data, model: data.model as Model | null } : null
}

/** Trip -> its draft, for the published trips whose full route the family still keeps. Empty on any error. */
export async function fetchPublishedDrafts(): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!supabase) return out
  try {
    const { data } = await supabase.from('car_trip_drafts').select('id, trip_id').not('trip_id', 'is', null)
    for (const d of data ?? []) if (d.trip_id) out.set(d.trip_id, d.id)
  } catch {
    // none
  }
  return out
}

// ── The published route ──────────────────────────────────────────────────

export interface TripRoute {
  lines: LatLng[][]
  start_hidden: boolean
  end_hidden: boolean
  hidden_stops: number
  has_gap: boolean
}

/** The route of a trip published from the car; null when it has none (written by hand, before 0154, or any error). */
export async function fetchTripRoute(tripId: string): Promise<TripRoute | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('trip_routes')
      .select('lines, start_hidden, end_hidden, hidden_stops, has_gap')
      .eq('trip_id', tripId)
      .maybeSingle()
    if (error || !data || !Array.isArray(data.lines)) return null
    return { ...data, lines: data.lines as unknown as LatLng[][] }
  } catch {
    return null
  }
}

/** «Quien lo publicó escondió la salida, la llegada y una parada.», or null. */
export function hiddenText(r: Pick<TripRoute, 'start_hidden' | 'end_hidden' | 'hidden_stops'>): string | null {
  const parts = [
    r.start_hidden && 'la salida',
    r.end_hidden && 'la llegada',
    r.hidden_stops > 0 && (r.hidden_stops === 1 ? 'una parada' : `${r.hidden_stops} paradas`),
  ].filter((x): x is string => !!x)
  if (parts.length === 0) return null
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`
  return `Quien lo publicó escondió ${list}.`
}

/** The places of the stops that link a station. */
export function stopPositions(trip: Pick<TripLog, 'charging_stops'>, stations: ChargingStation[]): LatLng[] {
  const byId = new Map(stations.map((s) => [s.id, s]))
  return trip.charging_stops.flatMap((c) => {
    const s = c.station_id ? byId.get(c.station_id) : undefined
    return s ? [[s.lat, s.lng] as LatLng] : []
  })
}

export const firstPoint = (r: Pick<TripRoute, 'lines' | 'start_hidden'>) => (r.start_hidden ? null : (r.lines[0]?.[0] ?? null))
export const lastPoint = (r: Pick<TripRoute, 'lines' | 'end_hidden'>) => (r.end_hidden ? null : (r.lines[r.lines.length - 1]?.slice(-1)[0] ?? null))

/** Was it published from the car? Only those have a route of their own. */
export function isCarTrip(trip: TripLog): boolean {
  return !!trip.distance_approx || trip.consumption_kwh_100km != null || trip.climate_pct != null || trip.outside_temp_c != null || !!trip.drives
}

// ── Hidden places ────────────────────────────────────────────────────────

export interface HiddenPlace {
  id: string
  lat: number
  lng: number
  km: number
  trips: number
}

/** The places the family hides in its published trips; null when the feature is not there. */
export async function fetchHiddenPlaces(): Promise<HiddenPlace[] | null> {
  if (!supabase) return null
  try {
    const [places, uses] = await Promise.all([
      supabase.from('trip_hidden_places').select('id, lat, lng, km').eq('active', true).order('created_at'),
      supabase.from('trip_hidden_uses').select('place_id'),
    ])
    if (places.error || uses.error) return null
    return places.data.map((p) => ({ ...p, trips: uses.data.filter((u) => u.place_id === p.id).length }))
  } catch {
    return null
  }
}

export async function forgetHiddenPlace(id: string): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('trip_hidden_place_forget', { p_place: id })
  return !error && (data as { ok?: boolean } | null)?.ok === true
}

// ── Towns ────────────────────────────────────────────────────────────────

const CITIES = Object.entries(CITY_COORDINATES as unknown as Record<string, LatLng>)

// Towns large enough to be named for a hidden end; a smaller one is «Zona de <the nearest of these>» (H10).
const MAIN_TOWNS = new Set([
  'Artigas', 'Barros Blancos', 'Bella Unión', 'Canelones', 'Carmelo', 'Chuy', 'Ciudad de la Costa', 'Colonia del Sacramento', 'Dolores', 'Durazno',
  'Florida', 'Fray Bentos', 'Juan Lacaze', 'Las Piedras', 'Maldonado', 'Melo', 'Mercedes', 'Minas', 'Montevideo', 'Nueva Helvecia', 'Pando',
  'Paso de los Toros', 'Paysandú', 'Punta del Este', 'Río Branco', 'Rivera', 'Rocha', 'Salto', 'San Carlos', 'San José de Mayo', 'Santa Lucía',
  'Tacuarembó', 'Treinta y Tres', 'Trinidad', 'Young',
])

// How far from its center a place still counts as in town.
const TOWN_KM = 4
const CAPITAL_KM = 12
// Uruguay, roughly. Outside it (and outside our towns) the owner types the place: «Zona de Salto» would be wrong for Concordia.
const COUNTRY: LatLng[] = [
  [-30.15, -57.65], [-30.85, -57.9], [-31.4, -58], [-32, -58.17], [-32.35, -58.13], [-33.1, -58.4], [-33.9, -58.48], [-34.2, -58.2], [-34.5, -57.95],
  [-34.55, -57.3], [-35, -56.2], [-35.05, -54.9], [-34.6, -54], [-33.75, -53.35], [-33.2, -53.6], [-32.6, -53.1], [-32.1, -53.7], [-31.7, -54.4],
  [-30.9, -55.55], [-30.6, -56], [-30.35, -56.5], [-30.1, -57.1],
]

function inCountry([lat, lng]: LatLng): boolean {
  let inside = false
  for (let i = 0, j = COUNTRY.length - 1; i < COUNTRY.length; j = i++) {
    const [aLat, aLng] = COUNTRY[i]
    const [bLat, bLng] = COUNTRY[j]
    if (aLat > lat !== bLat > lat && lng < ((bLng - aLng) * (lat - aLat)) / (bLat - aLat) + aLng) inside = !inside
  }
  return inside
}

function nearest(p: LatLng, towns: [string, LatLng][]): { name: string; km: number } {
  let best = { name: '', km: Infinity }
  for (const [name, [lat, lng]] of towns) {
    const km = haversineKm({ lat: p[0], lng: p[1] }, { lat, lng })
    if (km < best.km) best = { name, km }
  }
  return best
}

const townRadius = (name: string) => (name === 'Montevideo' ? CAPITAL_KM : TOWN_KM)

/** Outside every town of our list: there are few houses around, so 1 km is not enough. */
export function isCountryside(p: LatLng): boolean {
  return !CITIES.some(([name, [lat, lng]]) => haversineKm({ lat: p[0], lng: p[1] }, { lat, lng }) <= townRadius(name))
}

/** The name proposed for an end; '' abroad. */
export function proposeTown(p: LatLng, hidden: boolean): string {
  const inTown = nearest(p, CITIES)
  if (inTown.km <= townRadius(inTown.name) && (!hidden || MAIN_TOWNS.has(inTown.name))) return inTown.name
  if (!inCountry(p) && inTown.km > townRadius(inTown.name)) return ''
  const main = nearest(p, CITIES.filter(([name]) => MAIN_TOWNS.has(name)))
  return main.km <= townRadius(main.name) ? main.name : `Zona de ${main.name}`
}

/** 5 km when an end is in the countryside, 1 km otherwise. */
export function defaultKm(lines: LatLng[][]): HideKm {
  const first = lines[0]?.[0]
  const last = lines[lines.length - 1]?.slice(-1)[0]
  return [first, last].some((p) => p && isCountryside(p)) ? 5 : 1
}

// ── Words ────────────────────────────────────────────────────────────────

const number = (n: number, digits = 1) => n.toLocaleString('es-UY', { maximumFractionDigits: digits })

/** «16,1», «≈ 16,5»: a rounded or approximate figure always says so. */
export function figure(n: number, approx = false, unit = ''): string {
  return `${approx ? '≈ ' : ''}${number(n)}${unit}`
}

type Figures = Pick<TripLog, 'consumption_kwh_100km' | 'distance_approx' | 'climate_pct' | 'outside_temp_c' | 'outside_temp_approx'>

/** The tiles of a trip's figures that the car measured. */
export function carFigures(t: Figures): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = []
  if (t.consumption_kwh_100km != null) out.push({ value: figure(t.consumption_kwh_100km), label: 'Consumo (kWh/100 km)' })
  if (t.climate_pct != null) out.push({ value: figure(t.climate_pct, t.distance_approx, ' %'), label: 'Del tiempo con climatizador' })
  if (t.outside_temp_c != null) out.push({ value: figure(t.outside_temp_c, t.outside_temp_approx, ' °C'), label: 'Temperatura afuera' })
  return out
}

/** «climatizador el 80 % del tiempo · 27 °C afuera · 16 kWh/100 km»; '' when nothing is known. */
export function driveText(d: TripDrive, rounded: boolean): string {
  const parts: string[] = []
  if (d.climate_pct != null)
    parts.push(d.climate_pct === 0 && !rounded ? 'Sin climatizador' : `Climatizador ${figure(d.climate_pct, rounded, ' %')} del tiempo`)
  if (d.outside_temp_c != null) parts.push(`${figure(d.outside_temp_c, d.outside_temp_approx, ' °C')} afuera`)
  if (d.consumption_kwh_100km != null) parts.push(`${figure(d.consumption_kwh_100km, rounded)} kWh/100 km`)
  return parts.join(' · ')
}

/** «Montevideo → Cargador UTE», from the stops around the drive; null when it starts or ends somewhere that is not a stop of the trip. */
export function driveEnds(drives: TripDrive[], i: number, origin: string, destination: string, stops: TripChargingStop[]): string | null {
  const before = drives[i].after_stops
  const prev = drives[i - 1]
  const next = drives[i + 1]
  if ((prev && prev.after_stops === before) || (next && next.after_stops === before)) return null
  const from = i === 0 ? origin : stops[before - 1]?.name
  const to = next ? stops[before]?.name : destination
  return from && to ? `${from} → ${to}` : null
}

/** Why some figures carry «≈»; null when none does. */
export function approxNote(t: Figures & { drives?: TripDrive[] | null }): string | null {
  const temp = (t.outside_temp_c != null && t.outside_temp_approx) || !!t.drives?.some((d) => d.outside_temp_approx)
  const parts = [
    t.distance_approx && '≈ redondeado, porque una parte del viaje está escondida. La batería cerca de lo escondido también.',
    temp && `${t.distance_approx ? 'En la temperatura, ≈' : '≈'} es un promedio aproximado.`,
  ].filter(Boolean)
  return parts.length ? parts.join(' ') : null
}

const PART_OF_DAY = (h: number) => (h < 6 ? 'a la madrugada' : h < 13 ? 'a la mañana' : h < 20 ? 'a la tarde' : 'a la noche')

/** «la parada del sábado a la noche» */
export function stopWhen(ms: number): string {
  const d = new Date(ms)
  return `la parada del ${d.toLocaleDateString('es-UY', { weekday: 'long' })} ${PART_OF_DAY(d.getHours())}`
}

export function stayText(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`
}

/** One row per place: a stop can have two points (a drive is missing in between). Only the ends and the stops that may be a home. */
export function placesToShow(places: PublishPlace[]): PublishPlace[] {
  const out: PublishPlace[] = []
  for (const p of places) {
    const end = p.key === 'start' || p.key === 'end'
    if (!end && !p.default && !p.hidden) continue
    const same = out.find((x) => x.key === p.key)
    if (same) {
      same.hidden = same.hidden || p.hidden
      same.locked = same.locked || p.locked
    } else out.push({ ...p })
  }
  return out
}

/** «Salida, llegada y una parada escondidas.» */
export function hiddenSummary(places: PublishPlace[]): string {
  const shown = placesToShow(places)
  const start = shown.some((p) => p.key === 'start' && p.hidden)
  const end = shown.some((p) => p.key === 'end' && p.hidden)
  const stops = shown.filter((p) => p.key !== 'start' && p.key !== 'end' && p.hidden).length
  const words = [start && 'salida', end && 'llegada', stops > 0 && (stops === 1 ? 'una parada' : `${stops} paradas`)].filter((x): x is string => !!x)
  if (words.length === 0) return 'No escondés nada: se ve el recorrido completo.'
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} y ${words[words.length - 1]}`
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} ${words.length === 1 && stops < 2 ? 'escondida' : 'escondidas'}.`
}

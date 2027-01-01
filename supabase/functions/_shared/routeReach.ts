// «¿Llego a…?» from the car, wire protocol v1 (specs/route-reach.md, #302): the request handler of the Edge Function `route-reach`.
// A town's name, the car's rounded position and its battery go in; enough, tight or not enough comes out, decided by the planner of the
// site (reach.ts, routePlan.ts).
//
// Pure TypeScript: the Deno entry point (../route-reach/index.ts) injects the database functions of migration 0156, the public station
// reads, fetch and the secret; Vitest tests this module under Node.
//
// Kept: towns found on the map, by a keyed hash of the text (never who asked). Never kept and never logged: the place asked, the position,
// the battery, the road. The log is one word about the outcome.
import { haversineKm } from './geo.ts'
import { clientIp } from './ocmStations.ts'
import type { RpcResult } from './ocmStations.ts'
import { OSRM_SERVERS, askOsrm } from './osrm.ts'
import type { Road } from './osrm.ts'
import { curatedPlaces, geocoderUrls, readGeocoder, readPlace, readPlaces } from './reachPlaces.ts'
import type { Place, PlaceQuery } from './reachPlaces.ts'
import { reach, routeUse } from './reach.ts'
import { isFlaky, recentFailures } from './recentFailures.ts'
import type { StationReportLite } from './recentFailures.ts'
import { MAX_DETOUR_KM, buildRouteGeometry, stationCandidates, totalKm } from './routePlan.ts'
import type { RouteGeometry, StationRow } from './routePlan.ts'

export const REACH_USER_AGENT = 'WikiVigo/1 (route-reach)'
export const REACH_ATTRIBUTION = '© OpenStreetMap, OSRM'
/** The car waits 8 s. */
export const TOTAL_MS = 7000
const GEOCODER_MS = 2500
const ROAD_MS = 3500
/** Less than this left: not worth a request. */
const MIN_STEP_MS = 400
/** Further than this in a straight line no road is asked. */
export const MAX_STRAIGHT_KM = 1500
const MAX_BODY = 2000

export interface Box {
  south: number
  north: number
  west: number
  east: number
}

export interface NearStations {
  stations: StationRow[]
  reliability: { station_id: string; report_count: number; failure_ratio: number }[]
  reports: StationReportLite[]
}

export interface ReachDeps {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** The public stations inside a box with their public reports; null when they cannot be read. */
  stationsIn: (box: Box, signal: AbortSignal) => Promise<NearStations | null>
  /** Key of the hashes (the service role key: never stored, never sent). */
  secret: string
  now: () => number
  sleep: (ms: number) => Promise<void>
  log?: (word: string) => void
}

type Failure = 'bad_request' | 'method' | 'origin' | 'rate_limited' | 'busy' | 'upstream' | 'server'
const STATUS: Record<Failure, number> = {
  bad_request: 400,
  origin: 403,
  method: 405,
  rate_limited: 429,
  server: 500,
  upstream: 502,
  busy: 503,
}

class Stop extends Error {
  readonly failure: Failure
  readonly retryAfter: number | undefined
  constructor(failure: Failure, retryAfter?: number) {
    super(failure)
    this.failure = failure
    this.retryAfter = retryAfter
  }
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  })

/** 32 hex characters of HMAC-SHA256: what the database sees of an address or a text. */
async function keyed(secret: string, text: string): Promise<string> {
  const bytes = (s: string) => new TextEncoder().encode(s)
  const key = await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes(text)))
  return Array.from(mac.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
}

interface Ask {
  place: string
  region: string | null
  lat: number
  lng: number
  soc: number
  kwh: number
  town: number | null
  road: number | null
}

const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

/** The body, or null. The position is rounded again here (about 100 m), whatever the caller sent. */
export function readAsk(v: unknown): Ask | null {
  if (typeof v !== 'object' || v === null) return null
  const b = v as Record<string, unknown>
  if (b.v !== 1 || typeof b.place !== 'string' || b.place.length > 120) return null
  if (b.region != null && (typeof b.region !== 'string' || b.region.length > 120)) return null
  if (
    !within(b.lat, -90, 90) ||
    !within(b.lng, -180, 180) ||
    !within(b.soc, 0, 100) ||
    !within(b.kwh, 20, 150)
  )
    return null
  if ((b.town != null && typeof b.town !== 'number') || (b.road != null && typeof b.road !== 'number'))
    return null
  const round = (n: number) => Math.round(n * 1000) / 1000
  return {
    place: b.place,
    region: b.region ?? null,
    lat: round(b.lat),
    lng: round(b.lng),
    soc: b.soc,
    kwh: b.kwh,
    town: b.town ?? null,
    road: b.road ?? null,
  }
}

/** The clock of one request and its turns with the map services. */
class Trip {
  private readonly deps: ReachDeps
  private readonly end: number
  constructor(deps: ReachDeps) {
    this.deps = deps
    this.end = deps.now() + TOTAL_MS
  }
  left(): number {
    return this.end - this.deps.now()
  }
  async call(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const r = await this.deps.rpc(fn, args)
    if (r.error) throw new Stop('server')
    return r.data
  }
  /** Waits for the service's turn. False = not now. */
  async turn(service: string): Promise<boolean> {
    const wait = await this.call('route_reach_turn', { p_service: service })
    if (typeof wait !== 'number' || this.left() - wait < MIN_STEP_MS) return false
    if (wait > 0) await this.deps.sleep(wait)
    return true
  }
  async refused(service: string, status: number | undefined): Promise<void> {
    if (status === 429 || status === 403) await this.call('route_reach_block', { p_service: service })
  }
  signal(ms: number): AbortSignal {
    return AbortSignal.timeout(Math.max(1, Math.min(ms, this.left())))
  }
}

async function geocode(q: PlaceQuery, key: string, trip: Trip, deps: ReachDeps): Promise<Place[]> {
  let places: Place[] = []
  for (const url of geocoderUrls(q)) {
    if (!(await trip.turn('nominatim'))) throw new Stop('busy')
    let res: Response
    let body: unknown
    try {
      res = await deps.fetch(url, {
        headers: { 'User-Agent': REACH_USER_AGENT },
        signal: trip.signal(GEOCODER_MS),
      })
      body = res.ok ? await res.json() : null
    } catch {
      throw new Stop('upstream')
    }
    if (!res.ok) {
      await trip.refused('nominatim', res.status)
      throw new Stop('upstream')
    }
    const found = readGeocoder(body, q)
    if (found === null) throw new Stop('upstream')
    places = found
    if (places.length > 0) break
  }
  await trip.call('route_reach_remember', { p_place: key, p_places: places })
  return places
}

/** The road, or null when the map says that none joins the two places. */
async function findRoad(
  from: [number, number],
  to: [number, number],
  trip: Trip,
  deps: ReachDeps
): Promise<Road | null> {
  let asked = false
  for (const server of OSRM_SERVERS) {
    if (trip.left() < MIN_STEP_MS || !(await trip.turn(server.id))) continue
    asked = true
    const r = await askOsrm(server, [from, to], {
      fetch: deps.fetch,
      speeds: true,
      headers: { 'User-Agent': REACH_USER_AGENT },
      signal: trip.signal(ROAD_MS),
    })
    if ('road' in r) return r.road
    if (r.error === 'none') return null
    await trip.refused(server.id, r.status)
  }
  throw new Stop(asked ? 'upstream' : 'busy')
}

function boxOf(route: RouteGeometry): Box {
  const box: Box = { south: 90, north: -90, west: 180, east: -180 }
  for (const [lat, lng] of route.coords) {
    box.south = Math.min(box.south, lat)
    box.north = Math.max(box.north, lat)
    box.west = Math.min(box.west, lng)
    box.east = Math.max(box.east, lng)
  }
  const dLat = MAX_DETOUR_KM / 110
  const dLng =
    dLat / Math.max(0.2, Math.cos((Math.max(Math.abs(box.south), Math.abs(box.north)) * Math.PI) / 180))
  return { south: box.south - dLat, north: box.north + dLat, west: box.west - dLng, east: box.east + dLng }
}

async function answer(
  ask: Ask,
  client: string,
  trip: Trip,
  deps: ReachDeps
): Promise<Record<string, unknown>> {
  const q = readPlace(ask.place, ask.region)
  let places = q === null ? [] : curatedPlaces(q)
  const key =
    q !== null && places === null
      ? await keyed(deps.secret, `route-reach-place|${q.town}|${q.region ?? ''}|${q.whole}`)
      : null
  const begin = (await trip.call('route_reach_begin', { p_client: client, p_place: key })) as {
    error?: string
    retry_after?: number
    places?: unknown
  } | null
  if (begin?.error) throw new Stop('rate_limited', Number(begin.retry_after) || 60)
  if (places === null && q !== null && key !== null)
    places = readPlaces(begin?.places) ?? (await geocode(q, key, trip, deps))
  if (!places || places.length === 0) return { status: 'unknown' }
  if (places.length > 1) {
    return {
      status: 'several',
      place: places[0].name,
      regions: places.map((p) => p.region ?? p.country ?? p.name),
    }
  }

  const [to] = places
  if (haversineKm({ lat: ask.lat, lng: ask.lng }, to) > MAX_STRAIGHT_KM)
    return { status: 'no_route', place: to.name }
  const road = await findRoad([ask.lat, ask.lng], [to.lat, to.lng], trip, deps)
  if (road === null) return { status: 'no_route', place: to.name }

  const route = buildRouteGeometry(road.coords)
  const inputs = {
    totalKm: totalKm(route),
    batteryKwh: ask.kwh,
    soc: ask.soc,
    use: routeUse(ask.town, ask.road),
  }
  let result = reach(inputs, road.stretches, [])
  if (result.answer !== 'enough') {
    // «No encontré un cargador» is only said when the stations were read.
    const near = await deps.stationsIn(boxOf(route), trip.signal(TOTAL_MS)).catch(() => null)
    if (near === null) throw new Stop('server')
    const flaky = new Set(
      near.reliability
        .filter((r) => isFlaky(Number(r.report_count), Number(r.failure_ratio)))
        .map((r) => r.station_id)
    )
    const failing = recentFailures(near.reports, new Date(deps.now()))
    result = reach(inputs, road.stretches, stationCandidates(route, near.stations, flaky, failing))
  }
  return {
    status: 'reach',
    answer: result.answer,
    place: to.name,
    km: Math.max(1, Math.round(inputs.totalKm)),
    arrival: result.arrivalSoc,
    stop: result.stop,
    attribution: REACH_ATTRIBUTION,
  }
}

/**
 * POST {v: 1, place, region?, lat, lng, soc, kwh, town?, road?}: the answer. A POST so that the place and the position are in no address.
 * GET: {ok: true} when the function and its migration are live; the car shows the order only then.
 * Only the car asks: a web page (any Origin) is refused.
 */
export async function handleRouteReach(req: Request, deps: ReachDeps): Promise<Response> {
  const log = deps.log ?? (() => undefined)
  try {
    if (req.headers.get('origin') !== null) throw new Stop('origin')
    if (req.method !== 'GET' && req.method !== 'POST') throw new Stop('method')
    if (deps.secret === '') throw new Stop('server')
    const client = await keyed(deps.secret, `route-reach-client|${clientIp(req)}`)
    const trip = new Trip(deps)
    if (req.method === 'GET') {
      const begin = (await trip.call('route_reach_begin', { p_client: client, p_place: null })) as {
        error?: string
        retry_after?: number
      } | null
      if (begin?.error) throw new Stop('rate_limited', Number(begin.retry_after) || 60)
      return json(200, { v: 1, ok: true })
    }
    const text = await req.text()
    let body: unknown = null
    try {
      if (text.length <= MAX_BODY) body = JSON.parse(text)
    } catch {
      // null: a bad request
    }
    const ask = readAsk(body)
    if (!ask) throw new Stop('bad_request')
    const out = await answer(ask, client, trip, deps)
    log(out.status as string)
    return json(200, { v: 1, ...out })
  } catch (e) {
    const stop = e instanceof Stop ? e : new Stop('server')
    log(stop.failure)
    return json(
      STATUS[stop.failure],
      { v: 1, error: stop.failure, ...(stop.retryAfter ? { retry_after: stop.retryAfter } : {}) },
      stop.retryAfter ? { 'Retry-After': String(stop.retryAfter) } : {}
    )
  }
}

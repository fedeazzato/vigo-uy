// The road between places, from the free OSRM servers (#289, specs/trip-map.md, specs/route-reach.md). One copy for the site
// (src/lib/osrmRouting.ts) and the Edge Function `route-reach`. Pure TypeScript: the caller brings `fetch`.
//
// FOSSGIS's server first, OSRM's own demo server when it does not answer. Their rules (read 2027-01-01):
//   https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/  requests started by people only, 10 a minute on average over
//     every user of the application, a User-Agent of its own, attribution with a «fix the map» link,
//     the operator's e-mail easy to find on the site (src/lib/contact.ts);
//   https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy     best effort, access may end at any time.
import type { RoadStretch } from './reach.ts'

export interface OsrmServer {
  id: 'fossgis' | 'osrm'
  url: string
}

export const OSRM_SERVERS: readonly OsrmServer[] = [
  { id: 'fossgis', url: 'https://routing.openstreetmap.de/routed-car/route/v1/driving' },
  { id: 'osrm', url: 'https://router.project-osrm.org/route/v1/driving' },
]

export interface Road {
  /** [lat, lng] of every vertex. */
  coords: [number, number][]
  /** The map's speed along the road; null when it was not asked or not given. */
  stretches: RoadStretch[] | null
}

/** `none` = the server answered that no road joins the places (asking another one is no use); `failed` = no usable answer. */
export type RoadResult = { road: Road } | { error: 'none' | 'failed'; status?: number }

type Fetch = (url: string, init: RequestInit) => Promise<Response>

/** `points` are [lat, lng]; OSRM itself speaks lng,lat. */
export function osrmUrl(server: OsrmServer, points: readonly [number, number][], speeds: boolean): string {
  const coords = points.map(([lat, lng]) => `${lng},${lat}`).join(';')
  return `${server.url}/${coords}?overview=full&geometries=geojson${speeds ? '&annotations=speed,distance' : ''}`
}

interface OsrmBody {
  code?: string
  routes?: {
    geometry?: { coordinates?: [number, number][] }
    legs?: { annotation?: { speed?: number[]; distance?: number[] } }[]
  }[]
}

/** Neighbouring pieces of the same speed are joined: about 1,800 pieces for 130 km otherwise. */
function readStretches(
  legs: { annotation?: { speed?: number[]; distance?: number[] } }[] | undefined
): RoadStretch[] | null {
  const out: RoadStretch[] = []
  for (const leg of legs ?? []) {
    const speed = leg.annotation?.speed
    const distance = leg.annotation?.distance
    if (!Array.isArray(speed) || !Array.isArray(distance) || speed.length !== distance.length) return null
    for (let i = 0; i < speed.length; i++) {
      const km = distance[i] / 1000
      const kmh = speed[i] * 3.6
      if (!Number.isFinite(km) || !Number.isFinite(kmh)) return null
      const last = out[out.length - 1]
      if (last && last.kmh === kmh) last.km += km
      else out.push({ km, kmh })
    }
  }
  return out.length > 0 ? out : null
}

/** Asks one server. Never throws. */
export async function askOsrm(
  server: OsrmServer,
  points: readonly [number, number][],
  options: { fetch: Fetch; speeds?: boolean; headers?: Record<string, string>; signal?: AbortSignal }
): Promise<RoadResult> {
  try {
    const res = await options.fetch(osrmUrl(server, points, options.speeds === true), {
      ...(options.headers ? { headers: options.headers } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    })
    // «No road» comes as HTTP 400 with its code in the body.
    if (!res.ok && res.status !== 400) return { error: 'failed', status: res.status }
    const body = (await res.json()) as OsrmBody
    if (body.code === 'NoRoute' || body.code === 'NoSegment') return { error: 'none' }
    const route = body.routes?.[0]
    const line = route?.geometry?.coordinates
    if (body.code !== 'Ok' || !Array.isArray(line) || line.length < 2)
      return { error: 'failed', status: res.status }
    return { road: { coords: line.map(([lng, lat]) => [lat, lng]), stretches: readStretches(route?.legs) } }
  } catch {
    return { error: 'failed' }
  }
}

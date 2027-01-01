// Real road-following route between trip stops, from the free public OSRM
// servers (no API key, CORS-enabled): FOSSGIS's first, OSRM's own demo server
// when it does not answer (#289; the servers, their rules and the parsing live
// in the module the Edge Function shares). Best-effort only: neither has an
// SLA, so any failure (network, rate limit, no drivable route between the
// points) resolves to null and the caller falls back to a straight line
// rather than breaking the map. See specs/trip-map.md.
import { OSRM_SERVERS, askOsrm } from '../../supabase/functions/_shared/osrm'
import type { Road } from '../../supabase/functions/_shared/osrm'

/** So that a server that hangs leaves time for the other one. */
const TIMEOUT_MS = 8000

/** The credit both servers ask for, shown on the map while a route is drawn. */
export const ROUTE_ATTRIBUTION =
  'Ruta: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM / FOSSGIS</a> ' +
  '<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Corregir el mapa</a>'

// `points` are [lat, lng] pairs (how the rest of the app and Leaflet handle
// positions). `speeds` also asks for the map's speed along the road.
export async function fetchRoad(points: [number, number][], speeds = false): Promise<Road | null> {
  if (points.length < 2) return null
  for (const server of OSRM_SERVERS) {
    const result = await askOsrm(server, points, {
      fetch: (url, init) => fetch(url, init),
      speeds,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if ('road' in result) return result.road
    if (result.error === 'none') return null
  }
  return null
}

export async function fetchRoute(points: [number, number][]): Promise<[number, number][] | null> {
  return (await fetchRoad(points))?.coords ?? null
}

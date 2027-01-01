// Supabase Edge Function `route-reach` (Deno): «¿llego a…?» from the car (specs/route-reach.md, #302). Deploy, after migration 0157, with
//   npx supabase functions deploy route-reach --no-verify-jwt
// (config.toml also sets verify_jwt = false: the car has no session; the limits live in migration 0156).
// All logic lives in ../_shared/routeReach.ts; this file only wires the environment. SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY are injected by Supabase. No other secret.
import { handleRouteReach, type Box, type NearStations } from '../_shared/routeReach.ts'
import { RECENT_FAILURE_HOURS } from '../_shared/recentFailures.ts'
import { serviceRpc } from '../_shared/serviceRpc.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''

// The stations and their reports as any visitor of the site sees them: with the public key, so the same rows are hidden.
async function rows<T>(path: string, signal: AbortSignal): Promise<T[]> {
  const headers: Record<string, string> = { apikey: anonKey, Accept: 'application/json' }
  if (anonKey.startsWith('eyJ')) headers.Authorization = `Bearer ${anonKey}`
  const res = await fetch(`${url}/rest/v1/${path}`, { headers, signal })
  if (!res.ok) throw new Error(`stations ${res.status}`)
  return (await res.json()) as T[]
}

async function stationsIn(box: Box, signal: AbortSignal): Promise<NearStations> {
  const since = new Date(Date.now() - RECENT_FAILURE_HOURS * 3600_000).toISOString()
  const inBox = `lat=gte.${box.south}&lat=lte.${box.north}&lng=gte.${box.west}&lng=lte.${box.east}`
  const [stations, reliability, reports] = await Promise.all([
    rows<NearStations['stations'][number]>(
      `charging_stations?select=id,name,network,lat,lng,current_type,max_power_kw&hidden=is.false&${inBox}&limit=1000`,
      signal
    ),
    rows<NearStations['reliability'][number]>(
      'station_reliability?select=station_id,report_count,failure_ratio',
      signal
    ),
    rows<NearStations['reports'][number]>(
      `station_reports?select=station_id,status,created_at&created_at=gte.${encodeURIComponent(since)}`,
      signal
    ),
  ])
  return { stations, reliability, reports }
}

Deno.serve((req: Request) =>
  handleRouteReach(req, {
    rpc: serviceRpc(url, serviceKey),
    fetch: (u, init) => fetch(u, init),
    stationsIn,
    secret: serviceKey,
    now: () => Date.now(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: (word) => console.log(`route-reach: ${word}`),
  })
)

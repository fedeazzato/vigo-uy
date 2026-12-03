// Supabase Edge Function `ocm-stations` (Deno): Open Charge Map stations for
// any area, through a shared tile cache (specs/ocm-proxy.md). Deploy with
//   npx supabase functions deploy ocm-stations --no-verify-jwt
// (config.toml also sets verify_jwt = false: anyone may call it, the car and
// signed-out visitors included; the rate limits live in migration 0047).
// All logic lives in ../_shared/ocmStations.ts; this file only wires the
// environment. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by
// Supabase; OCM_API_KEY (and optionally OCM_ALLOWED_ORIGINS) are function
// secrets set by the owner (`npx supabase secrets set OCM_API_KEY=...`).
// Nothing secret is stored in the repository.
import { handleOcmStations, parseAllowedOrigins, type Area, type RpcResult } from '../_shared/ocmStations.ts'
import type { WikiPoint } from '../_shared/ocmSites.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const ocmKey = (Deno.env.get('OCM_API_KEY') ?? '').trim()
const allowedOrigins = parseAllowedOrigins(Deno.env.get('OCM_ALLOWED_ORIGINS'))

// Legacy service_role keys are JWTs (also sent as Bearer); the newer secret
// keys (sb_secret_...) are not and travel in `apikey` only.
const isJwt = (k: string) => k.startsWith('eyJ') && k.split('.').length === 3

async function rpc(fn: string, args: Record<string, unknown>): Promise<RpcResult> {
  if (!url || !serviceKey) return { data: null, error: 'missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY' }
  const headers: Record<string, string> = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (isJwt(serviceKey)) headers.Authorization = `Bearer ${serviceKey}`
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) })
  const text = await res.text()
  if (!res.ok) return { data: null, error: `${res.status} ${text.slice(0, 300)}` }
  try {
    return { data: text ? JSON.parse(text) : null, error: null }
  } catch {
    return { data: null, error: 'invalid JSON from PostgREST' }
  }
}

// Coordinates of every WikiVigo station inside the area, hidden ones too (the service role bypasses RLS): the proxy drops
// an OCM station within 50 m of one of them (specs/ocm-proxy.md D4). Only lat/lng are read: nothing else leaves the table.
// The area is padded by about 60 m so a station just outside a tile still counts.
const PAD_DEG = 0.0006

async function wikiPoints(area: Area): Promise<WikiPoint[] | null> {
  if (!url || !serviceKey) return null
  const headers: Record<string, string> = { apikey: serviceKey, Accept: 'application/json' }
  if (isJwt(serviceKey)) headers.Authorization = `Bearer ${serviceKey}`
  const q = new URLSearchParams({ select: 'lat,lng', limit: '5000' })
  q.append('lat', `gte.${area.south - PAD_DEG}`)
  q.append('lat', `lte.${area.north + PAD_DEG}`)
  q.append('lng', `gte.${area.west - PAD_DEG}`)
  q.append('lng', `lte.${area.east + PAD_DEG}`)
  const res = await fetch(`${url}/rest/v1/charging_stations?${q.toString()}`, { headers })
  if (!res.ok) return null
  const rows: unknown = await res.json()
  if (!Array.isArray(rows)) return null
  const points: WikiPoint[] = []
  for (const r of rows as { lat?: unknown; lng?: unknown }[]) {
    const lat = Number(r.lat)
    const lng = Number(r.lng)
    if (Number.isFinite(lat) && Number.isFinite(lng)) points.push({ lat, lng })
  }
  return points
}

Deno.serve((req: Request) =>
  handleOcmStations(req, {
    rpc,
    fetch: (u: string, init: RequestInit) => fetch(u, init),
    now: () => Date.now(),
    ocmKey,
    clientSecret: serviceKey,
    allowedOrigins,
    wikiPoints,
    log: (m: string) => console.error(m),
  })
)

// Route plans with charging stops (specs/route-plans.md, PLAN.md B3). Pure
// planning logic, kept apart from RoutePlannerPage so it is testable
// without a map or network: the page fetches the OSRM road route
// (osrmRouting.ts) and the WikiVigo stations, this file turns them into
// legs with expected arrival battery percentages.
import { BATTERY_KWH } from '../../supabase/functions/_shared/routePlan'
import { TOWN_KWH_PER_100 } from '../../supabase/functions/_shared/reach'
import type { Model, TripLog } from '../types'

export * from '../../supabase/functions/_shared/routePlan'

// Fallback when the community has too few usable trips: the curated
// "Ruta con aire" band (14-16 kWh/100 km, charging.json) -- the planner is
// for road trips, so the city figure would be optimistic.
export const FALLBACK_CONSUMPTION = TOWN_KWH_PER_100
export const MIN_CONSUMPTION_SAMPLES = 3

export interface ConsumptionEstimate {
  kwhPer100: number
  samples: number
  source: 'comunidad' | 'manual'
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// Real-world kWh/100 km from public trip logs: battery used (start -> end
// SOC) plus the energy billed at every charging stop, over the distance.
// Only trips where that adds up: >= 40 km, both SOCs, and every stop with
// energy_kwh (a stop without it would make the trip look too efficient).
export function tripConsumption(trip: TripLog, batteryKwh: number): number | null {
  const { distance_km, starting_charge_percentage: start, ending_charge_percentage: end } = trip
  if (distance_km == null || distance_km < 40) return null
  // Measured by the car over the whole journey: better than the battery's whole percents and the energy each charger billed.
  if (trip.consumption_kwh_100km != null)
    return trip.consumption_kwh_100km >= 6 && trip.consumption_kwh_100km <= 35 ? trip.consumption_kwh_100km : null
  if (start == null || end == null) return null
  let kwh = ((start - end) / 100) * batteryKwh
  for (const stop of trip.charging_stops) {
    if (stop.energy_kwh == null) return null
    kwh += stop.energy_kwh
  }
  const per100 = (kwh / distance_km) * 100
  return per100 >= 6 && per100 <= 35 ? per100 : null
}

export function communityConsumption(trips: TripLog[], model: Model): ConsumptionEstimate {
  const values = trips
    .filter((t) => t.model === model || t.model === null)
    .map((t) => tripConsumption(t, BATTERY_KWH[model]))
    .filter((v): v is number => v !== null)
  if (values.length < MIN_CONSUMPTION_SAMPLES) {
    return { kwhPer100: FALLBACK_CONSUMPTION, samples: values.length, source: 'manual' }
  }
  return { kwhPer100: Math.round(median(values) * 10) / 10, samples: values.length, source: 'comunidad' }
}

// ── Share link ───────────────────────────────────────────────────────────

export interface PlanQuery {
  origin: string
  destination: string
  model: Model
  startSoc: number
  minArrivalSoc: number
  // Optional override; absent means "use the community estimate".
  kwhPer100?: number
}

function clampInt(value: string | null, min: number, max: number, fallback: number): number {
  const n = value == null ? NaN : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

export function planQueryToSearch(q: PlanQuery): string {
  const params = new URLSearchParams({
    o: q.origin,
    d: q.destination,
    m: q.model,
    soc: String(q.startSoc),
    min: String(q.minArrivalSoc),
  })
  if (q.kwhPer100 != null) params.set('c', String(q.kwhPer100))
  return params.toString()
}

export function parsePlanQuery(search: string, defaultModel: Model): PlanQuery | null {
  const params = new URLSearchParams(search)
  const origin = params.get('o')?.trim() ?? ''
  const destination = params.get('d')?.trim() ?? ''
  if (!origin || !destination) return null
  const m = params.get('m')
  const c = Number(params.get('c'))
  return {
    origin: origin.slice(0, 120),
    destination: destination.slice(0, 120),
    model: m === 'E2' || m === 'E2+' ? m : defaultModel,
    startSoc: clampInt(params.get('soc'), 5, 100, 100),
    minArrivalSoc: clampInt(params.get('min'), 0, 50, 15),
    kwhPer100: params.has('c') && c >= 5 && c <= 40 ? c : undefined,
  }
}

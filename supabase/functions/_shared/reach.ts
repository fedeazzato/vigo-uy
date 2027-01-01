// «¿Llego a…?» (specs/route-reach.md): is the battery enough for a road, decided by `planCharging` with a prudent consumption. Used by the
// Edge Function `route-reach`; the site's planner uses the same town and road figures when the community has too few trips.
// Pure TypeScript: no network, no database.
//
// Town and road use different consumption. `planCharging` takes one figure, so the road is measured in "road-equivalent" km: a town km
// counts as townUse / roadUse of a road km. The planner itself does not change, and its stops come back in real km.
import { MAX_DETOUR_KM, planCharging } from './routePlan.ts'
import type { Plan, PlanInputs, StopCandidate } from './routePlan.ts'

/** From this speed (the map's own for that stretch) a stretch counts as road. */
export const ROAD_FROM_KMH = 60
/** kWh/100 km in town without enough trips of its own: the curated "ruta con aire" figure, pessimistic in town. */
export const TOWN_KWH_PER_100 = 15
/** kWh/100 km on the road: about a steady 100 km/h. A car's own figure is used only when it is higher. */
export const ROAD_KWH_PER_100 = 17
/** The margin of an answer: everything uses 25 % more, and the battery has one point less than it shows. */
export const USE_MARGIN = 1.25
export const SOC_MARGIN = 1
/** «Enough» only with this much left after the margin: the planner's own reserve. */
export const RESERVE_SOC = 15
/** Without a station within the reserve, the next ones to try: better a charger reached with 5 % than none named. */
const LOWER_RESERVES = [10, 5, 0]
/** Consumption figures outside these are a mistake, not a car. */
const MIN_USE = 6
const MAX_USE = 40

export interface RoadStretch {
  km: number
  /** The map's speed for the stretch. */
  kmh: number
}

export interface RouteUse {
  town: number
  road: number
}

const sane = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= MIN_USE && v <= MAX_USE

/** The figures to plan with: the car's own town average when it has one; on the road never less than the prudent figure. */
export function routeUse(ownTown?: number | null, ownRoad?: number | null): RouteUse {
  return {
    town: sane(ownTown) ? ownTown : TOWN_KWH_PER_100,
    road: sane(ownRoad) ? Math.max(ownRoad, ROAD_KWH_PER_100) : ROAD_KWH_PER_100,
  }
}

interface Scale {
  /** Road-equivalent km from the start to a point of the road. */
  at: (alongKm: number) => number
  total: number
}

/** Stretches null (the map gave no speeds): all of it counts as road, the prudent side. */
function equivalentScale(totalKm: number, stretches: readonly RoadStretch[] | null, use: RouteUse): Scale {
  const factor = use.town / use.road
  const sum = (stretches ?? []).reduce((a, s) => a + s.km, 0)
  if (!stretches || !(sum > 0)) return { at: (km) => km, total: totalKm }
  // The stretches and the drawn line measure the same road with small differences: compare by the share of it.
  const ends: { km: number; eq: number }[] = [{ km: 0, eq: 0 }]
  for (const s of stretches) {
    const last = ends[ends.length - 1]
    const km = (s.km / sum) * totalKm
    ends.push({ km: last.km + km, eq: last.eq + km * (s.kmh < ROAD_FROM_KMH ? factor : 1) })
  }
  const at = (km: number) => {
    let lo = 0
    let hi = ends.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (ends[mid].km <= km) lo = mid
      else hi = mid
    }
    const a = ends[lo]
    const b = ends[hi]
    return b.km > a.km
      ? a.eq + ((Math.min(Math.max(km, a.km), b.km) - a.km) / (b.km - a.km)) * (b.eq - a.eq)
      : b.eq
  }
  return { at, total: ends[ends.length - 1].eq }
}

/** Average kWh/100 km over the whole road. */
export function averageUse(totalKm: number, stretches: readonly RoadStretch[] | null, use: RouteUse): number {
  return totalKm > 0 ? (equivalentScale(totalKm, stretches, use).total / totalKm) * use.road : use.road
}

/** `planCharging` with a town and a road figure. A detour to a station counts as road. */
export function planOnRoad(
  candidates: StopCandidate[],
  stretches: readonly RoadStretch[] | null,
  use: RouteUse,
  inputs: Omit<PlanInputs, 'kwhPer100'>
): Plan {
  const scale = equivalentScale(inputs.totalKm, stretches, use)
  const real = new Map(candidates.map((c) => [c.id, c]))
  const plan = planCharging(
    candidates.map((c) => ({ ...c, alongKm: scale.at(c.alongKm) })),
    { ...inputs, totalKm: scale.total, kwhPer100: use.road }
  )
  return {
    ...plan,
    stops: plan.stops.map((s) => ({ ...s, candidate: real.get(s.candidate.id) ?? s.candidate })),
    skippedFailing: plan.skippedFailing.map((c) => real.get(c.id) ?? c),
  }
}

export type ReachAnswer = 'enough' | 'tight' | 'not_enough'

export interface ReachInputs {
  totalKm: number
  batteryKwh: number
  /** The battery percentage the car shows. */
  soc: number
  use: RouteUse
}

export interface Reach {
  answer: ReachAnswer
  /** Battery on arrival after the margin, rounded DOWN to a multiple of 5; 0 when it does not arrive. */
  arrivalSoc: number
  /** Where to charge first and how far it is; null = none found (or none needed). */
  stop: { name: string; km: number } | null
}

/**
 * The first charger to go to, or null: the one `planCharging` picks for a road that always needs a stop, with the 15 % reserve, then with
 * smaller ones; then the stations around the start, which the plan leaves out because they are not further along the road.
 */
function firstStop(
  candidates: StopCandidate[],
  scale: Scale,
  use: RouteUse,
  soc: number,
  batteryKwh: number
): StopCandidate | null {
  const scaled = candidates.map((c) => ({ ...c, alongKm: scale.at(c.alongKm) }))
  for (const minArrivalSoc of [RESERVE_SOC, ...LOWER_RESERVES]) {
    const plan = planCharging(scaled, {
      totalKm: Infinity,
      batteryKwh,
      kwhPer100: use.road,
      startSoc: soc,
      minArrivalSoc,
    })
    const id = plan.stops[0]?.candidate.id
    if (id !== undefined) return candidates.find((c) => c.id === id) ?? null
  }
  const near = candidates
    .filter(
      (c) =>
        !c.failing &&
        c.alongKm <= 1 &&
        c.offKm <= MAX_DETOUR_KM &&
        ((c.alongKm + c.offKm) * use.road) / batteryKwh < soc
    )
    .sort((x, y) => x.alongKm + x.offKm - (y.alongKm + y.offKm))
  return near.find((c) => c.dc && !c.flaky) ?? near.find((c) => !c.flaky) ?? near[0] ?? null
}

/**
 * The three answers, all after the margin:
 *   enough      no stop needed with the 15 % reserve;
 *   tight       it arrives, with less than 15 %;
 *   not_enough  it does not arrive.
 */
export function reach(
  inputs: ReachInputs,
  stretches: readonly RoadStretch[] | null,
  candidates: StopCandidate[]
): Reach {
  const { totalKm, batteryKwh } = inputs
  const use = { town: inputs.use.town * USE_MARGIN, road: inputs.use.road * USE_MARGIN }
  const soc = inputs.soc - SOC_MARGIN
  const direct = planOnRoad([], stretches, use, {
    totalKm,
    batteryKwh,
    startSoc: soc,
    minArrivalSoc: RESERVE_SOC,
  })
  const arrivalSoc = Math.max(0, Math.floor(direct.arrivalSoc / 5) * 5)
  if (direct.feasible) return { answer: 'enough', arrivalSoc, stop: null }
  const stop = firstStop(candidates, equivalentScale(totalKm, stretches, use), use, soc, batteryKwh)
  return {
    answer: direct.arrivalSoc > 0 ? 'tight' : 'not_enough',
    arrivalSoc,
    stop: stop ? { name: stop.name, km: Math.max(1, Math.round(stop.alongKm + stop.offKm)) } : null,
  }
}

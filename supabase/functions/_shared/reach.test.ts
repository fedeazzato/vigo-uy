// specs/route-plans.md (town and road), specs/route-reach.md (the three answers).
import { describe, expect, it } from 'vitest'
import { averageUse, planOnRoad, reach, routeUse } from './reach.ts'
import { BATTERY_KWH, buildRouteGeometry, planCharging, stationCandidates } from './routePlan.ts'
import type { StopCandidate } from './routePlan.ts'
import { isFlaky, recentFailures } from './recentFailures.ts'

const E2 = BATTERY_KWH.E2

function cand(name: string, alongKm: number, over: Partial<StopCandidate> = {}): StopCandidate {
  return {
    id: name,
    name,
    network: 'ute',
    lat: 0,
    lng: 0,
    alongKm,
    offKm: 0,
    dc: true,
    maxPowerKw: 60,
    flaky: false,
    failing: false,
    ...over,
  }
}

const road = (km: number) => [{ km, kmh: 90 }]

describe('routeUse', () => {
  it('without figures of its own: 15 in town, 17 on the road', () => {
    expect(routeUse()).toEqual({ town: 15, road: 17 })
    expect(routeUse(null, null)).toEqual({ town: 15, road: 17 })
  })

  it("takes the car's own town figure, lower or higher, and its road figure only when higher", () => {
    expect(routeUse(11, 14)).toEqual({ town: 11, road: 17 })
    expect(routeUse(18, 21)).toEqual({ town: 18, road: 21 })
  })

  it('ignores a figure that no car has', () => {
    expect(routeUse(0, 900)).toEqual({ town: 15, road: 17 })
    expect(routeUse(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({ town: 15, road: 17 })
  })
})

describe('averageUse', () => {
  const use = { town: 10, road: 20 }

  it('weighs town and road by their km; 60 km/h is already road', () => {
    expect(
      averageUse(
        100,
        [
          { km: 50, kmh: 59.9 },
          { km: 50, kmh: 60 },
        ],
        use
      )
    ).toBeCloseTo(15)
  })

  it('counts everything as road when the map gave no speeds', () => {
    expect(averageUse(100, null, use)).toBe(20)
    expect(averageUse(100, [], use)).toBe(20)
  })
})

describe('planOnRoad', () => {
  const inputs = { totalKm: 400, batteryKwh: E2, startSoc: 100, minArrivalSoc: 15 }
  const candidates = [cand('a', 100), cand('b', 190, { dc: false }), cand('c', 230), cand('d', 330)]

  it('with one figure for both gives the same plan as planCharging', () => {
    const mixed = [
      { km: 120, kmh: 40 },
      { km: 280, kmh: 90 },
    ]
    const plan = planOnRoad(candidates, mixed, { town: 15, road: 15 }, inputs)
    const before = planCharging(candidates, { ...inputs, kwhPer100: 15 })
    expect(plan.stops.map((s) => s.candidate)).toEqual(before.stops.map((s) => s.candidate))
    expect(plan.arrivalSoc).toBeCloseTo(before.arrivalSoc)
    expect(plan.feasible).toBe(before.feasible)
  })

  it('gives the stops back in real km', () => {
    const plan = planOnRoad(candidates, [{ km: 400, kmh: 40 }], { town: 10, road: 20 }, inputs)
    expect(plan.stops.length).toBeGreaterThan(0)
    for (const s of plan.stops) expect(candidates).toContain(s.candidate)
  })

  it('fits the speeds to the drawn line when their lengths differ a little', () => {
    const a = planOnRoad(
      [],
      [
        { km: 50, kmh: 40 },
        { km: 50, kmh: 90 },
      ],
      { town: 10, road: 20 },
      { ...inputs, totalKm: 102 }
    )
    expect(a.arrivalSoc).toBeCloseTo(100 - (102 * 0.15 * 100) / E2)
  })
})

describe('reach', () => {
  const use = routeUse()
  const ask = (soc: number, km: number, candidates: StopCandidate[] = []) =>
    reach({ totalKm: km, batteryKwh: E2, soc, use }, road(km), candidates)

  // On the road with the margin: 17 × 1.25 = 21.25 kWh/100 km = 0.47285 % a km.
  it('enough: the percentage is the prudent one, rounded down to a multiple of 5', () => {
    // 99 - 130 × 0.47285 = 37.5
    expect(ask(100, 130)).toEqual({ answer: 'enough', arrivalSoc: 35, stop: null })
  })

  it('enough names no charger even when there are some', () => {
    expect(ask(100, 130, [cand('a', 60)]).stop).toBeNull()
  })

  it('tight: it arrives with less than 15 %, and says where to charge first', () => {
    // 76 - 61.5 = 14.5
    expect(ask(77, 130, [cand('a', 60), cand('b', 100)])).toEqual({
      answer: 'tight',
      arrivalSoc: 10,
      stop: { name: 'b', km: 100 },
    })
    expect(ask(77, 130).stop).toBeNull()
  })

  it('the edge between enough and tight is exactly the reserve', () => {
    const needed = (130 * 21.25) / E2
    expect(ask(needed + 16.01, 130).answer).toBe('enough')
    expect(ask(needed + 15.99, 130).answer).toBe('tight')
    expect(ask(needed + 1.01, 130).answer).toBe('tight')
    expect(ask(needed + 0.99, 130).answer).toBe('not_enough')
  })

  it('not enough: never a charger that is out of reach', () => {
    // 49 % = 103 km; with the reserve 71 km.
    const r = ask(50, 300, [cand('near', 60), cand('beyond', 110)])
    expect(r).toEqual({ answer: 'not_enough', arrivalSoc: 0, stop: { name: 'near', km: 60 } })
    expect(ask(50, 300, [cand('beyond', 110)]).stop).toBeNull()
  })

  it('a charger within the battery but not within the reserve is still named', () => {
    expect(ask(50, 300, [cand('late', 95)]).stop).toEqual({ name: 'late', km: 95 })
  })

  it('a charger next to the start counts, the nearest fast one first', () => {
    const r = ask(10, 300, [cand('slow', 0, { offKm: 2, dc: false }), cand('fast', 0.5, { offKm: 3 })])
    expect(r.stop).toEqual({ name: 'fast', km: 4 })
  })

  it('a station reported out of service is never named', () => {
    expect(
      ask(50, 300, [cand('broken', 60, { failing: true }), cand('broken here', 0, { failing: true })]).stop
    ).toBeNull()
  })

  it('an empty battery reaches nothing', () => {
    expect(ask(0, 10, [cand('a', 5)])).toEqual({ answer: 'not_enough', arrivalSoc: 0, stop: null })
  })

  it('town km cost less than road km', () => {
    const town = reach({ totalKm: 130, batteryKwh: E2, soc: 77, use }, [{ km: 130, kmh: 45 }], [])
    expect(town.answer).toBe('enough')
  })
})

describe('stationCandidates', () => {
  const geometry = buildRouteGeometry([
    [-34.9, -56],
    [-34.9, -55.5],
    [-34.9, -55],
  ])
  const station = {
    id: 's',
    name: 'S',
    network: 'ute',
    lat: -34.91,
    lng: -55.5,
    current_type: 'DC',
    max_power_kw: 60,
  }

  it('keeps the ones within 10 km, with their place along the road and their flags', () => {
    const list = stationCandidates(
      geometry,
      [station, { ...station, id: 'far', lat: -34.5 }],
      new Set(['s']),
      new Map()
    )
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: 's', dc: true, flaky: true, failing: false })
    expect(list[0].alongKm).toBeCloseTo(45.6, 0)
    expect(list[0].offKm).toBeCloseTo(1.1, 1)
  })
})

describe('the reports of a station', () => {
  const now = new Date('2027-01-01T12:00:00Z')
  const report = (status: string, created_at: string) => ({ station_id: 's', status, created_at })

  it('a failure of the last 48 hours counts until somebody charged again', () => {
    expect(recentFailures([report('fallo', '2027-01-01T08:00:00Z')], now).has('s')).toBe(true)
    expect(recentFailures([report('fallo', '2026-12-29T08:00:00Z')], now).has('s')).toBe(false)
    const worked = [report('fallo', '2027-01-01T08:00:00Z'), report('funciono', '2027-01-01T09:00:00Z')]
    expect(recentFailures(worked, now).has('s')).toBe(false)
  })

  it('isFlaky needs 3 reports and more than 30 % failures', () => {
    expect(isFlaky(2, 1)).toBe(false)
    expect(isFlaky(3, 0.3)).toBe(false)
    expect(isFlaky(3, 0.31)).toBe(true)
  })
})

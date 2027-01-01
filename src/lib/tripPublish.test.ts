// specs/trip-publish.md: what the page proposes and says. The cut, the rounding and the access rules are the database's
// (scripts/db-checks/trip_publish.mjs). Places are invented or the centers of towns.
import { describe, expect, it } from 'vitest'
import {
  approxNote,
  carFigures,
  defaultKm,
  driveEnds,
  driveLines,
  driveText,
  firstPoint,
  hiddenSummary,
  hiddenText,
  isCarTrip,
  isCountryside,
  lastPoint,
  placesToShow,
  proposeTown,
  stayText,
  toPublishDraft,
} from './tripPublish'
import type { LatLng, PublishPlace } from './tripPublish'
import { CITY_COORDINATES as cityCoordinates } from '../../supabase/functions/_shared/cityCoordinates'
import { resolveTripMapPoints } from './tripMap'
import { tripConsumption } from './routePlan'
import { tripToStops } from './tripStops'
import type { CarTripDraftRow, TripLog } from '../types'

const MINAS: LatLng = [-34.3759, -55.2377]
const SMALL = (cityCoordinates as unknown as Record<string, LatLng>)['Solís de Mataojo']
const FIELDS: LatLng = [-33.4, -55.6]
const ABROAD: LatLng = [-31.4, -64.2]

describe('towns', () => {
  it('names the town of an end', () => {
    expect(proposeTown(MINAS, true)).toBe('Minas')
    expect(proposeTown(MINAS, false)).toBe('Minas')
  })
  it('a hidden end in a small town is the area of the nearest large one', () => {
    expect(proposeTown(SMALL, false)).toBe('Solís de Mataojo')
    expect(proposeTown(SMALL, true)).toMatch(/^Zona de /)
    expect(proposeTown(SMALL, true)).not.toContain('Solís')
  })
  it('the countryside is an area too, and abroad is left blank', () => {
    expect(proposeTown(FIELDS, true)).toMatch(/^Zona de /)
    expect(proposeTown(ABROAD, true)).toBe('')
    expect(proposeTown([-31.39, -58.1], false)).toBe('') // across the river from Salto
    expect(proposeTown([-34.6, -58.4], false)).toBe('') // Buenos Aires
  })
  it('every town of the list is named, none falls outside the country', () => {
    for (const [name, p] of Object.entries(cityCoordinates as unknown as Record<string, LatLng>)) expect([name, proposeTown(p, false)]).toEqual([name, name])
  })
  it('starts with 5 km when an end is outside every town', () => {
    expect(isCountryside(FIELDS)).toBe(true)
    expect(defaultKm([[MINAS, SMALL]])).toBe(1)
    expect(defaultKm([[MINAS, MINAS], [SMALL, FIELDS]])).toBe(5)
    expect(defaultKm([])).toBe(1)
  })
  it('«Zona de Minas» is found on the map without asking a geocoder', () => {
    const r = resolveTripMapPoints({ origin: 'Zona de Minas', destination: 'Rocha', charging_stops: [] } as unknown as TripLog, [])
    expect(r.unresolvedOrigin).toBeNull()
  })
})

const ROW = {
  id: 'd',
  started_at: '2026-11-14T11:10:00Z',
  ended_at: '2026-11-14T20:00:00Z',
  trip_count: 2,
  distance_km: 200,
  start_soc: 90,
  end_soc: null,
  route: [[-34, -56], [-34.1, -56], [-34.2, -56], [-34.3, -56]],
  charges: [],
} as unknown as CarTripDraftRow

describe('the drives of a draft', () => {
  const drives = [
    { started_at: 1, ended_at: 2, driving_s: 1, distance_km: 90, points: 3 },
    { started_at: 3, ended_at: 4, driving_s: 1, distance_km: 110, points: 1 },
  ]
  it('splits the route by drive', () => {
    const d = toPublishDraft(ROW, drives, null, null)
    expect(d.realDrives).toBe(true)
    expect(driveLines(d, [0, 1]).map((l) => l.length)).toEqual([3, 1])
    expect(driveLines(d, [1])[0][0]).toEqual([-34.3, -56])
  })
  it('a draft of an older car counts as one', () => {
    const d = toPublishDraft(ROW, null, null, null)
    expect(d.realDrives).toBe(false)
    expect(driveLines(d, [0])[0]).toHaveLength(4)
  })
})

const base = { consumption_kwh_100km: 16.1, distance_approx: false, climate_pct: 82, outside_temp_c: 27, outside_temp_approx: false }

describe('figures', () => {
  it('shows only what is known', () => {
    expect(carFigures(base).map((f) => f.value)).toEqual(['16,1', '82 %', '27 °C'])
    expect(carFigures({ ...base, climate_pct: null, outside_temp_c: null })).toHaveLength(1)
    expect(carFigures({})).toEqual([])
  })
  it('0 % is a figure, not a missing one', () => {
    expect(carFigures({ climate_pct: 0 })[0].value).toBe('0 %')
  })
  it('marks what is rounded or approximate, and says why', () => {
    const t = { ...base, distance_approx: true, outside_temp_approx: true }
    expect(carFigures(t).map((f) => f.value)).toEqual(['16,1', '≈ 82 %', '≈ 27 °C'])
    expect(approxNote(t)).toMatch(/escondida.*promedio aproximado/)
    expect(approxNote(base)).toBeNull()
    expect(approxNote({ ...base, drives: [{ after_stops: 0, outside_temp_c: 3, outside_temp_approx: true }] })).toMatch(/aproximado/)
  })
  it('describes a drive, and never invents', () => {
    expect(driveText({ after_stops: 0, climate_pct: 80, outside_temp_c: 27, consumption_kwh_100km: 16 }, true)).toBe(
      'Climatizador ≈ 80 % del tiempo · 27 °C afuera · ≈ 16 kWh/100 km'
    )
    expect(driveText({ after_stops: 0, climate_pct: 0 }, false)).toBe('Sin climatizador')
    expect(driveText({ after_stops: 0 }, true)).toBe('')
  })
  it('the planner takes the consumption of the car when there is one', () => {
    const trip = { distance_km: 495, starting_charge_percentage: null, ending_charge_percentage: null, charging_stops: [{ name: 'x' }], consumption_kwh_100km: 16.1 }
    expect(tripConsumption(trip as unknown as TripLog, 51.87)).toBe(16.1)
  })
})

describe('each drive between its stops', () => {
  const stops = [{ name: 'Cargador A' }, { name: 'Cargador B' }]
  it('goes from stop to stop', () => {
    const d = [{ after_stops: 0 }, { after_stops: 1 }, { after_stops: 2 }]
    expect(d.map((_, i) => driveEnds(d, i, 'Minas', 'Salto', stops))).toEqual(['Minas → Cargador A', 'Cargador A → Cargador B', 'Cargador B → Salto'])
  })
  it('a halt that is not a stop of the trip gets no name', () => {
    const d = [{ after_stops: 0 }, { after_stops: 0 }, { after_stops: 1 }]
    expect(driveEnds(d, 0, 'Minas', 'Salto', stops)).toBeNull()
    expect(driveEnds(d, 1, 'Minas', 'Salto', stops)).toBeNull()
  })
})

const place = (key: string, hidden: boolean, o: Partial<PublishPlace> = {}): PublishPlace => ({ key, hidden, default: key === 'start' || key === 'end', locked: false, ...o })

describe('what is hidden, in words', () => {
  it('lists the ends and the stops that may be a home, once each', () => {
    const shown = placesToShow([place('start', true), place('end', false), place('charge:0', false), place('charge:1', false, { default: true }), place('halt:2', false, { default: true }), place('halt:2', true, { default: true })])
    expect(shown.map((p) => p.key)).toEqual(['start', 'end', 'charge:1', 'halt:2'])
    expect(shown[3].hidden).toBe(true)
  })
  it('sums it up', () => {
    expect(hiddenSummary([place('start', true), place('end', true), place('charge:1', true)])).toBe('Salida, llegada y una parada escondidas.')
    expect(hiddenSummary([place('start', true), place('end', false)])).toBe('Salida escondida.')
    expect(hiddenSummary([place('start', false), place('end', false)])).toMatch(/No escondés nada/)
  })
  it('tells the readers of the trip', () => {
    expect(hiddenText({ start_hidden: true, end_hidden: true, hidden_stops: 1 })).toBe('Quien lo publicó escondió la salida, la llegada y una parada.')
    expect(hiddenText({ start_hidden: false, end_hidden: true, hidden_stops: 0 })).toBe('Quien lo publicó escondió la llegada.')
    expect(hiddenText({ start_hidden: false, end_hidden: false, hidden_stops: 0 })).toBeNull()
  })
  it('a hidden end gets no pin, even when a line is left', () => {
    const r = { lines: [[MINAS, SMALL]], start_hidden: true, end_hidden: false }
    expect(firstPoint(r)).toBeNull()
    expect(lastPoint(r)).toEqual(SMALL)
  })
})

it('a trip written by hand is not one of the car', () => {
  const hand = { charging_stops: [] } as unknown as TripLog
  expect(isCarTrip(hand)).toBe(false)
  expect(isCarTrip({ ...hand, distance_approx: false, climate_pct: null, drives: null })).toBe(false)
  expect(isCarTrip({ ...hand, climate_pct: 0 })).toBe(true)
})

it('long stops are written in hours', () => {
  expect([stayText(50), stayText(120), stayText(460)]).toEqual(['50 min', '2 h', '7 h 40 min'])
  const stops = tripToStops({ origin: 'a', destination: 'b', starting_charge_percentage: null, ending_charge_percentage: null, charging_stops: [{ name: 'x', duration_minutes: 460 }, { name: 'y', duration_minutes: 90 }] })
  expect(stops.map((s) => s.chargeDetail)).toEqual([undefined, '7 h 40 min', '90 min', undefined])
})

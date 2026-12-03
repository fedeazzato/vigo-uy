// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { STATUS_RANK, type OcmConnector, type OcmStation } from './ocmStations'
import {
  BEST_STATUS_FIRST,
  NEAR_WIKI_RADIUS_M,
  SITE_RADIUS_M,
  distanceM,
  prepareStations,
  type PrepareOptions,
} from './ocmSites'

const NONE: PrepareOptions = { linked: new Set(), wiki: [] }

const ccs2 = (kw: number | null = 60, qty = 1): OcmConnector => ({ type: 'ccs2', type_id: 33, kw, qty, current: 'DC' })
const type2 = (kw: number | null = 22, qty = 1): OcmConnector => ({ type: 'type2', type_id: 1036, kw, qty, current: 'AC' })
const chademo = (kw: number | null = 50): OcmConnector => ({ type: 'chademo', type_id: 2, kw, qty: 1, current: 'DC' })

function station(over: Partial<OcmStation> = {}): OcmStation {
  const connectors = over.connectors ?? [ccs2()]
  return {
    id: 1,
    name: 'Estación',
    operator: 'UTE',
    lat: -34.9,
    lng: -56.16,
    address: 'Ruta 1',
    town: 'Montevideo',
    country: 'UY',
    status: 'operational',
    restricted: false,
    usage_cost: null,
    verified_at: '2026-06-01T00:00:00.000Z',
    connectors,
    max_kw: Math.max(...connectors.map((c) => c.kw ?? 0)),
    provider_id: 1,
    ...over,
  }
}

/** A point `m` metres north of the base, to place posts of one site or a WikiVigo station. */
const north = (m: number) => -34.9 + m / 111_320

describe('the status order agrees with the normaliser', () => {
  it('lists the same statuses in the same order', () => {
    expect(BEST_STATUS_FIRST).toEqual(STATUS_RANK)
  })
})

describe('prepareStations: names and towns', () => {
  it('cleans each name against its own operator, keeps the raw one, and gives UY towns their canonical casing', () => {
    const r = prepareStations(
      [
        station({ id: 1, name: '[DMC] Estación Mercedes', operator: 'DMC', town: 'MERCEDES', lat: north(0) }),
        station({ id: 2, name: 'YPF Punto Eléctrico Colón', operator: 'YPF', town: 'Colón', country: 'AR', lat: north(500) }),
        station({ id: 3, name: 'UTE Joanicó', operator: null, town: null, lat: north(1000) }),
      ],
      NONE
    )
    expect(r.stations.map((s) => [s.id, s.name, s.name_raw, s.town])).toEqual([
      [1, 'Estación Mercedes', '[DMC] Estación Mercedes', 'Mercedes'],
      [2, 'Punto Eléctrico Colón', 'YPF Punto Eléctrico Colón', 'Colón'],
      [3, 'UTE Joanicó', 'UTE Joanicó', null], // no operator: nothing is stripped
    ])
  })

  it('a renamed POI is served under its new cleaned name: the cache holds the raw one', () => {
    const before = prepareStations([station({ id: 7, name: 'UTE Joanicó' })], NONE).stations[0]
    const after = prepareStations([station({ id: 7, name: 'UTE Joanicó Norte' })], NONE).stations[0]
    expect([before.name, after.name]).toEqual(['Joanicó', 'Joanicó Norte'])
  })
})

describe('prepareStations: CHAdeMO', () => {
  it('drops the CHAdeMO connectors, recomputes the maximum, and drops a station with nothing else', () => {
    const r = prepareStations(
      [
        station({ id: 1, connectors: [ccs2(60), chademo(150)], lat: north(0) }),
        station({ id: 2, connectors: [chademo(50)], lat: north(500) }),
      ],
      NONE
    )
    expect(r.stations).toHaveLength(1)
    expect(r.stations[0].connectors.map((c) => c.type)).toEqual(['ccs2'])
    expect(r.stations[0].max_kw).toBe(60)
    expect(r.droppedNoConnector).toBe(1)
  })
})

describe('prepareStations: several POIs of one site', () => {
  const posts = [1, 2, 3, 4].map((n) =>
    station({
      id: 500 + n,
      name: `Car One ${n}/4`,
      operator: 'Eve Move',
      lat: north(n * 6), // 6, 12, 18, 24 m: one site
      connectors: [ccs2(60), type2(22)],
      status: n === 3 ? 'in_use' : 'operational',
      verified_at: `2026-0${n}-01T00:00:00.000Z`,
    })
  )

  it('become one station: lowest id, the numbering dropped, combined connectors, best status, latest verification', () => {
    const r = prepareStations(posts, NONE)
    expect(r.stations).toHaveLength(1)
    expect(r.merged).toBe(3)
    const s = r.stations[0]
    expect(s).toMatchObject({
      id: 501,
      ids: [501, 502, 503, 504],
      name: 'Car One',
      status: 'operational',
      max_kw: 60,
      verified_at: '2026-04-01T00:00:00.000Z',
    })
    expect(s.connectors).toEqual([
      { type: 'ccs2', type_id: 33, kw: 60, qty: 4, current: 'DC' },
      { type: 'type2', type_id: 1036, kw: 22, qty: 4, current: 'AC' },
    ])
  })

  it('keeps different powers apart in the combined connectors', () => {
    const r = prepareStations(
      [
        station({ id: 1, name: 'Plaza 1', connectors: [ccs2(60)] }),
        station({ id: 2, name: 'Plaza 2', connectors: [ccs2(120)], lat: north(10) }),
      ],
      NONE
    )
    expect(r.stations[0].name).toBe('Plaza')
    expect(r.stations[0].connectors.map((c) => c.kw)).toEqual([60, 120])
    expect(r.stations[0].max_kw).toBe(120)
  })

  it('does not group POIs of another operator, with no operator, or further than the site radius', () => {
    const base = station({ id: 1, name: 'Parador', lat: north(0) })
    const ids = (list: OcmStation[]) => prepareStations(list, NONE).stations.map((s) => s.id)
    expect(ids([base, station({ id: 2, name: 'Parador', operator: 'Evergo', lat: north(10) })])).toEqual([1, 2])
    expect(ids([base, station({ id: 2, name: 'Parador', operator: null, lat: north(10) })])).toEqual([1, 2])
    expect(ids([base, station({ id: 2, name: 'Parador', lat: north(SITE_RADIUS_M + 20) })])).toEqual([1, 2])
  })

  it('groups two POIs with no operator only when their numbered names agree', () => {
    const a = station({ id: 1, name: 'Plaza Mayor 1/2', operator: null, lat: north(0) })
    const b = station({ id: 2, name: 'Plaza Mayor 2/2', operator: null, lat: north(10) })
    const c = station({ id: 3, name: 'Hotel Sur', operator: null, lat: north(12) })
    const r = prepareStations([a, b, c], NONE)
    expect(r.stations.map((s) => [s.id, s.name])).toEqual([
      [1, 'Plaza Mayor'],
      [3, 'Hotel Sur'],
    ])
  })

  it('a site is restricted only when every post is', () => {
    const open = prepareStations(
      [station({ id: 1, restricted: true }), station({ id: 2, restricted: false, lat: north(8) })],
      NONE
    )
    expect(open.stations[0].restricted).toBe(false)
    const closed = prepareStations(
      [station({ id: 1, restricted: true }), station({ id: 2, restricted: true, lat: north(8) })],
      NONE
    )
    expect(closed.stations[0].restricted).toBe(true)
  })
})

describe('prepareStations: one operator, two spellings of its title', () => {
  it('groups the POIs of "YPF" and "YPF (AR)" at one site and cleans both names', () => {
    const r = prepareStations(
      [
        station({ id: 1, name: 'YPF - Figueroa Alcorta', operator: 'YPF (AR)', country: 'AR', town: 'CABA' }),
        station({ id: 2, name: 'YPF Figueroa Alcorta', operator: 'YPF', country: 'AR', town: 'CABA', lat: north(15) }),
      ],
      NONE
    )
    expect(r.stations).toHaveLength(1)
    expect(r.stations[0]).toMatchObject({ id: 1, ids: [1, 2], name: 'Figueroa Alcorta' })
  })
})

describe('prepareStations: stations WikiVigo already has', () => {
  it('drops a POI whose id is linked by charging_stations.ocm_id, and the whole site with it', () => {
    const r = prepareStations(
      [
        station({ id: 1, lat: north(0) }),
        station({ id: 2, lat: north(10) }), // same site as 1
        station({ id: 3, lat: north(900) }),
      ],
      { linked: new Set([2]), wiki: [] }
    )
    expect(r.stations.map((s) => s.id)).toEqual([3])
    expect(r.droppedLinked).toBe(2)
  })

  it('drops a POI within 50 m of a WikiVigo station, keeps one beyond it', () => {
    const wiki = [{ lat: north(0), lng: -56.16 }]
    const r = prepareStations(
      [
        station({ id: 1, lat: north(NEAR_WIKI_RADIUS_M - 10) }),
        station({ id: 2, lat: north(NEAR_WIKI_RADIUS_M + 15), operator: 'Evergo' }),
      ],
      { linked: new Set(), wiki }
    )
    expect(distanceM({ lat: north(40), lng: -56.16 }, wiki[0])).toBeLessThan(NEAR_WIKI_RADIUS_M)
    expect(r.stations.map((s) => s.id)).toEqual([2])
    expect(r.droppedNearWiki).toBe(1)
  })

  it('drops the whole site when any of its posts is near a WikiVigo station', () => {
    const r = prepareStations(
      [station({ id: 1, name: 'Car One 1/2', lat: north(0) }), station({ id: 2, name: 'Car One 2/2', lat: north(45) })],
      { linked: new Set(), wiki: [{ lat: north(-20), lng: -56.16 }] }
    )
    expect(r.stations).toEqual([])
    expect(r.droppedNearWiki).toBe(2)
  })

  it('without WikiVigo coordinates only the linked ids apply', () => {
    const r = prepareStations([station({ id: 1 }), station({ id: 2, lat: north(500) })], NONE)
    expect(r.stations).toHaveLength(2)
    expect(r.droppedNearWiki).toBe(0)
  })
})

describe('prepareStations: order and scale', () => {
  it('keeps the order the stations arrive in (the handler feeds the nearest tile first)', () => {
    const r = prepareStations(
      [station({ id: 30, lat: north(0) }), station({ id: 10, lat: north(900) }), station({ id: 20, lat: north(1800) })],
      NONE
    )
    expect(r.stations.map((s) => s.id)).toEqual([30, 10, 20])
  })

  it('handles 2000 stations without comparing every pair', () => {
    const many = Array.from({ length: 2000 }, (_, k) =>
      station({ id: 10_000 + k, lat: -34.9 + (k % 45) * 0.002, lng: -56.2 + Math.floor(k / 45) * 0.002, operator: `Op ${k % 7}` })
    )
    const t = Date.now()
    const r = prepareStations(many, { linked: new Set(), wiki: many.slice(0, 500).map((s) => ({ lat: s.lat + 0.01, lng: s.lng })) })
    expect(Date.now() - t).toBeLessThan(2000)
    expect(r.stations.length + r.droppedNearWiki).toBe(2000)
  })
})

// specs/route-reach.md test plan: the places, the request, the limits and the answers, with fakes for the database and the map services.
import { describe, expect, it } from 'vitest'
import { CITY_COORDINATES } from './cityCoordinates.ts'
import { curatedPlaces, geocoderUrls, readGeocoder, readPlace } from './reachPlaces.ts'
import { REACH_USER_AGENT, handleRouteReach, readAsk } from './routeReach.ts'
import type { NearStations, ReachDeps } from './routeReach.ts'

const MVD = { lat: -34.9011, lng: -56.1645 }

const town = (name: string, state: string, over: Record<string, unknown> = {}) => ({
  name,
  lat: '-31.5',
  lon: '-56',
  importance: 0.3,
  address: { state, country: 'Uruguay', country_code: 'uy' },
  ...over,
})

/** A straight road east of Montevideo, `km` long, at 90 km/h. */
function roadBody(km: number) {
  const dLng = km / (111.19 * Math.cos((MVD.lat * Math.PI) / 180))
  const coordinates = Array.from({ length: 101 }, (_, i) => [MVD.lng + (dLng * i) / 100, MVD.lat])
  return {
    code: 'Ok',
    routes: [{ geometry: { coordinates }, legs: [{ annotation: { speed: [25], distance: [km * 1000] } }] }],
  }
}

interface World {
  deps: ReachDeps
  calls: string[]
  urls: string[]
  logs: string[]
  rpcs: { fn: string; args: Record<string, unknown> }[]
  headers: Record<string, string>[]
}

function world(
  over: {
    geocoder?: (url: string) => unknown
    road?: (host: string) => { status?: number; body?: unknown } | Error
    turn?: (service: string) => number | null
    begin?: unknown
    cached?: unknown
    stations?: NearStations | null
  } = {}
): World {
  let clock = 1_000_000
  const w: World = {
    deps: undefined as unknown as ReachDeps,
    calls: [],
    urls: [],
    logs: [],
    rpcs: [],
    headers: [],
  }
  w.deps = {
    secret: 'test',
    now: () => clock,
    sleep: (ms) => {
      w.calls.push(`sleep ${ms}`)
      clock += ms
      return Promise.resolve()
    },
    log: (word) => w.logs.push(word),
    rpc: (fn, args) => {
      w.rpcs.push({ fn, args })
      if (fn === 'route_reach_begin')
        return Promise.resolve({ data: over.begin ?? { places: over.cached ?? null }, error: null })
      if (fn === 'route_reach_turn') {
        const service = args.p_service as string
        return Promise.resolve({ data: over.turn ? over.turn(service) : 0, error: null })
      }
      return Promise.resolve({ data: null, error: null })
    },
    stationsIn: () => {
      w.calls.push('stations')
      return Promise.resolve(
        over.stations === undefined ? { stations: [], reliability: [], reports: [] } : over.stations
      )
    },
    fetch: (url, init) => {
      w.urls.push(url)
      w.headers.push((init.headers ?? {}) as Record<string, string>)
      const host = new URL(url).host
      if (host === 'nominatim.openstreetmap.org')
        return Promise.resolve(new Response(JSON.stringify(over.geocoder?.(url) ?? [])))
      const r = over.road?.(host) ?? { body: roadBody(130) }
      if (r instanceof Error) return Promise.reject(r)
      return Promise.resolve(new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 }))
    },
  }
  return w
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://x.test/functions/v1/route-reach', {
    method: 'POST',
    body: JSON.stringify(body),
    headers,
  })
const question = (over: Record<string, unknown> = {}) => ({
  v: 1,
  place: 'punta del este',
  ...MVD,
  soc: 100,
  kwh: 44.94,
  ...over,
})
async function ask(w: World, over: Record<string, unknown> = {}) {
  const res = await handleRouteReach(post(question(over)), w.deps)
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}
const station = (name: string, km: number, over: Record<string, unknown> = {}) => ({
  id: name,
  name,
  network: 'ute',
  lat: MVD.lat,
  lng: MVD.lng + km / (111.19 * Math.cos((MVD.lat * Math.PI) / 180)),
  current_type: 'DC',
  max_power_kw: 60,
  ...over,
})
const only = (...stations: NearStations['stations']): NearStations => ({
  stations,
  reliability: [],
  reports: [],
})

describe('the place', () => {
  it('finds every curated town by its own name without asking anybody', () => {
    for (const name of Object.keys(CITY_COORDINATES)) {
      const q = readPlace(name, null)
      expect(q, name).not.toBeNull()
      expect(curatedPlaces(q!)?.[0].name, name).toBe(name)
    }
  })

  it('reads the names people say', () => {
    const first = (text: string) => curatedPlaces(readPlace(text, null)!)?.[0].name
    expect(first('colonia')).toBe('Colonia del Sacramento')
    expect(first('San José')).toBe('San José de Mayo')
    expect(first('33')).toBe('Treinta y Tres')
    expect(first('valizas')).toBe('Barra de Valizas')
  })

  it('splits off a region only when it is one', () => {
    expect(readPlace('las piedras de artigas', null)).toMatchObject({
      town: 'las piedras',
      region: 'artigas',
    })
    expect(readPlace('torres en brasil', null)).toMatchObject({ town: 'torres', region: 'brasil' })
    expect(readPlace('sauce de batoví', null)).toMatchObject({ town: 'sauce de batovi', region: null })
    expect(readPlace('barra de valizas', null)).toMatchObject({ town: 'barra de valizas', region: null })
  })

  it("never takes a person's place for a town", () => {
    for (const t of [
      'lo de Juan',
      'la casa de mi madre',
      'casa',
      'mi trabajo',
      'el trabajo',
      'a casa',
      'donde Ana',
      '',
      'x',
    ]) {
      expect(readPlace(t, null), t).toBeNull()
    }
    expect(readPlace('Casablanca', null)).not.toBeNull()
  })

  it('a town with a namesake gives both, and its region chooses', () => {
    const both = curatedPlaces(readPlace('las piedras', null)!)
    expect(both?.map((p) => p.region)).toEqual(['Canelones', 'Artigas'])
    expect(curatedPlaces(readPlace('las piedras', 'Artigas')!)).toMatchObject([
      { region: 'Artigas', lat: -30.2452 },
    ])
    expect(curatedPlaces(readPlace('la paloma de rocha', null)!)).toMatchObject([
      { region: 'Rocha', lat: -34.6667 },
    ])
  })

  it('asks for Uruguay first and its neighbours after, for towns only', () => {
    const urls = geocoderUrls(readPlace('torres', null)!).map((u) => new URL(u).searchParams)
    expect(urls.map((p) => p.get('countrycodes'))).toEqual(['uy', 'ar,br,py,cl'])
    expect(urls[0].get('featureType')).toBe('settlement')
    expect(geocoderUrls(readPlace('torres en brasil', null)!)).toHaveLength(1)
    expect(geocoderUrls(readPlace('sarandí de flores', null)!)).toHaveLength(1)
  })

  it('takes only towns with the name asked', () => {
    const q = readPlace('tupambaé', null)!
    expect(readGeocoder([town('Otra Cosa', 'Rivera')], q)).toEqual([])
    expect(readGeocoder([town('Tupambaé', 'Cerro Largo')], q)).toMatchObject([
      { name: 'Tupambaé', region: 'Cerro Largo' },
    ])
    expect(readGeocoder([town('Tupambaé Norte', 'Rivera'), town('Tupambaé', 'Cerro Largo')], q)).toHaveLength(
      1
    )
    expect(readGeocoder({ error: 'x' }, q)).toBeNull()
  })

  it('keeps one per region; abroad the much better known one wins, in Uruguay it asks', () => {
    const q = readPlace('bella vista', null)!
    const two = [
      town('Bella Vista', 'Maldonado', { importance: 0.5 }),
      town('Bella Vista', 'Maldonado'),
      town('Bella Vista', 'Paysandú', { importance: 0.1 }),
    ]
    expect(readGeocoder(two, q)?.map((p) => p.region)).toEqual(['Maldonado', 'Paysandú'])
    const abroad = (state: string, importance: number) =>
      town('Bella Vista', state, { importance, address: { state, country: 'Argentina', country_code: 'ar' } })
    expect(readGeocoder([abroad('Corrientes', 0.5), abroad('Tucumán', 0.3)], q)).toHaveLength(1)
    expect(readGeocoder([abroad('Corrientes', 0.35), abroad('Tucumán', 0.3)], q)).toHaveLength(2)
  })
})

describe('readAsk', () => {
  it('rounds the position and keeps what is valid', () => {
    expect(readAsk(question({ lat: -34.901123, lng: -56.164567, town: 12 }))).toMatchObject({
      lat: -34.901,
      lng: -56.165,
      town: 12,
      road: null,
    })
  })

  it('refuses what it cannot answer', () => {
    for (const bad of [
      { v: 2 },
      { lat: '1' },
      { lat: 91 },
      { soc: null },
      { soc: 101 },
      { kwh: 0 },
      { place: 3 },
      { place: 'x'.repeat(121) },
      { town: 'a' },
    ]) {
      expect(readAsk(question(bad)), JSON.stringify(bad)).toBeNull()
    }
    expect(readAsk(null)).toBeNull()
  })
})

describe('handleRouteReach', () => {
  it('enough: no geocoder, no stations, one road', async () => {
    const w = world()
    expect(await ask(w)).toEqual({
      status: 200,
      body: {
        v: 1,
        status: 'reach',
        answer: 'enough',
        place: 'Punta del Este',
        km: 130,
        arrival: 35,
        stop: null,
        attribution: '© OpenStreetMap, OSRM',
      },
    })
    expect(w.urls).toHaveLength(1)
    expect(new URL(w.urls[0]).host).toBe('routing.openstreetmap.de')
    expect(w.headers[0]['User-Agent']).toBe(REACH_USER_AGENT)
    expect(w.calls).not.toContain('stations')
  })

  it('not enough and tight: names the first charger within reach', async () => {
    const far = world({
      road: () => ({ body: roadBody(300) }),
      stations: only(station('Cerca', 60), station('Lejos', 150)),
    })
    expect((await ask(far, { soc: 50 })).body).toMatchObject({
      answer: 'not_enough',
      arrival: 0,
      stop: { name: 'Cerca', km: 60 },
    })
    const tight = world({ stations: only(station('Medio', 60)) })
    expect((await ask(tight, { soc: 77 })).body).toMatchObject({ answer: 'tight', stop: { name: 'Medio' } })
  })

  it("uses the car's own town figure", async () => {
    const slow = roadBody(130)
    slow.routes[0].legs[0].annotation.speed = [10]
    const arrival = async (t?: number) =>
      (await ask(world({ road: () => ({ body: slow }) }), t ? { town: t } : {})).body.arrival
    expect(await arrival(10)).toBeGreaterThan((await arrival()) as number)
  })

  it('a station reported out of service is not named', async () => {
    const w = world({
      road: () => ({ body: roadBody(300) }),
      stations: {
        ...only(station('Rota', 60)),
        reports: [{ station_id: 'Rota', status: 'fallo', created_at: new Date(900_000).toISOString() }],
      },
    })
    expect((await ask(w, { soc: 50 })).body.stop).toBeNull()
  })

  it('stations that cannot be read are an error, never «no charger»', async () => {
    expect(await ask(world({ stations: null }), { soc: 50 })).toEqual({
      status: 500,
      body: { v: 1, error: 'server' },
    })
  })

  it('two towns: asks which, and looks for no road', async () => {
    const w = world()
    expect((await ask(w, { place: 'las piedras' })).body).toEqual({
      v: 1,
      status: 'several',
      place: 'Las Piedras',
      regions: ['Canelones', 'Artigas'],
    })
    expect(w.urls).toEqual([])
    expect((await ask(w, { place: 'las piedras', region: 'canelones' })).body.status).toBe('reach')
  })

  it("a person's place leaves for nowhere", async () => {
    const w = world()
    expect((await ask(w, { place: 'la casa de Juan' })).body).toEqual({ v: 1, status: 'unknown' })
    expect(w.urls).toEqual([])
  })

  it('a town of the geocoder is remembered by a hash, and found again without asking', async () => {
    const w = world({ geocoder: () => [town('Tupambaé', 'Cerro Largo')] })
    expect((await ask(w, { place: 'tupambaé' })).body).toMatchObject({ status: 'reach', place: 'Tupambaé' })
    const stored = w.rpcs.find((r) => r.fn === 'route_reach_remember')!
    expect(stored.args.p_place).toMatch(/^[0-9a-f]{32}$/)
    expect(JSON.stringify(stored.args)).not.toMatch(/soc|client|56\.16/)

    const again = world({ cached: stored.args.p_places })
    expect((await ask(again, { place: 'tupambaé' })).body.status).toBe('reach')
    expect(again.urls.filter((u) => u.includes('nominatim'))).toEqual([])
  })

  it('a town that is nowhere is remembered too', async () => {
    const w = world()
    expect((await ask(w, { place: 'zzyzx' })).body).toEqual({ v: 1, status: 'unknown' })
    expect(w.urls).toHaveLength(2)
    expect(w.rpcs.find((r) => r.fn === 'route_reach_remember')?.args.p_places).toEqual([])
    const again = world({ cached: [] })
    expect((await ask(again, { place: 'zzyzx' })).body.status).toBe('unknown')
    expect(again.urls).toEqual([])
  })

  it('asks the second server when the first fails, and leaves a server that refused alone', async () => {
    const w = world({
      road: (host) => (host === 'routing.openstreetmap.de' ? { status: 429 } : { body: roadBody(130) }),
    })
    expect((await ask(w)).body.status).toBe('reach')
    expect(w.rpcs).toContainEqual({ fn: 'route_reach_block', args: { p_service: 'fossgis' } })
    expect(w.urls).toHaveLength(2)
  })

  it('waits for its turn, and says «busy» when there is none', async () => {
    const waits = world({ turn: () => 700 })
    expect((await ask(waits)).body.status).toBe('reach')
    expect(waits.calls).toContain('sleep 700')
    const none = world({ turn: () => null })
    expect(await ask(none)).toEqual({ status: 503, body: { v: 1, error: 'busy' } })
    expect(none.urls).toEqual([])
  })

  it('both servers down is an error; «no road» is an answer', async () => {
    expect((await ask(world({ road: () => new Error('down') }))).status).toBe(502)
    const none = world({ road: () => ({ status: 400, body: { code: 'NoRoute' } }) })
    expect((await ask(none)).body).toEqual({ v: 1, status: 'no_route', place: 'Punta del Este' })
    expect(none.urls).toHaveLength(1)
  })

  it('a place across the world gets no request', async () => {
    const w = world()
    expect((await ask(w, { lat: 40, lng: -3 })).body.status).toBe('no_route')
    expect(w.urls).toEqual([])
  })

  it('limits, web pages and other methods', async () => {
    const limited = await handleRouteReach(
      post(question()),
      world({ begin: { error: 'rate_limited', retry_after: 90 } }).deps
    )
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('90')
    expect(
      (await handleRouteReach(post(question(), { origin: 'https://fedeazzato.github.io' }), world().deps))
        .status
    ).toBe(403)
    expect(
      (await handleRouteReach(new Request('https://x.test', { method: 'PUT' }), world().deps)).status
    ).toBe(405)
    expect(
      (await handleRouteReach(new Request('https://x.test', { method: 'POST', body: '{' }), world().deps))
        .status
    ).toBe(400)
  })

  it('GET says that it is live, and not when the migration is missing', async () => {
    const w = world()
    const live = await handleRouteReach(new Request('https://x.test'), w.deps)
    expect(await live.json()).toEqual({ v: 1, ok: true })
    w.deps.rpc = () => Promise.resolve({ data: null, error: '404 no function' })
    expect((await handleRouteReach(new Request('https://x.test'), w.deps)).status).toBe(500)
  })

  it('logs one word, never what was asked', async () => {
    const w = world({ road: () => new Error('down at -34.9') })
    await ask(w)
    await ask(w, { place: 'las piedras' })
    expect(w.logs).toEqual(['upstream', 'several'])
  })
})

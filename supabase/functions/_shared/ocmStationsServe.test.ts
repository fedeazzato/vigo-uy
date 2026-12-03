// @vitest-environment node
// What the proxy serves out of the raw tile cache (specs/ocm-proxy.md D4, D9, D10, D11): cleaned names, grouped sites,
// de-duplication against WikiVigo, and the cache ages. The database is a fake `rpc`, OCM a fake `fetch`, WikiVigo a fake
// `wikiPoints`; the existing ocmStations.test.ts covers the rest of the handler.
import { describe, it, expect, vi } from 'vitest'
import { handleOcmStations, normalizeOcm, type Area, type OcmDeps, type OcmStation, type RpcResult, type TilePayload } from './ocmStations'
import type { WikiPoint } from './ocmSites'
import { ocmPoi, type PoiSpec } from './fixtures/ocmPoi'

const NOW = Date.parse('2026-11-20T12:00:00Z')
const TILE = 'v1:-70:-113' // lat -34.9..-34.5 (i = floor(lat * 2)), lng -56.5..-56.0
const QUERY = 'lat=-34.9&lng=-56.16&radius_km=5'
const FETCHED_AT = '2026-11-20T08:00:00+00:00'

const BASE = { lat: -34.9, lng: -56.16 }
const north = (m: number) => BASE.lat + m / 111_320

function poi(spec: Partial<PoiSpec> & { id: number }): Record<string, unknown> {
  return ocmPoi({
    title: 'Estación',
    operator: 'UTE',
    town: 'Montevideo',
    ...BASE,
    plugs: [{ plug: 'ccs2', kw: 60 }],
    ...spec,
  })
}

function raw(...pois: Record<string, unknown>[]): TilePayload {
  const p = normalizeOcm(pois)
  if (!p) throw new Error('fixture did not normalise')
  return p
}

interface Opts {
  cached?: TilePayload
  fresh?: boolean
  linked?: number[]
  ocm?: () => Response | Promise<Response>
  wikiPoints?: (area: Area) => Promise<WikiPoint[] | null>
  grant?: boolean
}

function setup(o: Opts = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const logs: string[] = []
  const rpc = vi.fn((fn: string, args: Record<string, unknown>): Promise<RpcResult> => {
    calls.push({ fn, args })
    if (fn === 'ocm_tiles_begin') {
      const wanted = !o.cached || o.fresh === false
      return Promise.resolve({
        data: {
          tiles: o.cached ? [{ key: TILE, payload: o.cached, fetched_at: FETCHED_AT, fresh: o.fresh !== false }] : [],
          fetch: wanted && o.grant !== false ? [TILE] : [],
          throttled: false,
          linked_ocm_ids: o.linked ?? [],
        },
        error: null,
      })
    }
    return Promise.resolve({ data: fn === 'ocm_tiles_store' ? 1 : null, error: null })
  })
  const fetchFn = vi.fn(async () => (o.ocm ? o.ocm() : new Response('[]', { status: 200 })))
  const deps: OcmDeps = {
    rpc,
    fetch: fetchFn,
    now: () => NOW,
    ocmKey: 'ocm-test-key-0123456789',
    clientSecret: 'service-role-test-secret',
    allowedOrigins: ['https://fedeazzato.github.io'],
    wikiPoints: o.wikiPoints,
    log: (m) => logs.push(m),
  }
  return { deps, calls, logs, fetchFn }
}

const get = () => new Request(`https://ref.supabase.co/functions/v1/ocm-stations?${QUERY}`, { headers: { 'x-forwarded-for': '203.0.113.7' } })

async function serve(o: Opts = {}) {
  const s = setup(o)
  const res = await handleOcmStations(get(), s.deps)
  const body = (await res.json()) as Record<string, unknown> & { stations: (OcmStation & { name_raw: string; ids: number[] })[] }
  return { ...s, res, body }
}

describe('the proxy serves cleaned stations out of the raw cache', () => {
  it('cleans names on a cached tile, with no new call to OCM, and keeps OCM\'s own name next to it', async () => {
    const { body, fetchFn } = await serve({
      cached: raw(
        poi({ id: 1, title: '[DMC] Estación Mercedes', operator: 'DMC', town: 'MERCEDES', lat: north(0) }),
        poi({ id: 2, title: 'YPF Punto Eléctrico Colón', operator: 'YPF', town: 'Colón', lat: north(800) }),
        poi({ id: 3, title: 'UTE Joanicó', operator: null, lat: north(1600) })
      ),
    })
    expect(fetchFn).not.toHaveBeenCalled()
    expect(body.stations.map((s) => [s.id, s.name, s.name_raw, s.town, s.operator])).toEqual([
      [1, 'Estación Mercedes', '[DMC] Estación Mercedes', 'Mercedes', 'DMC'],
      [2, 'Punto Eléctrico Colón', 'YPF Punto Eléctrico Colón', 'Colón', 'YPF'],
      [3, 'UTE Joanicó', 'UTE Joanicó', 'Montevideo', null], // blank operator: never strips
    ])
  })

  it('stores OCM\'s data raw: the cache never holds a cleaned name, so a rule change applies at once', async () => {
    const { body, calls } = await serve({
      ocm: () => new Response(JSON.stringify([poi({ id: 1, title: '[DMC] Estación Mercedes', operator: 'DMC' })]), { status: 200 }),
    })
    const stored = calls.find((c) => c.fn === 'ocm_tiles_store')?.args.p_tiles as { payload: TilePayload }[]
    expect(stored[0].payload.stations[0].name).toBe('[DMC] Estación Mercedes')
    expect(body.stations[0].name).toBe('Estación Mercedes')
  })

  it('groups the POIs of one site into one station and drops CHAdeMO', async () => {
    const { body } = await serve({
      cached: raw(
        ...[1, 2, 3, 4].map((n) =>
          poi({
            id: 100 + n,
            title: `Car One ${n}/4`,
            operator: 'EONE',
            lat: north(n * 5),
            plugs: n === 4 ? [{ plug: 'chademo', kw: 50 }, { plug: 'ccs2', kw: 180 }] : [{ plug: 'ccs2', kw: 180 }],
          })
        ),
        poi({ id: 900, title: 'Solo CHAdeMO', operator: 'Evergo', lat: north(2000), plugs: [{ plug: 'chademo', kw: 50 }] })
      ),
    })
    expect(body.stations).toHaveLength(1)
    expect(body.stations[0]).toMatchObject({ id: 101, ids: [101, 102, 103, 104], name: 'Car One', max_kw: 180 })
    expect(body.stations[0].connectors).toEqual([{ type: 'ccs2', type_id: 33, kw: 180, qty: 4, current: 'DC' }])
    expect(body.processing).toMatchObject({ merged: 3 })
  })

  it('drops the stations WikiVigo has: linked ids, and anything within 50 m of one of its stations', async () => {
    const seen: Area[] = []
    const { body } = await serve({
      cached: raw(
        poi({ id: 1, title: 'Linked', lat: north(0) }),
        poi({ id: 2, title: 'Near', operator: 'Evergo', lat: north(600) }),
        poi({ id: 3, title: 'Far', operator: 'DMC', lat: north(1200) })
      ),
      linked: [1],
      wikiPoints: (a) => {
        seen.push(a)
        return Promise.resolve([{ lat: north(600 + 30), lng: BASE.lng }])
      },
    })
    expect(body.stations.map((s) => s.id)).toEqual([3])
    expect(body.processing).toEqual({ cleanup: 1, merged: 0, dropped_linked: 1, dropped_near_wiki: 1, near_wiki_checked: true })
    expect(seen).toHaveLength(1)
    expect(seen[0].south).toBeLessThan(BASE.lat)
    expect(seen[0].north).toBeGreaterThan(BASE.lat)
  })

  it.each([
    ['could not be read', () => Promise.resolve(null)],
    ['throws', () => Promise.reject(new Error('boom'))],
  ])('when the WikiVigo coordinates %s it still answers, drops linked ids only, says so and does not let anyone cache it', async (_name, wikiPoints) => {
    const { body, res, logs } = await serve({
      cached: raw(poi({ id: 1, lat: north(0) }), poi({ id: 2, operator: 'Evergo', lat: north(10_000) })),
      linked: [2],
      wikiPoints,
    })
    expect(res.status).toBe(200)
    expect(body.stations.map((s) => s.id)).toEqual([1])
    expect(body.processing).toMatchObject({ near_wiki_checked: false, dropped_linked: 1 })
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(logs.join('\n')).toMatch(/wikiPoints/)
  })

  it('a complete answer with the 50 m check done may be cached for ten minutes', async () => {
    const { res } = await serve({ cached: raw(poi({ id: 1 })), wikiPoints: () => Promise.resolve([]) })
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=600')
  })
})

describe('the proxy says how old its data is', () => {
  it('a fresh cached tile: source cache, its fetch time and age', async () => {
    const { body } = await serve({ cached: raw(poi({ id: 1 })) })
    expect(body.tiles).toEqual({ requested: 1, served: 1, stale: 0, missing: 0, fetched: 0, cached: 1 })
    expect(body.tile_info).toEqual([{ key: TILE, source: 'cache', fetched_at: FETCHED_AT, age_s: 4 * 3600 }])
    expect(body).toMatchObject({ oldest_fetch: FETCHED_AT, newest_fetch: FETCHED_AT, age_s: 4 * 3600 })
  })

  it('a tile fetched for this request: source ocm, age 0', async () => {
    const { body } = await serve({ ocm: () => new Response(JSON.stringify([poi({ id: 1 })]), { status: 200 }) })
    expect(body.tiles).toMatchObject({ served: 1, fetched: 1, cached: 0, stale: 0 })
    expect(body.tile_info).toEqual([{ key: TILE, source: 'ocm', fetched_at: new Date(NOW).toISOString(), age_s: 0 }])
    expect(body.age_s).toBe(0)
  })

  it('stale-if-error: an expired tile is served when OCM fails, marked stale with its age', async () => {
    const { body, res } = await serve({
      cached: raw(poi({ id: 1, title: 'UTE Joanicó' })),
      fresh: false,
      ocm: () => new Response('nope', { status: 500 }),
    })
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ ok: true, complete: true })
    expect(body.tiles).toMatchObject({ served: 1, stale: 1, fetched: 0, cached: 0 })
    expect(body.tile_info).toEqual([{ key: TILE, source: 'stale', fetched_at: FETCHED_AT, age_s: 4 * 3600 }])
    expect(body.stations[0].name).toBe('Joanicó')
  })

  it('a tile that could not be served is listed as missing, and the answer says it is incomplete', async () => {
    const { body } = await serve({ grant: false, ocm: () => new Response('[]') })
    expect(body).toMatchObject({ complete: false, retry_after: 5, age_s: null, oldest_fetch: null })
    expect(body.tile_info).toEqual([{ key: TILE, source: 'missing', fetched_at: null, age_s: null }])
  })
})

describe('wire protocol v1 stays backward compatible', () => {
  it('every v1 field is still there, with its type; the new ones are additions', async () => {
    const { body } = await serve({ cached: raw(poi({ id: 1, title: 'Plaza', address: 'Ruta 1' })) })
    expect(Object.keys(body.stations[0]).sort()).toEqual(
      [
        'id', 'name', 'operator', 'lat', 'lng', 'address', 'town', 'country', 'status', 'restricted', 'usage_cost', 'verified_at',
        'connectors', 'max_kw', 'provider_id', 'url', // v1
        'name_raw', 'ids', // added
      ].sort()
    )
    expect(Object.keys(body)).toEqual(
      expect.arrayContaining([
        'ok', 'stations', 'complete', 'truncated', 'retry_after', 'tiles', 'bbox', 'tile_deg', 'oldest_fetch', 'attribution', 'providers',
      ])
    )
    expect(Object.keys(body.tiles as object)).toEqual(expect.arrayContaining(['requested', 'served', 'stale', 'missing']))
  })
})

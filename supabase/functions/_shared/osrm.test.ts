// specs/trip-map.md, specs/route-reach.md: one request to an OSRM server and how its answer is read.
import { describe, expect, it, vi } from 'vitest'
import { OSRM_SERVERS, askOsrm } from './osrm.ts'

const A: [number, number] = [-34.9, -56.1]
const B: [number, number] = [-34.4, -54.3]
const body = (annotation?: { speed: number[]; distance: number[] }) => ({
  code: 'Ok',
  routes: [
    {
      geometry: {
        coordinates: [
          [-56.1, -34.9],
          [-54.3, -34.4],
        ],
      },
      legs: [{ annotation }],
    },
  ],
})
const answer = (json: unknown, status = 200) =>
  vi.fn(() => Promise.resolve(new Response(JSON.stringify(json), { status })))

describe('askOsrm', () => {
  it('asks for the speeds only when told, in lng,lat order', async () => {
    const fetch = answer(body())
    await askOsrm(OSRM_SERVERS[0], [A, B], { fetch })
    await askOsrm(OSRM_SERVERS[0], [A, B], { fetch, speeds: true })
    const urls = (fetch.mock.calls as unknown as [string][]).map(([u]) => u)
    expect(urls[0]).toBe(
      'https://routing.openstreetmap.de/routed-car/route/v1/driving/-56.1,-34.9;-54.3,-34.4?overview=full&geometries=geojson'
    )
    expect(urls[1]).toBe(`${urls[0]}&annotations=speed,distance`)
  })

  it('joins neighbouring pieces of the same speed', async () => {
    const fetch = answer(body({ speed: [10, 10, 25], distance: [500, 500, 2000] }))
    const r = await askOsrm(OSRM_SERVERS[0], [A, B], { fetch, speeds: true })
    expect(r).toEqual({
      road: {
        coords: [A, B],
        stretches: [
          { km: 1, kmh: 36 },
          { km: 2, kmh: 90 },
        ],
      },
    })
  })

  it('speeds it cannot trust are left out, the road stays', async () => {
    const fetch = answer(body({ speed: [10], distance: [500, 500] }))
    expect(await askOsrm(OSRM_SERVERS[0], [A, B], { fetch, speeds: true })).toEqual({
      road: { coords: [A, B], stretches: null },
    })
  })

  it('tells «no road» (HTTP 400) from a server that did not answer', async () => {
    const ask = (fetch: ReturnType<typeof answer>) => askOsrm(OSRM_SERVERS[0], [A, B], { fetch })
    expect(await ask(answer({ code: 'NoRoute' }, 400))).toEqual({ error: 'none' })
    expect(await ask(answer({ code: 'NoSegment' }, 400))).toEqual({ error: 'none' })
    expect(await ask(answer({ code: 'TooBig' }, 400))).toEqual({ error: 'failed', status: 400 })
    expect(await ask(answer({}, 429))).toEqual({ error: 'failed', status: 429 })
    expect(await ask(answer({ code: 'Ok', routes: [] }))).toEqual({ error: 'failed', status: 200 })
    expect(await ask(vi.fn(() => Promise.reject(new Error('down'))))).toEqual({ error: 'failed' })
  })
})

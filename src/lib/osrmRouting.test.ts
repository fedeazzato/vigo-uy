import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchRoad, fetchRoute } from './osrmRouting'

describe('fetchRoute', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns null without calling fetch when fewer than 2 points are given', async () => {
    const result = await fetchRoute([[-34.9, -56.1]])
    expect(result).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('requests OSRM with lng,lat order and returns the route as lat,lng pairs', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            geometry: {
              coordinates: [
                [-56.1645, -34.9011],
                [-56.0, -34.95],
                [-54.3333, -34.4833],
              ],
            },
          },
        ],
      }),
    })

    const result = await fetchRoute([
      [-34.9011, -56.1645],
      [-34.4833, -54.3333],
    ])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toContain(
      'routing.openstreetmap.de/routed-car/route/v1/driving/-56.1645,-34.9011;-54.3333,-34.4833'
    )
    expect(result).toEqual([
      [-34.9011, -56.1645],
      [-34.95, -56.0],
      [-34.4833, -54.3333],
    ])
  })

  it('asks the second server when the first one does not answer (#289)', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            geometry: {
              coordinates: [
                [-56.1, -34.9],
                [-54.3, -34.4],
              ],
            },
            legs: [{ annotation: { speed: [25], distance: [1000] } }],
          },
        ],
      }),
    })
    const road = await fetchRoad(
      [
        [-34.9, -56.1],
        [-34.4, -54.3],
      ],
      true
    )
    expect(fetchMock.mock.calls.map(([url]) => new URL(url as string).host)).toEqual([
      'routing.openstreetmap.de',
      'router.project-osrm.org',
    ])
    expect(road?.stretches).toEqual([{ km: 1, kmh: 90 }])
  })

  it('returns null when the HTTP response is not ok', async () => {
    fetchMock.mockResolvedValue({ ok: false })
    const result = await fetchRoute([
      [-34.9, -56.1],
      [-34.4, -54.3],
    ])
    expect(result).toBeNull()
  })

  it('returns null when OSRM reports no route (e.g. code: NoRoute)', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ code: 'NoRoute', routes: [] }) })
    const result = await fetchRoute([
      [-34.9, -56.1],
      [-34.4, -54.3],
    ])
    expect(result).toBeNull()
    // The other server has the same map: not asked.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns null on a network error instead of throwing', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const result = await fetchRoute([
      [-34.9, -56.1],
      [-34.4, -54.3],
    ])
    expect(result).toBeNull()
  })
})

// Issue #48 (specs/my-vigo-ia.md W5): the shared car-link store reads devices, status, role and beta ONCE for all consumers and
// re-reads devices + status only while a live consumer is mounted and the tab is visible.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { noCar, oneCar } from '../test/carLinkFixtures'

const mocks = vi.hoisted(() => ({
  fetchCarDevices: vi.fn(),
  fetchCarStatus: vi.fn(),
  fetchMyCarRole: vi.fn(),
  fetchCarBeta: vi.fn(),
}))

vi.mock('./carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
}))
vi.mock('./carStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./carStatus')>()),
  fetchCarStatus: mocks.fetchCarStatus,
}))
vi.mock('./carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./carRole')>()),
  fetchMyCarRole: mocks.fetchMyCarRole,
}))
vi.mock('./carBeta', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./carBeta')>()),
  fetchCarBeta: mocks.fetchCarBeta,
}))

import { CAR_LINK_POLL_MS, createCarLinkStore } from './carLinkStore'

const STATUS = { vehicle_id: 'v1', soc: 80 }
const BETA = { allowed: true, beta: false, request: null }

let visibility: DocumentVisibilityState = 'visible'
const flush = () => vi.advanceTimersByTimeAsync(0)
const hide = async () => {
  visibility = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
  await flush()
}
const show = async () => {
  visibility = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  mocks.fetchCarDevices.mockReset().mockResolvedValue(oneCar('2026-11-30T10:00:00Z'))
  mocks.fetchCarStatus.mockReset().mockResolvedValue(STATUS)
  mocks.fetchMyCarRole.mockReset().mockResolvedValue('owner')
  mocks.fetchCarBeta.mockReset().mockResolvedValue(BETA)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('createCarLinkStore', () => {
  it('reads everything once for many consumers, whatever their kind', async () => {
    const store = createCarLinkStore()
    const releases = [store.acquire(true), store.acquire(true), store.acquire(false), store.acquire(false)]
    store.ensureBeta()
    store.ensureBeta()
    await flush()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    expect(mocks.fetchCarStatus).toHaveBeenCalledTimes(1)
    expect(mocks.fetchMyCarRole).toHaveBeenCalledTimes(1)
    expect(mocks.fetchCarBeta).toHaveBeenCalledTimes(1)
    const snap = store.getSnapshot()
    expect(snap.devices).toHaveLength(1)
    expect(snap.status).toEqual(STATUS)
    expect(snap.role).toBe('owner')
    expect(snap.roleLoaded).toBe(true)
    expect(snap.beta).toEqual(BETA)
    expect(snap.betaLoaded).toBe(true)
    releases.forEach((r) => r())
  })

  it('does not read the beta state until a consumer asks for it (the hub and most areas never do)', async () => {
    const store = createCarLinkStore()
    const release = store.acquire(true)
    await flush()
    expect(mocks.fetchMyCarRole).toHaveBeenCalledTimes(1)
    expect(mocks.fetchCarBeta).not.toHaveBeenCalled()
    expect(store.getSnapshot().betaLoaded).toBe(false)
    store.ensureBeta()
    await flush()
    expect(mocks.fetchCarBeta).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().betaLoaded).toBe(true)
    release()
  })

  it('has nothing before the first consumer and reads nothing until then', async () => {
    const store = createCarLinkStore()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 3)
    expect(mocks.fetchCarDevices).not.toHaveBeenCalled()
    expect(store.getSnapshot().devices).toBeNull()
  })

  it('polls devices and status (only those) while a live consumer is mounted', async () => {
    const store = createCarLinkStore()
    const release = store.acquire(true)
    store.ensureBeta()
    await flush()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 2)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(3)
    expect(mocks.fetchCarStatus).toHaveBeenCalledTimes(3)
    // role and beta do not change while the page is open: read once
    expect(mocks.fetchMyCarRole).toHaveBeenCalledTimes(1)
    expect(mocks.fetchCarBeta).toHaveBeenCalledTimes(1)
    release()
  })

  it('does not poll for consumers that need no live data', async () => {
    const store = createCarLinkStore()
    const release = store.acquire(false)
    await flush()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 4)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    release()
  })

  it('starts with the first live consumer and stops with the last', async () => {
    const store = createCarLinkStore()
    const quiet = store.acquire(false)
    await flush()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 2)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)

    const live1 = store.acquire(true) // the data is stale by now: re-read at once, then every interval
    await flush()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(2)
    const live2 = store.acquire(true)
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(3) // two live consumers, one timer

    live1()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(4) // one live consumer is left

    live2()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 4)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(4) // none left: stopped
    quiet()
  })

  it('a live consumer that comes back after a pause finds fresh data, not a stale snapshot', async () => {
    const store = createCarLinkStore()
    store.acquire(true)()
    await flush()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 3)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    mocks.fetchCarStatus.mockResolvedValue({ ...STATUS, soc: 55 })
    const release = store.acquire(true)
    await flush()
    expect(store.getSnapshot().status).toEqual({ ...STATUS, soc: 55 })
    release()
  })

  it('a hidden tab pauses the polling; coming back re-reads at once and polls again', async () => {
    const store = createCarLinkStore()
    const release = store.acquire(true)
    await flush()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    await hide()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 4)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    await show()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(2) // the data is stale: read at once
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(3)
    release()
    await hide()
    await show() // no live consumer left: nothing restarts
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 2)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(3)
  })

  it('coming back to a tab that was hidden only briefly does not read twice', async () => {
    const store = createCarLinkStore()
    const release = store.acquire(true)
    await flush()
    await hide()
    await show()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1) // the data is not stale yet
    release()
  })

  it('a first live consumer in a hidden tab reads once and starts no timer', async () => {
    visibility = 'hidden'
    const store = createCarLinkStore()
    const release = store.acquire(true)
    await flush()
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 3)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    await show()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(2) // stale: read when the tab shows
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(3) // and the timer runs from then on
    release()
  })

  it('an error does not stop the poll, and the next good read replaces what the error left', async () => {
    const store = createCarLinkStore()
    const release = store.acquire(true)
    await flush()
    expect(store.getSnapshot().status).toEqual(STATUS)
    // a failed read: the fetchers answer with values (empty devices + message, no status)...
    mocks.fetchCarDevices.mockResolvedValueOnce({ devices: [], error: 'Sin conexión.' })
    mocks.fetchCarStatus.mockResolvedValueOnce(null)
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS)
    expect(store.getSnapshot().devicesError).toBe('Sin conexión.')
    expect(store.getSnapshot().status).toBeNull()
    // ...or they reject outright: the timer survives both
    mocks.fetchCarDevices.mockRejectedValueOnce(new Error('network'))
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(4)
    expect(store.getSnapshot().devicesError).toBeNull()
    expect(store.getSnapshot().status).toEqual(STATUS)
    release()
  })

  it('a read in flight is shared with whoever asks meanwhile', async () => {
    const store = createCarLinkStore()
    const release = store.acquire(true)
    await flush()
    mocks.fetchCarDevices.mockClear()
    void store.refresh()
    void store.refresh()
    await store.refresh()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    release()
  })

  it('tells subscribers when something changes, and stops when they leave', async () => {
    const store = createCarLinkStore()
    const listener = vi.fn()
    const off = store.subscribe(listener)
    const release = store.acquire(false)
    await flush()
    expect(listener).toHaveBeenCalled()
    listener.mockClear()
    off()
    await store.refresh()
    expect(listener).not.toHaveBeenCalled()
    release()
  })

  it('no car: devices are an empty list, not unknown', async () => {
    mocks.fetchCarDevices.mockResolvedValue(noCar())
    mocks.fetchCarStatus.mockResolvedValue(null)
    const store = createCarLinkStore()
    store.acquire(false)
    await flush()
    expect(store.getSnapshot().devices).toEqual([])
    expect(store.getSnapshot().status).toBeNull()
  })

  it('refreshBeta replaces the beta state, and a failed re-read keeps the one the card showed', async () => {
    const store = createCarLinkStore()
    store.acquire(false)
    await flush()
    const pending = { allowed: true, beta: false, request: { status: 'pending', createdAt: 'x', decidedAt: null } }
    mocks.fetchCarBeta.mockResolvedValueOnce(pending)
    await store.refreshBeta()
    expect(store.getSnapshot().beta).toEqual(pending)
    mocks.fetchCarBeta.mockResolvedValueOnce(null)
    await store.refreshBeta()
    expect(store.getSnapshot().beta).toEqual(pending)
  })

  it('an unknown role (the function does not answer) stays null but is loaded', async () => {
    mocks.fetchMyCarRole.mockResolvedValue(null)
    const store = createCarLinkStore()
    store.acquire(false)
    await flush()
    expect(store.getSnapshot().role).toBeNull()
    expect(store.getSnapshot().roleLoaded).toBe(true)
  })
})

// The shared car-link data of Mi Vigo (issue #48, specs/my-vigo-ia.md F-13 / W5). Before this, every card read the same rows on its own
// (car_devices x6, car_status x5, my_car_role x4, my_car_beta x2 on one page load) and four timers re-read them every 2-3 s. The store
// reads each of them ONCE for all the cards that need them and re-reads devices + status on one timer, only while a consumer that
// needs live data is mounted and the tab is visible. React wiring is in src/context/CarLinkContext.tsx.
import { fetchCarBeta, type CarBetaState } from './carBeta'
import { fetchCarDevices } from './carLink'
import { fetchMyCarRole, type CarRole } from './carRole'
import { fetchCarStatus, type CarLinkStatus } from './carStatus'
import type { CarDevice } from '../types'

/** How often the live consumers re-read devices and status while the tab is visible (the car sends a live row every 10 s while on). */
export const CAR_LINK_POLL_MS = 15_000

export interface CarLinkSnapshot {
  /** car_devices of the caller's vehicle (active first); null until the first read ends. A failed read gives [] and `devicesError`. */
  devices: CarDevice[] | null
  devicesError: string | null
  /** The newest status row; null when there is none or the read failed (the cards simply stay hidden). */
  status: CarLinkStatus | null
  /** `my_car_role`; null while unknown or when the backend does not answer (callers then keep today's behaviour). */
  role: CarRole | null
  roleLoaded: boolean
  /** `my_car_beta`; null while unknown or on any failure. */
  beta: CarBetaState | null
  betaLoaded: boolean
  /** When devices + status were last read (ms since the epoch); 0 before the first read. Cards use it as their `now`. */
  readAt: number
}

export interface CarLinkStore {
  getSnapshot: () => CarLinkSnapshot
  subscribe: (listener: () => void) => () => void
  /**
   * Registers a consumer. The first consumer of any kind triggers the single initial read; the first live consumer also starts
   * the timer (and stops it with the last one). Returns the release function.
   */
  acquire: (live: boolean) => () => void
  /** Re-reads devices + status now (coalesced with a read in flight). */
  refresh: () => Promise<void>
  /** Re-reads the beta state now (after the owner asked, left or cancelled). */
  refreshBeta: () => Promise<void>
  /** Reads the beta state the first time somebody needs it (the hub and most areas never do, so they never ask for it). */
  ensureBeta: () => void
}

const EMPTY: CarLinkSnapshot = {
  devices: null,
  devicesError: null,
  status: null,
  role: null,
  roleLoaded: false,
  beta: null,
  betaLoaded: false,
  readAt: 0,
}

export interface CarLinkStoreOptions {
  pollMs?: number
  now?: () => number
}

export function createCarLinkStore({ pollMs = CAR_LINK_POLL_MS, now = Date.now }: CarLinkStoreOptions = {}): CarLinkStore {
  let snap: CarLinkSnapshot = EMPTY
  const listeners = new Set<() => void>()
  let liveConsumers = 0
  let started = false
  let timer: ReturnType<typeof setInterval> | null = null
  let reading: Promise<void> | null = null

  const set = (patch: Partial<CarLinkSnapshot>) => {
    snap = { ...snap, ...patch }
    listeners.forEach((l) => l())
  }

  // Devices and status together: one tick, two requests. The fetchers never throw (any error is a value); the catch keeps the timer
  // alive anyway, so one bad tick never stops the polling.
  function refresh(): Promise<void> {
    if (!reading) {
      reading = Promise.all([fetchCarDevices(), fetchCarStatus()])
        .then(([d, status]) => set({ devices: d.devices, devicesError: d.error, status, readAt: now() }))
        .catch(() => undefined)
        .finally(() => {
          reading = null
        })
    }
    return reading
  }

  // A failed re-read keeps what the card showed (as it did before the store); only the very first read can leave it unknown.
  async function refreshBeta(): Promise<void> {
    const beta = await fetchCarBeta().catch(() => null)
    if (beta || !snap.betaLoaded) set({ beta, betaLoaded: true })
  }

  // The beta state is read only when a consumer asks for it (the beta card, the installer-features gate): the hub shows neither.
  let betaRequested = false
  function ensureBeta() {
    if (betaRequested) return
    betaRequested = true
    void refreshBeta()
  }

  // Read once per store: role and beta do not change while the page is open, except by the owner's own action (refreshBeta).
  function firstRead() {
    started = true
    void refresh()
    void fetchMyCarRole()
      .catch(() => null)
      .then((role) => set({ role, roleLoaded: true }))
  }

  const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible'
  const stale = () => now() - snap.readAt >= pollMs

  function stopTimer() {
    if (timer) clearInterval(timer)
    timer = null
  }
  function startTimer() {
    stopTimer()
    timer = setInterval(() => void refresh(), pollMs)
  }
  // A hidden tab stops polling; coming back re-reads at once (as the cards did) and starts the timer again.
  function onVisibility() {
    if (liveConsumers === 0) return
    if (visible()) {
      if (stale()) void refresh()
      startTimer()
    } else stopTimer()
  }

  function acquire(live: boolean): () => void {
    if (live) liveConsumers++
    if (!started) firstRead()
    if (live) {
      if (liveConsumers === 1) {
        document.addEventListener('visibilitychange', onVisibility)
        // Data that sat unread while nobody needed it live (the area was closed) is not shown as current.
        if (started && stale()) void refresh()
        if (visible()) startTimer()
      }
    }
    let released = false
    return () => {
      if (released) return
      released = true
      if (live) {
        liveConsumers--
        if (liveConsumers === 0) {
          stopTimer()
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }
    }
  }

  return {
    getSnapshot: () => snap,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    acquire,
    refresh,
    refreshBeta,
    ensureBeta,
  }
}

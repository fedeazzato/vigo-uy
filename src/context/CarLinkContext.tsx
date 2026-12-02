// Shared car-link data for Mi Vigo (issue #48): one store per signed-in user, read once and polled only while a live consumer is
// mounted (src/lib/carLinkStore.ts). The cards take what they need through useCarLink() instead of fetching and polling alone.
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { createCarLinkStore, type CarLinkSnapshot, type CarLinkStore } from '../lib/carLinkStore'
import type { CarDevice } from '../types'

const CarLinkContext = createContext<CarLinkStore | null>(null)

/** Wraps the Mi Vigo pages. A new store (and so a new read) for every user: nothing of one account is shown to the next. */
export function CarLinkProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const [current, setCurrent] = useState(() => ({ userId, store: createCarLinkStore() }))
  let store = current.store
  if (current.userId !== userId) {
    store = createCarLinkStore()
    setCurrent({ userId, store })
  }
  return <CarLinkContext.Provider value={store}>{children}</CarLinkContext.Provider>
}

/** The provider's store, or null outside one (the hooks that must also work on other pages use this to fall back). */
export function useOptionalCarLinkStore(): CarLinkStore | null {
  return useContext(CarLinkContext)
}

export interface CarLinkValue extends CarLinkSnapshot {
  /** Devices are known and at least one is not revoked; null until the first read ends. */
  hasCar: boolean | null
  /** Newest `last_seen_at` among the active devices; null when none or never seen. */
  lastSeenAt: string | null
  /** Copiloto's «Comandos remotos» switch as the car last reported it; null = unknown. */
  remoteOn: boolean | null
  /** The 0054 odometer and firmware version of the status row, when the car reported them. */
  odometerKm: number | null
  firmware: string | null
  /** When the data was read: what the cards render ages against (they used the time of their own last read). */
  now: Date
  refresh: () => Promise<void>
  refreshBeta: () => Promise<void>
}

export interface UseCarLinkOptions {
  /** The component shows data that changes while the page is open: keep devices and status re-read while it is mounted. */
  live?: boolean
  /** False reads nothing (signed out). */
  enabled?: boolean
  /** The component shows the beta state (`beta`, `betaLoaded`): it is read, once, only when somebody asks. */
  beta?: boolean
}

export function activeDevices(devices: CarDevice[] | null): CarDevice[] {
  return (devices ?? []).filter((d) => !d.revoked_at)
}

export function newestLastSeen(devices: CarDevice[] | null): string | null {
  return (
    activeDevices(devices)
      .map((d) => d.last_seen_at)
      .filter((t): t is string => Boolean(t))
      .sort()
      .pop() ?? null
  )
}

// Cards rendered on their own (tests, or a page without the provider) get a private store: same behaviour, one per card.
function usePrivateStore(): CarLinkStore {
  const [store] = useState(() => createCarLinkStore())
  return store
}

export function useCarLink({ live = false, enabled = true, beta = false }: UseCarLinkOptions = {}): CarLinkValue {
  const shared = useOptionalCarLinkStore()
  const own = usePrivateStore()
  const store = shared ?? own
  useEffect(() => (enabled ? store.acquire(live) : undefined), [store, live, enabled])
  useEffect(() => {
    if (enabled && beta) store.ensureBeta()
  }, [store, enabled, beta])
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return useMemo(() => {
    const devices = snap.devices
    return {
      ...snap,
      hasCar: devices === null ? null : activeDevices(devices).length > 0,
      lastSeenAt: newestLastSeen(devices),
      remoteOn: snap.status?.remote_on ?? null,
      odometerKm: snap.status?.odometer_km ?? null,
      firmware: snap.status?.fw_version ?? null,
      now: new Date(snap.readAt),
      refresh: store.refresh,
      refreshBeta: store.refreshBeta,
    }
  }, [snap, store])
}

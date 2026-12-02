import { useEffect, useState } from 'react'
import { fetchVehicleFacts, type VehicleFacts } from './vehicleFacts'

/** Re-read period of the live facts (online, odometer), the same as the status card's. */
export const FACTS_POLL_MS = 10_000

interface Options {
  /** Read only when true (signed in); with false there is nothing to read. */
  enabled?: boolean
  /** Re-read every FACTS_POLL_MS while the page is visible. */
  poll?: boolean
}

/**
 * The owner's car facts, read once (and again every FACTS_POLL_MS with `poll`). `facts` is null until the first read ends.
 * This is the one place a shared car-link provider (#48) would plug in.
 */
export function useVehicleFacts({ enabled = true, poll = false }: Options = {}): {
  facts: VehicleFacts | null
  now: Date
} {
  const [facts, setFacts] = useState<VehicleFacts | null>(null)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | null = null
    const load = () =>
      void fetchVehicleFacts().then((f) => {
        if (cancelled) return
        setFacts(f)
        setNow(new Date())
      })
    const stop = () => {
      if (timer) clearInterval(timer)
      timer = null
    }
    const start = () => {
      stop()
      load()
      if (poll) timer = setInterval(load, FACTS_POLL_MS)
    }
    const onVisibility = () => (document.visibilityState === 'visible' ? start() : stop())
    if (document.visibilityState === 'visible') start()
    else load()
    if (poll) document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, poll])

  return { facts: enabled ? facts : null, now }
}

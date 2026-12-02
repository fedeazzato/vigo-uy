import { useEffect, useState } from 'react'
import { useCarLink, useOptionalCarLinkStore } from '../context/CarLinkContext'
import { factsFromLink, fetchFactsExtras, fetchVehicleFacts, type FactsExtras, type VehicleFacts } from './vehicleFacts'

/** Re-read period of the live facts (online, odometer), the same as the status card's. Outside the shared car link only. */
export const FACTS_POLL_MS = 10_000

interface Options {
  /** Read only when true (signed in); with false there is nothing to read. */
  enabled?: boolean
  /** Keep the facts re-read while the page is visible. */
  poll?: boolean
}

/**
 * The owner's car facts, read once (and again with `poll`). `facts` is null until the first read ends.
 * Inside Mi Vigo (CarLinkProvider, issue #48) they are worked out from the shared car link, which `poll` keeps re-read every
 * CAR_LINK_POLL_MS while the tab is visible; on a page outside it (the «Tu Vigo» page) the hook reads for itself every FACTS_POLL_MS.
 */
export function useVehicleFacts({ enabled = true, poll = false }: Options = {}): {
  facts: VehicleFacts | null
  now: Date
} {
  const shared = useOptionalCarLinkStore() !== null
  const link = useCarLink({ enabled: shared && enabled, live: poll })
  const [extras, setExtras] = useState<FactsExtras | null>(null)
  const needLog = link.hasCar === true && link.odometerKm == null
  const linkKnown = link.hasCar !== null

  useEffect(() => {
    if (!shared || !enabled || !linkKnown) return
    let alive = true
    void fetchFactsExtras(needLog).then((e) => {
      if (alive) setExtras(e)
    })
    return () => {
      alive = false
    }
  }, [shared, enabled, linkKnown, needLog])

  const [own, setOwn] = useState<VehicleFacts | null>(null)
  const [ownNow, setOwnNow] = useState(() => new Date())

  useEffect(() => {
    if (shared || !enabled) return
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | null = null
    const load = () =>
      void fetchVehicleFacts().then((f) => {
        if (cancelled) return
        setOwn(f)
        setOwnNow(new Date())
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
  }, [shared, enabled, poll])

  if (!shared) return { facts: enabled ? own : null, now: ownNow }
  return { facts: enabled && linkKnown && extras ? factsFromLink(link, extras) : null, now: link.now }
}

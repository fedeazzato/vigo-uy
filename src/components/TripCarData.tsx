// What a trip published from the car adds to a trip written by hand (specs/trip-publish.md): its own route, and what each drive was
// like, to compare it with somebody else's. The preview and the published trip show the same pieces.
import { useEffect, useMemo, useRef, useState } from 'react'
import TripRouteMap from './TripRouteMap'
import { fetchChargingStations } from '../lib/communityData'
import { approxNote, driveEnds, driveText, fetchTripRoute, firstPoint, hiddenText, lastPoint, stopPositions } from '../lib/tripPublish'
import type { TripRoute } from '../lib/tripPublish'
import type { ChargingStation, TripLog } from '../types'
import styles from './TripCarData.module.css'

/** A figure stays on the same line as its sign and its unit. */
const together = (s: string) => s.replace(/≈ | (?=kWh|km|%|°C)/g, (x) => x.replace(' ', '\u00a0'))

type DriveTrip = Pick<
  TripLog,
  'origin' | 'destination' | 'charging_stops' | 'drives' | 'distance_approx' | 'consumption_kwh_100km' | 'climate_pct' | 'outside_temp_c' | 'outside_temp_approx'
>

/** «Cada tramo»: the figures of each drive, when the trip has several. */
export function TripDrives({ trip }: { trip: DriveTrip }) {
  const drives = Array.isArray(trip.drives) ? trip.drives : []
  const note = approxNote(trip)
  const rows = drives.map((d, i) => ({
    ends: driveEnds(drives, i, trip.origin, trip.destination, trip.charging_stops),
    text: driveText(d, !!trip.distance_approx),
  }))
  const known = rows.some((r) => r.text)
  if (!known && !note) return null
  return (
    <div className={styles.drives}>
      {known && (
        <>
          <p className={styles.heading}>Cada tramo</p>
          <ol className={styles.list}>
            {rows.map((r, i) => (
              <li key={i}>
                <strong>{r.ends ?? `Tramo ${i + 1}`}</strong>
                <span>{together(r.text) || 'Sin datos de este tramo'}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      {note && <p className={styles.note}>{note}</p>}
    </div>
  )
}

/** The route inside the trip's card, asked for when the card comes into view: a page can hold many trips. */
export function TripRouteInline({ trip }: { trip: TripLog }) {
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  const [route, setRoute] = useState<TripRoute | null>(null)
  const [stations, setStations] = useState<ChargingStation[]>([])

  useEffect(() => {
    if (seen || !box.current) return
    const o = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '200px' })
    o.observe(box.current)
    return () => o.disconnect()
  }, [seen])

  useEffect(() => {
    if (!seen) return
    let cancelled = false
    void fetchTripRoute(trip.id).then((r) => {
      if (!cancelled) setRoute(r)
    })
    void fetchChargingStations().then(({ stations: s }) => {
      if (!cancelled) setStations(s)
    })
    return () => {
      cancelled = true
    }
  }, [seen, trip.id])

  const charges = useMemo(() => stopPositions(trip, stations), [trip, stations])
  const hidden = route && hiddenText(route)
  return (
    <div ref={box}>
      {route && route.lines.length > 0 && (
        <TripRouteMap tall lines={route.lines} charges={charges} start={firstPoint(route)} end={lastPoint(route)} label={`Recorrido de ${trip.title}`} />
      )}
      {(hidden || route?.has_gap) && (
        <p className={styles.note}>
          {hidden} {route?.has_gap && 'Falta un tramo.'}
        </p>
      )}
    </div>
  )
}

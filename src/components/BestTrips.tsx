import { useEffect, useState } from 'react'
import type { TripLog } from '../types'
import { Card, CardTitle } from './UI'
import { supabase } from '../lib/supabaseClient'
import { formatDate } from '../lib/format'
import styles from './BestTrips.module.css'

// Personal touch instead of the community-wide leaderboard (that lives on /comunidad): the three longest trips logged for the
// user's own vehicle. RLS returns exactly the caller's vehicle; vehicle-mates' trips show up only if public and not hidden.
// Part of the Datos area (specs/my-vigo-ia.md W3a).
export default function BestTrips() {
  const [topTrips, setTopTrips] = useState<TripLog[]>([])

  useEffect(() => {
    const client = supabase
    if (!client) return
    let cancelled = false

    async function load() {
      const { data: vehicle } = await client!.from('vehicles').select('id').maybeSingle()
      if (!vehicle || cancelled) return
      const { data: trips } = await client!
        .from('trip_logs')
        .select('*')
        .eq('vehicle_id', vehicle.id)
        .not('distance_km', 'is', null)
        .order('distance_km', { ascending: false })
        .limit(3)
      if (!cancelled) setTopTrips((trips ?? []) as TripLog[])
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  if (topTrips.length === 0) return null
  return (
    <Card>
      <CardTitle icon="route">Tus viajes más largos</CardTitle>
      <ol className={styles.topTrips}>
        {topTrips.map((trip, i) => (
          <li key={trip.id} className={styles.topTripRow}>
            <span className={styles.topTripMedal} aria-hidden="true">
              {['🥇', '🥈', '🥉'][i]}
            </span>
            <span className={styles.topTripInfo}>
              <span className={styles.topTripTitle}>{trip.title}</span>
              <span className={styles.topTripMeta}>
                {trip.origin} → {trip.destination} · {formatDate(trip.trip_date)}
              </span>
            </span>
            <span className={styles.topTripKm}>{trip.distance_km!.toLocaleString('es-UY')} km</span>
          </li>
        ))}
      </ol>
    </Card>
  )
}

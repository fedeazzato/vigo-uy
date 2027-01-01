// Geographic map for a single trip: origin, destination and any charging
// stops that resolve to real coordinates (see resolveTripMapPoints in
// src/lib/tripMap.ts). Opened as a modal from TripCard. See
// specs/trip-map.md.
import { useEffect, useMemo, useState } from 'react'
import { Marker, Popup, Polyline } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { useUserPrefs } from '../context/UserPrefsContext'
import { fetchChargingStations } from '../lib/communityData'
import { resolveTripMapPoints } from '../lib/tripMap'
import type { TripMapPoint } from '../lib/tripMap'
import { ROUTE_ATTRIBUTION, fetchRoute } from '../lib/osrmRouting'
import { geocodeCity } from '../lib/nominatimGeocoding'
import { dotIcon } from '../lib/mapMarkerIcon'
import MapModal from './MapModal'
import FittedMapContainer from './FittedMapContainer'
import SendToCarButton from './SendToCarButton'
import PointDot from './PointDot'
import { POINT_COLOR } from '../lib/pointKinds'
import { InlineIcon } from './InlineIcon'
import { fetchTripRoute, firstPoint, hiddenText, lastPoint } from '../lib/tripPublish'
import type { TripRoute } from '../lib/tripPublish'
import type { ChargingStation, TripLog } from '../types'
import styles from './TripMap.module.css'

interface TripMapProps {
  trip: TripLog
  open: boolean
  onClose: () => void
}

export default function TripMap({ trip, open, onClose }: TripMapProps) {
  const { effectiveTheme } = useUserPrefs()
  const [stations, setStations] = useState<ChargingStation[]>([])

  useEffect(() => {
    if (!open) return
    void fetchChargingStations().then(({ stations }) => setStations(stations))
  }, [open])

  // A trip published from the car brings its own route, already cut (specs/trip-publish.md): it is drawn as it is, its hidden ends get
  // no pin, and neither its towns nor its points are sent to the geocoder or the router. undefined = not known yet.
  const [ownRoute, setOwnRoute] = useState<TripRoute | null | undefined>(undefined)
  useEffect(() => {
    if (!open) return
    let cancelled = false
    void fetchTripRoute(trip.id).then((r) => {
      if (!cancelled) setOwnRoute(r)
    })
    return () => {
      cancelled = true
    }
  }, [open, trip.id])
  const drawn = ownRoute && ownRoute.lines.length > 0 ? ownRoute : null
  // The road between the stops is only worked out for the trips without a route of their own.
  const byRoad = open && ownRoute !== undefined && !drawn

  const resolved = useMemo(() => resolveTripMapPoints(trip, stations), [trip, stations])
  const { unresolvedStopCount, unresolvedOrigin, unresolvedDestination } = resolved
  const points = useMemo(() => {
    if (ownRoute === undefined) return []
    if (!drawn) return resolved.points
    const end = (
      type: 'origin' | 'destination',
      p: [number, number] | null,
      label: string
    ): TripMapPoint[] => (p ? [{ type, lat: p[0], lng: p[1], label }] : [])
    return [
      ...end('origin', firstPoint(drawn), trip.origin),
      ...resolved.points.filter((p) => p.type === 'charge'),
      ...end('destination', lastPoint(drawn), trip.destination),
    ]
  }, [ownRoute, drawn, resolved, trip.origin, trip.destination])

  // A place name outside the curated cityCoordinates.ts lookup (a
  // Uruguayan town the list missed, or a trip into Argentina/Brazil) gets
  // a live geocoding attempt instead of just being dropped. Best-effort:
  // any failure just leaves that endpoint without a pin, same as before.
  const [geocodedOrigin, setGeocodedOrigin] = useState<TripMapPoint | null>(null)
  const [geocodedDestination, setGeocodedDestination] = useState<TripMapPoint | null>(null)
  const [geocoding, setGeocoding] = useState(false)
  useEffect(() => {
    // Gated on `open`: TripMap stays mounted whenever its trip's detail is
    // expanded (not just while the map modal itself is visible), so
    // without this every expanded trip with an unresolved place would
    // fire a background geocoding request whether or not anyone ever
    // opens its map.
    if (!byRoad) return
    if (!unresolvedOrigin && !unresolvedDestination) return
    let cancelled = false
    setGeocoding(true)
    void Promise.all([
      unresolvedOrigin ? geocodeCity(unresolvedOrigin) : Promise.resolve(null),
      unresolvedDestination ? geocodeCity(unresolvedDestination) : Promise.resolve(null),
    ]).then(([originResult, destinationResult]) => {
      if (cancelled) return
      if (originResult && unresolvedOrigin) {
        setGeocodedOrigin({
          type: 'origin',
          lat: originResult.lat,
          lng: originResult.lng,
          label: unresolvedOrigin,
        })
      }
      if (destinationResult && unresolvedDestination) {
        setGeocodedDestination({
          type: 'destination',
          lat: destinationResult.lat,
          lng: destinationResult.lng,
          label: unresolvedDestination,
        })
      }
      setGeocoding(false)
    })
    return () => {
      cancelled = true
    }
  }, [byRoad, unresolvedOrigin, unresolvedDestination])

  // points never already has an origin/destination when geocodedOrigin/
  // geocodedDestination end up set -- resolveTripMapPoints only reports
  // unresolvedOrigin/unresolvedDestination when it *didn't* add one.
  const allPoints = useMemo(() => {
    const merged = [...points]
    if (geocodedOrigin) merged.unshift(geocodedOrigin)
    if (geocodedDestination) merged.push(geocodedDestination)
    return merged
  }, [points, geocodedOrigin, geocodedDestination])

  const positions = useMemo<[number, number][]>(() => allPoints.map((p) => [p.lat, p.lng]), [allPoints])

  // Straight lines between stops cut across the map regardless of roads;
  // OSRM gives the actual driving route. No line renders until either one
  // arrives -- drawing the straight line first and swapping it a moment
  // later reads as a glitch, not a placeholder. The straight line only
  // ever appears as a genuine fallback, once the request has actually
  // failed (see osrmRouting.ts).
  const [roadRoute, setRoadRoute] = useState<[number, number][] | null>(null)
  const [routeFailed, setRouteFailed] = useState(false)
  useEffect(() => {
    // Same reasoning as the geocoding effect: don't fire in the
    // background just because the trip's detail is expanded.
    if (!byRoad) return
    setRoadRoute(null)
    setRouteFailed(false)
    // Wait for geocoding to settle first -- otherwise a trip with an
    // unresolved endpoint would route on an incomplete point set, then
    // re-route again once that endpoint's pin arrives.
    if (geocoding) return
    if (positions.length < 2) return
    let cancelled = false
    void fetchRoute(positions).then((route) => {
      if (cancelled) return
      if (route) setRoadRoute(route)
      else setRouteFailed(true)
    })
    return () => {
      cancelled = true
    }
  }, [byRoad, positions, geocoding])

  const roadLine = roadRoute ?? (routeFailed ? positions : null)
  const routeLines = drawn ? drawn.lines : roadLine ? [roadLine] : []
  const framed = useMemo(() => (drawn ? drawn.lines.flat() : positions), [drawn, positions])
  const hidden = drawn && hiddenText(drawn)

  // While geocoding is still resolving a trip with nothing placed yet,
  // "couldn't find this" would be a lie told a moment too early -- say
  // what's actually happening instead.
  const emptyMessage =
    (geocoding || ownRoute === undefined) && positions.length === 0
      ? 'Buscando ubicaciones…'
      : 'No pudimos ubicar este viaje en el mapa todavía.'

  return (
    <MapModal open={open} onClose={onClose} title={trip.title} ariaLabel={`Mapa de ${trip.title}`}>
      <FittedMapContainer positions={framed} effectiveTheme={effectiveTheme} emptyMessage={emptyMessage}>
        {/* Stroke color comes from CSS (a theme token), not from Leaflet's
            color option, which only takes literal colors. */}
        {routeLines.map((line, i) => (
          <Polyline
            key={`l${i}`}
            positions={line}
            className={styles.routeLine}
            pathOptions={{ weight: 3 }}
            attribution={drawn ? undefined : ROUTE_ATTRIBUTION}
          />
        ))}
        {allPoints.map((p, i) => (
          <Marker key={i} position={[p.lat, p.lng]} icon={dotIcon(POINT_COLOR[p.type])}>
            <Popup>
              <PointDot kind={p.type} />
              {p.label}
              {p.type === 'charge' && p.durationMinutes != null && (
                <div>
                  <InlineIcon name="clock" size={14} />
                  {p.durationMinutes} min de carga
                </div>
              )}
              <SendToCarButton destination={{ lat: p.lat, lon: p.lng, label: p.label }} />
            </Popup>
          </Marker>
        ))}
      </FittedMapContainer>
      {hidden && <p className={styles.note}>{hidden}</p>}
      {unresolvedStopCount > 0 && !drawn && (
        <p className={styles.note}>
          {unresolvedStopCount} {unresolvedStopCount === 1 ? 'parada' : 'paradas'} sin ubicación registrada
        </p>
      )}
      {byRoad && !geocoding && unresolvedOrigin && !geocodedOrigin && (
        <p className={styles.note}>No encontramos "{unresolvedOrigin}" para ubicarlo en el mapa.</p>
      )}
      {byRoad && !geocoding && unresolvedDestination && !geocodedDestination && (
        <p className={styles.note}>No encontramos "{unresolvedDestination}" para ubicarlo en el mapa.</p>
      )}
    </MapModal>
  )
}

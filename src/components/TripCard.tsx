import { useState } from 'react'
import { Card, Badge, RatingStars, StatGrid } from './UI'
import { Icon } from './Icon'
import { LabelGlyph } from './LabelGlyph'
import ContentReactions from './ContentReactions'
import TripMap from './TripMap'
import { TripDrives, TripRouteInline } from './TripCarData'
import { carFigures, isCarTrip } from '../lib/tripPublish'
import { tripToStops } from '../lib/tripStops'
import { formatDate } from '../lib/format'
import type { Stop, StopType, TripLog } from '../types'
import styles from './TripCard.module.css'

// Same colors as the trip map markers (TripMap.tsx).
const STOP_TYPE_STYLES: Record<StopType, { dot: string; label: string }> = {
  origin: { dot: 'var(--chart-1)', label: 'Origen' },
  destination: { dot: 'var(--chart-2)', label: 'Destino' },
  charge: { dot: 'var(--accent)', label: 'Cargar aquí' },
  warning: { dot: 'var(--danger)', label: 'Cuidado' },
}

interface RouteMapProps {
  stops: Stop[]
}

// Vertical stop timeline shared by curated routes and community trips.
export function RouteMap({ stops }: RouteMapProps) {
  return (
    <div className={styles.routeMap}>
      {stops.map((stop, i) => {
        const s = STOP_TYPE_STYLES[stop.type]
        return (
          <div key={i} className={styles.routeStopGroup}>
            <div className={styles.routeStopRow}>
              {i > 0 && <div className={styles.routeLine} />}
              <div className={styles.routeDot} style={{ background: s.dot }} aria-hidden="true" />
            </div>
            <div className={styles.routeStopInfo}>
              <span className={styles.routeStopName}>{stop.name}</span>
              {stop.arrivalNote && <p className={styles.routeStopNote}>{stop.arrivalNote}</p>}
              {stop.type !== 'origin' && stop.type !== 'destination' && (
                <div className={styles.routeStopBadgeRow}>
                  <Badge color={stop.type === 'charge' ? 'amber' : 'red'}>{s.label}</Badge>
                  {stop.chargeDetail && <span className={styles.routeStopNote}>{stop.chargeDetail}</span>}
                </div>
              )}
              {stop.departureNote && <p className={styles.routeStopNote}>{stop.departureNote}</p>}
              {stop.note && <p className={styles.routeStopNote}>{stop.note}</p>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// Sum of the recorded charge costs, or null when no stop has one.
function tripChargeTotal(trip: TripLog): number | null {
  const costs = trip.charging_stops.map((cs) => cs.cost_uyu).filter((c): c is number => c != null)
  if (costs.length === 0) return null
  return costs.reduce((sum, c) => sum + c, 0)
}

interface TripDetailProps {
  trip: TripLog
}

// The expandable detail body — stop timeline, charge total and notes —
// without the Card wrapper or header, for embedding inside another card
// (Comunidad feed grid).
export function TripDetail({ trip }: TripDetailProps) {
  const [mapOpen, setMapOpen] = useState(false)
  const chargeTotal = tripChargeTotal(trip)
  const figures = carFigures(trip)
  return (
    <>
      {isCarTrip(trip) && <TripRouteInline trip={trip} />}
      {figures.length > 0 && (
        <div className={styles.figures}>
          <StatGrid stats={figures} />
        </div>
      )}
      <RouteMap stops={tripToStops(trip)} />

      <button type="button" className={styles.mapTrigger} onClick={() => setMapOpen(true)}>
        <Icon name="route" size={14} />
        Ver en mapa
      </button>
      <TripMap trip={trip} open={mapOpen} onClose={() => setMapOpen(false)} />

      <TripDrives trip={trip} />

      {chargeTotal != null && (
        <p className={styles.routeChargeTotal}>
          <LabelGlyph name="charge" size={14} />
          Total en cargas: ${chargeTotal.toLocaleString('es-UY', { maximumFractionDigits: 2 })}
        </p>
      )}

      {trip.notes && (
        <div className={styles.routeTips}>
          <p className={styles.routeTip}>
            <LabelGlyph name="tip" size={14} />
            {trip.notes}
          </p>
        </div>
      )}
    </>
  )
}

interface TripSummaryButtonProps {
  trip: TripLog
  expanded: boolean
  onToggle: () => void
}

// The collapsed one-line trip summary that expands in place to TripDetail,
// shared by the Comunidad feed and Mi actividad.
export function TripSummaryButton({ trip, expanded, onToggle }: TripSummaryButtonProps) {
  return (
    <button type="button" className={styles.summaryToggle} onClick={onToggle} aria-expanded={expanded}>
      <div className={styles.summaryTitle}>
        {trip.title}
        {trip.model && ` (${trip.model})`}
      </div>
      <div className={styles.summaryMeta}>
        {formatDate(trip.trip_date)} · {trip.origin} → {trip.destination}
        {trip.distance_km != null && ` · ${trip.distance_approx ? '≈ ' : ''}${trip.distance_km.toLocaleString('es-UY')} km`}
        {trip.rating != null && (
          <>
            {' · '}
            <RatingStars value={trip.rating} />
          </>
        )}
      </div>
      <span className={styles.summaryHint} aria-hidden="true">
        {expanded ? 'Ocultar detalle' : 'Ver detalle'}
        <Icon
          name="chevron"
          size={14}
          className={`${styles.summaryChevron} ${expanded ? styles.summaryChevronOpen : ''}`}
        />
      </span>
    </button>
  )
}

interface TripCardProps {
  trip: TripLog
  authorName?: string
}

// Full-detail community trip card: stop timeline with battery/charge data,
// total charge cost, notes and author. The one place a shared trip is shown
// with everything the author logged.
export default function TripCard({ trip, authorName }: TripCardProps) {
  return (
    <Card className={styles.routeCard}>
      <div className={styles.routeCardHeader}>
        <div>
          <div className={styles.routeTitle}>{trip.title}</div>
          <div className={styles.routeMeta}>
            {trip.distance_km != null && (
              <span className={styles.routeDistance}>
                <LabelGlyph name="distance" size={14} />
                {trip.distance_approx && '≈ '}
                {trip.distance_km.toLocaleString('es-UY')} km
              </span>
            )}
            {/* "Privado" only ever shows on the owner's Mi actividad view:
                community surfaces fetch public trips exclusively. */}
            <Badge color={trip.verified ? 'blue' : trip.is_public ? 'community' : 'gray'}>
              {trip.verified ? 'Oficial' : trip.is_public ? 'Comunidad' : 'Privado'}
            </Badge>
            {trip.model && <Badge color="blue">{trip.model}</Badge>}
            {trip.rating != null && (
              <span className={styles.routeDistance}>
                <RatingStars value={trip.rating} />
              </span>
            )}
          </div>
        </div>
      </div>

      <TripDetail trip={trip} />

      <p className={styles.routeStopNote}>
        {formatDate(trip.trip_date)}
        {authorName && ` · por ${authorName}`}
      </p>
      <ContentReactions content={{ kind: 'trip_log', id: trip.id }} />
    </Card>
  )
}

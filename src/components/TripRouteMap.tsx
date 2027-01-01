// A still map of a trip's published route, inside a card (specs/trip-publish.md): it does not move with the finger, so the page keeps
// scrolling; «Ver en mapa» opens the one that does. The publishing page also passes what only the owner sees.
import { useEffect } from 'react'
import { Circle, MapContainer, Marker, Polyline, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { BaseMap } from './BaseMap'
import PointDot from './PointDot'
import { useUserPrefs } from '../context/UserPrefsContext'
import { dotIcon } from '../lib/mapMarkerIcon'
import { POINT_COLOR } from '../lib/pointKinds'
import type { LatLng } from '../lib/tripPublish'
import styles from './TripRouteMap.module.css'

function Fit({ points }: { points: LatLng[] }) {
  const map = useMap()
  const key = points.map((p) => p.join(',')).join(';')
  useEffect(() => {
    if (points.length > 0) map.fitBounds(points, { padding: [24, 24], animate: false, maxZoom: 14 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}

interface TripRouteMapProps {
  lines: LatLng[][]
  /** The stations of its stops. */
  charges?: LatLng[]
  /** The ends that are not hidden. */
  start?: LatLng | null
  end?: LatLng | null
  /** Only for the owner: the whole route, and the areas where it is hidden. */
  own?: { lines: LatLng[][]; areas: { lat: number; lng: number; r: number }[] } | null
  /** What to frame; the whole route without it. */
  focus?: LatLng[]
  tall?: boolean
  label: string
}

export default function TripRouteMap({ lines, charges = [], start, end, own, focus, tall = false, label }: TripRouteMapProps) {
  const { effectiveTheme } = useUserPrefs()
  return (
    <>
      <div className={`${styles.map} ${tall ? styles.tall : ''}`} role="img" aria-label={label}>
        <MapContainer
          center={[-32.8, -56]}
          zoom={7}
          zoomControl={false}
          dragging={false}
          scrollWheelZoom={false}
          doubleClickZoom={false}
          touchZoom={false}
          boxZoom={false}
          keyboard={false}
        >
          <BaseMap theme={effectiveTheme} />
          <Fit points={focus ?? (own ? own.lines : lines).flat()} />
          {own?.areas.map((a, i) => (
            <Circle key={`a${i}`} center={[a.lat, a.lng]} radius={a.r * 1000} className={styles.area} pathOptions={{ weight: 1, fillOpacity: 0.18 }} />
          ))}
          {own?.lines.map((l, i) => <Polyline key={`o${i}`} positions={l} className={styles.hidden} pathOptions={{ weight: 4, dashArray: '3 8' }} />)}
          {/* A new key with the owner's view: what others see is drawn over the dashes. */}
          {lines.map((l, i) => <Polyline key={`${own ? 'o' : 'p'}l${i}`} positions={l} className={styles.line} pathOptions={{ weight: 4 }} />)}
          {start && <Marker position={start} icon={dotIcon(POINT_COLOR.origin)} interactive={false} />}
          {end && <Marker position={end} icon={dotIcon(POINT_COLOR.destination)} interactive={false} />}
          {charges.map((c, i) => <Marker key={`c${i}`} position={c} icon={dotIcon(POINT_COLOR.charge)} interactive={false} />)}
        </MapContainer>
      </div>
      <div className={styles.legend}>
        <span>
          <i className={styles.stroke} />
          {own ? 'Lo que ven todos' : 'Recorrido'}
        </span>
        {own && (
          <span>
            <i className={styles.dash} />
            Escondido: solo lo ves vos
          </span>
        )}
        {!own && charges.length > 0 && (
          <span>
            <PointDot kind="charge" />
          </span>
        )}
      </div>
    </>
  )
}

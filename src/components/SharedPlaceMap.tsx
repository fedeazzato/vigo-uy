// The small map of «Enviar al auto» from a shared link (specs/car-navigate-b2.md R6): the site's own map (OpenFreeMap through
// FittedMapContainer) with one accent dot. Lazy-loaded by SharedPlacePage so Leaflet / MapLibre load only when a place was found.
import { Marker } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { useUserPrefs } from '../context/UserPrefsContext'
import { dotIcon } from '../lib/mapMarkerIcon'
import FittedMapContainer from './FittedMapContainer'

const pinIcon = dotIcon('var(--accent)', 20)

export default function SharedPlaceMap({ lat, lon }: { lat: number; lon: number }) {
  const { effectiveTheme } = useUserPrefs()
  return (
    <FittedMapContainer positions={[[lat, lon]]} effectiveTheme={effectiveTheme} emptyMessage="">
      <Marker position={[lat, lon]} icon={pinIcon} />
    </FittedMapContainer>
  )
}

// B2 "Enviar al auto" (specs/car-navigate-b2.md R5, R6): any place or address. Mi Vigo card for members with a linked car: search
// (OpenStreetMap Nominatim, as the trip map's geocoding) or paste a Google Maps / Waze / Apple Maps link or coordinates (the shared-link
// resolver, src/lib/placeLinkExpand.ts: the fallback without the installed app, also on an iPhone or a PC), pick a result, send
// it with the shared SendToCarButton.
import { useState, type FormEvent } from 'react'
import type { FoundPlace } from '../lib/nominatimGeocoding'
import { resolvePlace } from '../lib/placeLinkExpand'
import { canControl } from '../lib/carRole'
import { useCarLink } from '../context/CarLinkContext'
import { Card, CardTitle } from './UI'
import SendToCarButton from './SendToCarButton'
import styles from './SendToCarButton.module.css'
import formStyles from '../styles/formControls.module.css'

// An iPhone does not offer a web app in its share sheet, so there the link is pasted.
export const SHARE_HINT =
  'En Android también podés compartir un lugar desde Google Maps o Waze a Vigo Wiki (con la app instalada). En iPhone, copiá el enlace del lugar y pegalo acá.'

export default function SendPlaceCard() {
  // A view-only member gets no destination form (the server refuses their orders, 0070); an unknown role keeps it.
  const { hasCar: linked, role } = useCarLink()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FoundPlace[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [picked, setPicked] = useState<FoundPlace | null>(null)

  if (!linked || !canControl(role)) return null

  const search = async (e: FormEvent) => {
    e.preventDefault()
    setSearching(true)
    setPicked(null)
    const r = await resolvePlace(query)
    if (r.kind === 'found') {
      setResults(null)
      setPicked(r.place)
    } else {
      setResults(r.kind === 'choose' ? r.places : [])
    }
    setSearching(false)
  }

  return (
    <Card>
      <CardTitle icon="route">Enviar un destino al auto</CardTitle>
      <p className={styles.note}>
        Buscá un lugar o una dirección, o pegá un enlace de Google Maps, Waze o Apple Maps, y mandalo a Waze en el auto.
        También podés enviar estaciones de carga desde su mapa y paradas desde el mapa de un viaje.
      </p>
      <p className={styles.note}>{SHARE_HINT}</p>
      <form onSubmit={search} className={styles.row} style={{ marginTop: 8 }}>
        <input
          type="search"
          className={formStyles.input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Lugar, dirección o enlace"
          aria-label="Lugar, dirección o enlace"
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="submit" className={styles.send} disabled={searching || query.trim().length < 3}>
          {searching ? 'Buscando…' : 'Buscar'}
        </button>
      </form>
      {results && results.length === 0 && <p className={styles.note}>No encontramos ese lugar.</p>}
      {results && results.length > 0 && !picked && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
          {results.map((r) => (
            <li key={`${r.lat},${r.lon}`}>
              <button
                type="button"
                className={styles.button}
                onClick={() => setPicked(r)}
                style={{ margin: '4px 0' }}
              >
                {r.detail}
              </button>
            </li>
          ))}
        </ul>
      )}
      {picked && (
        <>
          <p className={styles.dest} style={{ marginTop: 8 }}>
            {picked.detail}
          </p>
          <SendToCarButton key={`${picked.lat},${picked.lon}`} destination={picked} enabled />
        </>
      )}
    </Card>
  )
}

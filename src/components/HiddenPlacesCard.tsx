// «Lugares escondidos» (Mi Vigo › Datos, specs/trip-publish.md H5): the places the family hides in the trips it publishes. Only the
// family reads them. One can be forgotten when no published trip uses it. Shown only when there is one.
import { useEffect, useState } from 'react'
import { Alert, Card, CardTitle } from './UI'
import { confirmDialog } from '../lib/confirmDialog'
import { fetchHiddenPlaces, forgetHiddenPlace, proposeTown } from '../lib/tripPublish'
import type { HiddenPlace } from '../lib/tripPublish'
import styles from './HiddenPlacesCard.module.css'

export default function HiddenPlacesCard() {
  const [places, setPlaces] = useState<HiddenPlace[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchHiddenPlaces().then((p) => {
      if (!cancelled) setPlaces(p)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!places || places.length === 0) return null

  async function forget(p: HiddenPlace) {
    if (!(await confirmDialog('¿Olvidar este lugar? Tus próximos viajes desde ahí te van a preguntar de nuevo.', { confirmLabel: 'Olvidar' }))) return
    const ok = await forgetHiddenPlace(p.id)
    setError(!ok)
    if (ok) setPlaces((prev) => (prev ?? []).filter((x) => x.id !== p.id))
  }

  return (
    <Card>
      <CardTitle icon="guest">Lugares escondidos</CardTitle>
      <p className={styles.text}>Lo que escondés en los viajes que publicás. Solo lo ve tu familia, y vale para todos los viajes que pasen por ahí.</p>
      {error && <Alert type="danger">No pudimos olvidar el lugar. Probá de nuevo.</Alert>}
      <ul className={styles.list}>
        {places.map((p) => (
          <li key={p.id}>
            <span>
              {proposeTown([p.lat, p.lng], false) || 'Un lugar fuera de los pueblos que conocemos'}
              <small>
                Al menos {p.km} km alrededor · {p.trips === 0 ? 'en ningún viaje publicado' : p.trips === 1 ? 'en 1 viaje' : `en ${p.trips} viajes`}
              </small>
            </span>
            {p.trips === 0 && (
              <button type="button" className={styles.link} onClick={() => void forget(p)}>
                Olvidar
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

// «Enviar al auto» from a shared link (#/enviar, issue #256, specs/car-navigate-b2.md R6). Google Maps / Waze «Compartir» → the
// installed app → src/main.tsx keeps the shared fields in sessionStorage → this page: it finds the place (src/lib/placeLink.ts; a
// short link through the Edge Function `place-link`; words through the Nominatim search), shows it on a small map and sends it with
// the existing SendToCarButton (its confirmation, notices and «Destino enviado» unchanged). Public on purpose: a signed-out owner
// is told why, signs in and comes back here (the share waits in sessionStorage). Without a share it is a plain search.
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Alert, Card, Skeleton } from '../components/UI'
import SendToCarButton from '../components/SendToCarButton'
import { useAuth } from '../context/AuthContext'
import { fetchCarLink, type CarLink } from '../lib/carNavigate'
import { canControl, fetchMyCarRoleCached, VIEW_ONLY_NOTICE, type CarRole } from '../lib/carRole'
import { CONTROLS_PATH } from '../lib/hubSummary'
import type { FoundPlace } from '../lib/nominatimGeocoding'
import { sharedText } from '../lib/placeLink'
import { resolvePlace, type ResolvedPlace } from '../lib/placeLinkExpand'
import { clearShared, readShared, SHARED_PATH, SHARED_PLACE_TEXTS as TEXTS } from '../lib/sharedPlace'
import sendStyles from '../components/SendToCarButton.module.css'
import formStyles from '../styles/formControls.module.css'
import styles from './SharedPlacePage.module.css'

const SharedPlaceMap = lazy(() => import('../components/SharedPlaceMap'))


type State = { kind: 'idle' } | { kind: 'resolving' } | ResolvedPlace

export default function SharedPlacePage() {
  const { status } = useAuth()
  const signedIn = status === 'signedIn'
  // What was shared (read once; it stays stored until the destination is sent, so a sign-in does not lose it).
  const [shared] = useState(() => {
    const f = readShared()
    return f ? sharedText(f) : ''
  })
  const [link, setLink] = useState<CarLink | null>(null)
  const [role, setRole] = useState<CarRole | null>(null)
  const [state, setState] = useState<State>(shared ? { kind: 'resolving' } : { kind: 'idle' })
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!signedIn) return
    let alive = true
    void fetchCarLink().then((l) => alive && setLink(l))
    void fetchMyCarRoleCached().then((r) => alive && setRole(r))
    return () => {
      alive = false
    }
  }, [signedIn])

  const ready = signedIn && link?.hasCar === true && canControl(role)

  // The share is resolved only for someone who can send it (a short link needs a session anyway).
  useEffect(() => {
    if (!ready || !shared) return
    let alive = true
    void resolvePlace(shared).then((r) => {
      if (!alive) return
      setState(r)
      if (r.kind === 'none') setQuery(r.query)
    })
    return () => {
      alive = false
    }
  }, [ready, shared])

  const search = async (e: FormEvent) => {
    e.preventDefault()
    setState({ kind: 'resolving' })
    const r = await resolvePlace(query)
    setState(r)
  }

  const header = <AreaHeader title="Enviar al auto" icon="route" backTo={CONTROLS_PATH} backLabel="Controles" />

  if (status === 'loading' || (signedIn && link === null)) {
    return (
      <>
        {header}
        <Skeleton lines={3} />
      </>
    )
  }

  if (!signedIn) {
    return (
      <>
        {header}
        <Card>
          <p className={styles.text}>{TEXTS.signedOut}</p>
          <Link to="/login" state={{ from: SHARED_PATH }} className={styles.action}>
            Iniciar sesión
          </Link>
        </Card>
      </>
    )
  }

  if (!link?.hasCar) {
    return (
      <>
        {header}
        <Card>
          <p className={styles.text}>{TEXTS.noCar}</p>
          <Link to="/mi-vigo/vincular" className={styles.action}>
            Vincular tu auto
          </Link>
        </Card>
      </>
    )
  }

  if (!canControl(role)) {
    return (
      <>
        {header}
        <Alert type="info">{VIEW_ONLY_NOTICE}</Alert>
      </>
    )
  }

  const pick = (place: FoundPlace) => setState({ kind: 'found', place })

  return (
    <>
      {header}
      {state.kind === 'resolving' && (
        <Card>
          <p className={styles.text} role="status">
            {TEXTS.resolving}
          </p>
        </Card>
      )}
      {state.kind === 'found' && (
        <Card>
          <div className={styles.map}>
            <Suspense fallback={<Skeleton lines={4} label="Cargando el mapa…" />}>
              <SharedPlaceMap lat={state.place.lat} lon={state.place.lon} />
            </Suspense>
          </div>
          <p className={sendStyles.dest}>{state.place.detail}</p>
          <SendToCarButton key={`${state.place.lat},${state.place.lon}`} destination={state.place} onSent={() => clearShared()} />
        </Card>
      )}
      {state.kind === 'choose' && (
        <Card>
          <p className={styles.text}>{TEXTS.choose}</p>
          <ul className={styles.list}>
            {state.places.map((r) => (
              <li key={`${r.lat},${r.lon}`}>
                <button type="button" className={styles.choice} onClick={() => pick(r)}>
                  {r.detail}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {state.kind !== 'resolving' && (
        <Card>
          {state.kind === 'none' && (
            <>
              <p className={styles.text}>{TEXTS.notRecognized}</p>
              <p className={sendStyles.note}>{TEXTS.notRecognizedHint}</p>
            </>
          )}
          {state.kind === 'idle' && <p className={sendStyles.note}>{TEXTS.empty}</p>}
          <form onSubmit={search} className={`${sendStyles.row} ${styles.form}`}>
            <input
              type="search"
              className={`${formStyles.input} ${styles.input}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Lugar, dirección o enlace de Google Maps / Waze"
              aria-label="Lugar, dirección o enlace"
            />
            <button type="submit" className={sendStyles.send} disabled={query.trim().length < 3}>
              Buscar
            </button>
          </form>
        </Card>
      )}
    </>
  )
}

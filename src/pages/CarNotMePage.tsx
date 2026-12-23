import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Alert, Card, CardTitle, Skeleton } from '../components/UI'
import { disconnectedPath, formatMoment, reportDisconnect, useDisconnect, type ReportResult } from '../lib/carDisconnect'
import { directionsUrl, fetchCarLocation, type CarLocationPoint } from '../lib/carLocation'
import styles from './SellCar.module.css'
import mapStyles from '../components/CarLocationCard.module.css'

const CarLocationMap = lazy(() => import('../components/CarLocationMap'))

// «No fui yo» (mock-up 06, third frame): what WikiVigo can and cannot do. The last location is the family's own, sent before the disconnect,
// and only the administrator and members with control get it (get_car_location). Telling the team changes nothing on the car or an account.
export default function CarNotMePage() {
  const [params] = useSearchParams()
  const id = params.get('pantalla')
  const state = useDisconnect(id)
  // With a screen connected, get_car_location answers for that one: this page only shows where the disconnected one was last.
  const showLocation = state.kind === 'found' && !state.connected
  const [last, setLast] = useState<CarLocationPoint | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ReportResult | null>(null)

  useEffect(() => {
    if (!showLocation) return
    let cancelled = false
    void fetchCarLocation().then((l) => {
      if (!cancelled) setLast(l?.allowed ? l.last : null)
    })
    return () => {
      cancelled = true
    }
  }, [showLocation])

  async function report() {
    if (!id) return
    setBusy(true)
    setResult(null)
    const r = await reportDisconnect(id)
    setBusy(false)
    setResult(r)
  }

  return (
    <div className={styles.page}>
      <AreaHeader backTo={disconnectedPath(id)} backLabel="Tu auto se desconectó" icon="warning" title="No reconocés la desconexión" />
      {state.kind === 'error' && <Alert type="danger">{state.message}</Alert>}
      {state.kind === 'missing' && (
        <Alert type="info">Este aviso es de una pantalla que ya no está en tu familia. No tenés que hacer nada.</Alert>
      )}
      {state.kind === 'loading' && (
        <Card>
          <Skeleton lines={3} />
        </Card>
      )}
      {state.kind === 'found' && (
        <>
          <Card>
            <CardTitle icon="shield">Si te robaron el auto</CardTitle>
            <p className={styles.text}>Hacé la denuncia policial. WikiVigo no puede ubicar, bloquear ni apagar el auto.</p>
            {showLocation && last && (
              <>
                <Suspense fallback={<div className={mapStyles.mapLoading}>Cargando el mapa…</div>}>
                  <CarLocationMap last={last} spots={[]} selected={null} onSelect={() => undefined} />
                </Suspense>
                <p className={mapStyles.actions}>
                  <a href={directionsUrl(last)} target="_blank" rel="noopener noreferrer" className={mapStyles.link}>
                    Cómo llegar
                  </a>
                </p>
                <p className={styles.note}>
                  Última ubicación que mandó: {formatMoment(last.observedAt)}, antes de desconectarse. La ves hasta 7 días después de la
                  desconexión.
                </p>
              </>
            )}
          </Card>
          <Card>
            <CardTitle icon="community">Si fue alguien de tu familia</CardTitle>
            <p className={styles.text}>Conectá la pantalla de nuevo con el código que muestra el auto.</p>
            <div className={styles.actions}>
              <Link to="/mi-vigo/vincular" className={styles.secondary}>
                Conectar la pantalla
              </Link>
            </div>
          </Card>
          <Card>
            <CardTitle icon="chat">Avisarnos</CardTitle>
            <p className={styles.text}>
              El equipo de WikiVigo recibe tu nombre y que no reconocés la desconexión. No cambia nada en el auto ni en tu cuenta.
            </p>
            {result && !result.ok && <Alert type="danger">{result.message}</Alert>}
            {result?.ok ? (
              <Alert type="success">Listo, el equipo de WikiVigo ya está avisado.</Alert>
            ) : (
              <div className={styles.actions}>
                <button type="button" className={styles.secondary} onClick={() => void report()} disabled={busy}>
                  {busy ? 'Avisando…' : 'Avisarle al equipo de WikiVigo'}
                </button>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  )
}

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import LicenseReturned from '../components/LicenseReturned'
import { Alert, Card, Skeleton } from '../components/UI'
import { formatMoment, notMePath, useDisconnect } from '../lib/carDisconnect'
import { SELL_REVIEW_PATH } from '../lib/carRelease'
import { fetchLicenseNotice } from '../lib/carLicense'
import styles from './SellCar.module.css'

// «Tu auto se desconectó» (mock-up 06, second frame): what happened, «Lo vendí o lo entregué» (what is left of «Liberar el auto») and
// «No fui yo». It never says who did it, nor whether the car is connected to another account.
// The holder of the car's license also reads that it came back, and may leave it on the car (specs/licenses.md, issue #270).
export default function CarDisconnectedPage() {
  const [params] = useSearchParams()
  const id = params.get('pantalla')
  const state = useDisconnect(id)
  const [license, setLicense] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    void fetchLicenseNotice({ device: id }).then((n) => !cancelled && setLicense(n?.state === 'returned' ? n.license : null))
    return () => {
      cancelled = true
    }
  }, [id])

  return (
    <div className={styles.page}>
      <AreaHeader backTo="/notificaciones" backLabel="Notificaciones" icon="screen" title="Tu auto se desconectó" />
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
          {state.connected && (
            <Alert type="success">Tu Vigo tiene una pantalla conectada. Si fue alguien de tu familia, no tenés que hacer nada.</Alert>
          )}
          <Card>
            <p className={styles.text}>
              La pantalla «{state.name}» se desconectó <strong>desde el propio auto</strong> el {formatMoment(state.at)}.
            </p>
            <p className={styles.text}>
              Desde entonces no recibe órdenes de tu familia ni te manda datos. No sabemos quién lo hizo, y si el auto se conecta a otra
              cuenta no mostramos a cuál.
            </p>
            <div className={styles.actions}>
              {!state.connected && (
                <Link to={`${SELL_REVIEW_PATH}?entrega=sin`} className={styles.primary}>
                  Lo vendí o lo entregué
                </Link>
              )}
              <Link to={notMePath(id)} className={styles.secondary}>
                No fui yo
              </Link>
            </div>
          </Card>
          {license && <LicenseReturned license={license} />}
        </>
      )}
    </div>
  )
}

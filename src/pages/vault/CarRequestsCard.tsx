import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle } from '../../components/UI'
import { fetchCarConfirms, rejectCarConfirm } from '../../lib/vault/vaultApi'
import type { VaultCarConfirmRow } from '../../types'
import styles from '../VaultPage.module.css'
import { Feedback } from './Feedback'
import { useFeedback } from './shared'

// ── Un pedido del auto (specs/vault-find-key.md R3) ─────────────────────────

/** A screen that waits for the owner's confirmation, at the top of the page: its code expires in minutes. */
export function CarRequestsCard() {
  const [requests, setRequests] = useState<VaultCarConfirmRow[]>([])
  const fb = useFeedback()

  // Nothing is said when the list cannot be read (as before 0093): the card only speaks of a request that is there.
  const load = useCallback(async () => {
    const r = await fetchCarConfirms()
    setRequests(r.requests)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function reject(request: VaultCarConfirmRow) {
    fb.reset()
    const r = await rejectCarConfirm(request.id)
    if (r.error) fb.setError(r.error)
    else fb.setMessage('Pedido rechazado: no se envió nada. Si no reconocés esa pantalla, desconectala en Mi Vigo.')
    await load()
  }

  if (requests.length === 0 && !fb.error && !fb.message) return null
  return (
    <Card>
      <CardTitle icon="screen">Tu auto espera tu confirmación</CardTitle>
      <Feedback error={fb.error} message={fb.message} />
      {requests.map((r) => (
        <div key={r.id} className={styles.revealed}>
          <p className={styles.text}>
            {r.car_devices ? `La pantalla «${r.car_devices.name}»` : 'El auto'} pide que confirmes tu Bóveda antes
            de enviarle una clave de privacidad. Escaneá el código que muestra, o escribilo acá.
          </p>
          <div className={styles.actions}>
            <Link to="/mi-vigo/boveda/auto" className={styles.primaryLink}>
              Escribir el código
            </Link>
            <button type="button" className={styles.secondaryBtn} onClick={() => void reject(r)}>
              No fui yo
            </button>
          </div>
        </div>
      ))}
    </Card>
  )
}

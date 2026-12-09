import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle } from '../../components/UI'
import { VAULT_RESTORE_ENABLED } from '../../lib/vault/restoreFlag'
import { fetchCarRestores, rejectCarRestore } from '../../lib/vault/vaultApi'
import type { VaultCarRestoreRow } from '../../types'
import styles from '../VaultPage.module.css'
import { Feedback } from './Feedback'
import { useFeedback } from './shared'

// ── Tu auto pide la clave (specs/vault-restore.md R5) ───────────────────────

/**
 * A screen that waits for the saved key, at the top of the page: its code expires in minutes. The owner scans the code on the
 * screen, or comes here and writes it (the page that answers is `/mi-vigo/boveda/auto`). With the feature off nothing is read.
 */
export function CarRestoreCard() {
  const [requests, setRequests] = useState<VaultCarRestoreRow[]>([])
  const fb = useFeedback()

  // Nothing is said when the list cannot be read (as before 0098): the card only speaks of a request that is there.
  const load = useCallback(async () => {
    if (!VAULT_RESTORE_ENABLED) return
    const r = await fetchCarRestores()
    setRequests(r.requests)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function reject(request: VaultCarRestoreRow) {
    fb.reset()
    const r = await rejectCarRestore(request.id)
    if (r.error) fb.setError(r.error)
    else fb.setMessage('Pedido rechazado: no se envió nada. Si no reconocés esa pantalla, desconectala en Mi Vigo.')
    await load()
  }

  if (requests.length === 0 && !fb.error && !fb.message) return null
  return (
    <Card>
      <CardTitle icon="screen">Tu auto pide la clave</CardTitle>
      <Feedback error={fb.error} message={fb.message} />
      {requests.map((r) => (
        <div key={r.id} className={styles.revealed}>
          <p className={styles.text}>
            {r.car_devices ? `La pantalla «${r.car_devices.name}»` : 'El auto'} pide la clave de privacidad de tu dashcam.
            Escaneá el código que muestra, o escribilo acá. Seguí solo si estás frente a esa pantalla.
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

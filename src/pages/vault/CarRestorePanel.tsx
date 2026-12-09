import { useState } from 'react'
import { Alert } from '../../components/UI'
import { formatTimestampDate } from '../../lib/carLink'
import { answerCarRestore, type RestoreResult, type TickedSending } from '../../lib/vault/vault'
import { rejectCarRestore } from '../../lib/vault/vaultApi'
import type { VaultCarRestoreRow, VaultInboxRow, VaultItemRow, VaultKeyRow } from '../../types'
import styles from '../VaultPage.module.css'
import { timeOfDay } from './shared'

// «La pantalla pide la clave de tu dashcam» (specs/vault-restore.md R5): the screen that was reset shows a code; the owner, in
// front of it, sends it the saved keys. The page opens here when the code in the address (or typed) is the tag of a pending
// restore request of the owner's account.

export type RestoreOutcome = { kind: 'sent'; result: RestoreResult } | { kind: 'rejected' }

export function CarRestorePanel({
  user,
  keys,
  privateItem,
  savedCount,
  waiting,
  request,
  code,
  prfUsable,
  onOutcome,
  onError,
}: {
  user: { id: string; name: string }
  keys: VaultKeyRow[]
  privateItem: VaultItemRow | null
  /** How many Dashcam keys the Bóveda holds. */
  savedCount: number
  /** What the car sent and nobody saved yet, openable with the published inbox key. */
  waiting: VaultInboxRow[]
  request: VaultCarRestoreRow
  code: string
  /** False when this browser cannot use the Bóveda's passkey: nothing can be opened. */
  prfUsable: boolean
  onOutcome: (outcome: RestoreOutcome) => void
  onError: (message: string | null) => void
}) {
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const name = request.car_devices?.name
  const screenText = name ? `La pantalla «${name}»` : 'El auto'
  const sendable = savedCount + ticked.size
  const hasKeys = keys.length > 0

  function toggle(id: string, on: boolean) {
    setTicked((previous) => {
      const next = new Set(previous)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function send() {
    const chosen: TickedSending[] = waiting
      .filter((row) => ticked.has(row.id))
      // The sending of the screen that is asking goes last (R2): it is only a name match, and it only changes the order.
      .map((row) => ({ row, fromRequestingScreen: !!name && row.car_devices?.name === name }))
    onError(null)
    setBusy(true)
    const result = await answerCarRestore(user, keys, privateItem, request, code, chosen)
    setBusy(false)
    if (result.error) onError(result.error)
    else onOutcome({ kind: 'sent', result })
  }

  async function reject() {
    onError(null)
    setBusy(true)
    const result = await rejectCarRestore(request.id)
    setBusy(false)
    if (result.error) onError(result.error)
    else onOutcome({ kind: 'rejected' })
  }

  return (
    <>
      <p className={styles.text}>
        <strong>{screenText}</strong> pide la clave de privacidad de tu dashcam.
      </p>
      {hasKeys ? (
        <p className={styles.status}>
          {savedCount === 0
            ? 'No hay claves guardadas en tu Bóveda.'
            : savedCount === 1
              ? 'Tenés 1 clave guardada en tu Bóveda.'
              : `Tenés ${savedCount} claves guardadas en tu Bóveda.`}
        </p>
      ) : (
        <Alert type="warning">Primero activá la Bóveda con una llave de la Bóveda y guardá la clave.</Alert>
      )}
      {waiting.map((row) => (
        <label key={row.id} className={styles.tick}>
          <input
            type="checkbox"
            checked={ticked.has(row.id)}
            disabled={busy}
            onChange={(e) => toggle(row.id, e.target.checked)}
          />
          <span>
            Guardar y enviar también la que envió {row.car_devices ? `«${row.car_devices.name}»` : 'el auto'} el{' '}
            {formatTimestampDate(row.created_at)} a las {timeOfDay(row.created_at)}
          </span>
        </label>
      ))}
      <p className={styles.text}>
        Seguí solo si estás frente a esa pantalla y vos tocaste «Traer» en el auto. La clave viaja cifrada: solo esa
        pantalla, con el código que muestra, la puede abrir.
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primaryBtn}
          onClick={() => void send()}
          disabled={busy || !hasKeys || !prfUsable || sendable === 0}
        >
          Enviar a mi auto
        </button>
        <button type="button" className={styles.secondaryBtn} onClick={() => void reject()} disabled={busy}>
          No fui yo
        </button>
      </div>
    </>
  )
}

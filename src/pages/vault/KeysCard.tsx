import { useState } from 'react'
import { Card, CardTitle, Alert } from '../../components/UI'
import { VAULT_INBOX_ENABLED } from '../../lib/vault/inboxFlag'
import { PRF_UNSUPPORTED_MESSAGE } from '../../lib/vault/webauthn'
import { MAX_LABEL_LENGTH, deleteStoredItems, enrolPasskey, guessDeviceLabel, removePasskey } from '../../lib/vault/vault'
import { formatTimestampDate } from '../../lib/carLink'
import { VAULT_KEY } from '../../lib/credentials'
import type { VaultKeyRow } from '../../types'
import styles from '../VaultPage.module.css'
import formStyles from '../../styles/formControls.module.css'
import { confirmDialog } from '../../lib/confirmDialog'
import { Feedback } from './Feedback'
import { useFeedback, type Shared } from './shared'

// ── Llaves de la Bóveda ─────────────────────────────────────────────────────────

export function KeysCard({ shared }: { shared: Shared }) {
  const { keys, items } = shared
  const [label, setLabel] = useState(() => guessDeviceLabel())
  const fb = useFeedback()
  const orphan = keys.length === 0 && items.length > 0

  async function enrol() {
    fb.reset()
    shared.setBusy(true)
    const result = await enrolPasskey(shared.user, label, keys)
    shared.setBusy(false)
    if (result.error) {
      fb.setError(result.error)
      if (result.error === PRF_UNSUPPORTED_MESSAGE) shared.markUnsupported()
      return
    }
    fb.setMessage(
      keys.length === 0
        ? '¡Listo! La Bóveda quedó activada con esta llave.'
        : 'Llave agregada: desde ahora también abre la Bóveda.'
    )
    await shared.reload()
  }

  async function remove(key: VaultKeyRow) {
    const last = keys.length === 1
    const question = last
      ? `¿Quitar «${key.label}», tu única llave? Sin llaves nadie puede abrir la Bóveda, así que también se borra lo guardado (todas las claves de privacidad y la clave de respaldo).${
          VAULT_INBOX_ENABLED
            ? ' Lo que el auto envió y no guardaste tampoco se va a poder abrir, y ningún auto podrá mandarte claves de privacidad hasta que vuelvas a activar «Recibir la clave desde el auto».'
            : ''
        } La clave de privacidad que usa hoy el auto sigue en él; las anteriores, solo donde las hayas anotado.`
      : `¿Quitar «${key.label}»? Ese dispositivo ya no va a poder abrir la Bóveda; tus otras llaves siguen funcionando.`
    if (!(await confirmDialog(question))) return
    fb.reset()
    shared.setBusy(true)
    const result = await removePasskey(key, keys, items)
    shared.setBusy(false)
    if (result.error) {
      fb.setError(result.error)
      return
    }
    fb.setMessage(`«${key.label}» se quitó de la Bóveda.`)
    await shared.reload()
  }

  async function wipe() {
    if (!(await confirmDialog('¿Borrar lo guardado? Sin una llave no se puede abrir y no hay forma de recuperarlo.')))
      return
    fb.reset()
    shared.setBusy(true)
    const result = await deleteStoredItems(items)
    shared.setBusy(false)
    if (result.error) {
      fb.setError(result.error)
      return
    }
    fb.setMessage('Se borró lo guardado. Ya podés activar la Bóveda de nuevo.')
    await shared.reload()
  }

  return (
    <Card>
      <CardTitle icon={VAULT_KEY.icon}>{VAULT_KEY.listTitle}</CardTitle>
      <Feedback error={fb.error} message={fb.message} />

      {orphan ? (
        <>
          <Alert type="danger">
            Hay datos guardados en la Bóveda pero ninguna llave que los abra (se quitaron todas). No se pueden
            recuperar: borralos para empezar de nuevo. La clave de privacidad que usa hoy el auto sigue en él.
          </Alert>
          <button
            type="button"
            className={styles.dangerBtn}
            onClick={() => void wipe()}
            disabled={shared.busy}
          >
            Borrar lo guardado
          </button>
        </>
      ) : keys.length === 0 ? (
        <p className={styles.text}>
          La Bóveda se abre con una <strong>llave de la Bóveda</strong>: la huella, el rostro o el bloqueo de
          pantalla de tu teléfono. No hay contraseña que recordar.
        </p>
      ) : (
        <ul className={styles.keyList} aria-label={VAULT_KEY.listTitle}>
          {keys.map((k) => (
            <li key={k.credential_id} className={styles.keyRow}>
              <span className={styles.keyInfo}>
                <span className={styles.keyName}>{k.label}</span>
                <span className={styles.meta}>Agregada el {formatTimestampDate(k.created_at)}</span>
              </span>
              <button
                type="button"
                className={styles.dangerBtn}
                onClick={() => void remove(k)}
                disabled={shared.busy}
                aria-label={`Quitar ${k.label}`}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}

      {!orphan && <p className={styles.hint}>{VAULT_KEY.notTheSame}</p>}

      {keys.length === 1 && (
        <Alert type="info">
          Tenés una sola llave. Agregá otra en otro dispositivo (otro teléfono, una tablet o una llave de
          seguridad): si perdés este, es la única forma de volver a abrir la Bóveda.
        </Alert>
      )}

      {!orphan && shared.prfUsable && (
        <div className={styles.enrol}>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="vault-key-label">
              Nombre de este dispositivo
            </label>
            <input
              id="vault-key-label"
              type="text"
              className={formStyles.input}
              value={label}
              maxLength={MAX_LABEL_LENGTH}
              onChange={(e) => setLabel(e.target.value)}
              autoComplete="off"
            />
            <span className={formStyles.hint}>
              Así lo vas a ver en esta lista. No pongas datos personales.
            </span>
          </div>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => void enrol()}
            disabled={shared.busy}
          >
            {keys.length === 0 ? 'Activar con huella o rostro' : 'Agregar otro dispositivo'}
          </button>
          {keys.length > 0 && (
            <p className={formStyles.hint}>
              Para sumar otro teléfono, abrí WikiVigo en ese teléfono con tu cuenta y tocá «Agregar otro
              dispositivo»: primero confirmás con una llave que ya funciona (si está en otro teléfono, el
              navegador muestra un QR para usarla) y después se crea la nueva.
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

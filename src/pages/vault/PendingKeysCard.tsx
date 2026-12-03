import { Card, CardTitle, Alert } from '../../components/UI'
import { deleteInboxKey, deleteInboxRow } from '../../lib/vault/vaultApi'
import { MAX_WAITING_SENDINGS } from '../../lib/vault/limits'
import { importInbox } from '../../lib/vault/vault'
import { formatTimestampDate } from '../../lib/carLink'
import type { VaultInboxRow } from '../../types'
import styles from '../VaultPage.module.css'
import { confirmDialog } from '../../lib/confirmDialog'
import { Feedback } from './Feedback'
import { savedKeyMessage, timeOfDay, type Shared, type useFeedback } from './shared'
import { hasPendingKeys, type useCarInbox } from './useCarInbox'

type Feedbacks = ReturnType<typeof useFeedback>
type CarInbox = ReturnType<typeof useCarInbox>

/**
 * What the car sent and the owner has not saved yet, and the stranded notice (#39): on top of the Bóveda and of the car way
 * (specs/vault-add-key-flow.md 3.3). The sending rows, the stranded warning and the 6-waiting warning are moved from the former
 * «Recibir la clave desde el auto» card with their texts; the owner's feedback (`fb`) belongs to the screen, so a message
 * survives the card that closes when the last sending is saved.
 */
export function PendingKeysCard({
  shared,
  carInbox,
  fb,
  onSaved,
}: {
  shared: Shared
  carInbox: CarInbox
  fb: Feedbacks
  /** Called after a sending was saved with no error (the car way offers «Ir a las claves»). */
  onSaved?: () => void
}) {
  const { inbox, load, privateItem, waiting, stranded } = carInbox
  const canUse = shared.prfUsable && shared.keys.length > 0
  const rows = inbox?.rows ?? []

  async function stopReceiving() {
    fb.reset()
    shared.setBusy(true)
    const r = await deleteInboxKey()
    shared.setBusy(false)
    if (r.error) fb.setError(r.error)
    else fb.setMessage('Listo: ningún auto puede enviar claves de privacidad a tu Bóveda hasta que vuelvas a activarlo.')
    await load()
  }

  async function importRow(row: VaultInboxRow) {
    if (!privateItem) {
      fb.setError(
        'Falta el permiso del envío: tocá de nuevo «Permitir que el auto envíe la clave» y pedile al auto que lo envíe otra vez.'
      )
      return
    }
    fb.reset()
    shared.setBusy(true)
    const r = await importInbox(shared.user, shared.keys, privateItem, row, inbox?.rows)
    shared.setBusy(false)
    if (r.error) fb.setError(r.error)
    else {
      fb.setMessage(savedKeyMessage(r))
      onSaved?.()
    }
    await shared.reload()
    await load()
  }

  async function discard(row: VaultInboxRow) {
    if (
      !(await confirmDialog(
        '¿Descartar este envío? Si es la única copia de esa clave, las grabaciones hechas con ella no se van a poder abrir después de un reinicio de fábrica, salvo que la tengas en papel.',
        { confirmLabel: 'Descartar', cancelLabel: 'No descartar', danger: true }
      ))
    )
      return
    fb.reset()
    const r = await deleteInboxRow(row.id)
    if (r.error) fb.setError(r.error)
    await load()
  }

  if (!hasPendingKeys(carInbox)) return null
  const title =
    rows.length === 0
      ? 'Recibir la clave desde el auto'
      : rows.length === 1
        ? 'Tu auto envió una clave de privacidad'
        : `Tu auto envió ${rows.length} claves de privacidad`
  return (
    <Card>
      <CardTitle icon="download">{title}</CardTitle>
      {rows.length > 0 && <p className={styles.text}>Falta un paso: todavía no está guardada en tu Bóveda.</p>}
      {stranded && (
        <>
          <Alert type="warning">
            El envío desde el auto sigue activado, pero la Bóveda ya no tiene ninguna llave que la abra: lo que el auto
            mande no se podría leer. Dejá de recibir desde el auto; no se borra nada y lo podés volver a activar cuando
            tengas una llave de la Bóveda.
          </Alert>
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} onClick={() => void stopReceiving()} disabled={shared.busy}>
              Dejar de recibir desde el auto
            </button>
          </div>
        </>
      )}
      {waiting >= MAX_WAITING_SENDINGS && (
        <Alert type="warning">
          Hay {waiting} envíos sin guardar, el máximo. El auto no puede enviar otro hasta que guardes o descartes
          alguno.
        </Alert>
      )}
      <Feedback error={fb.error} message={fb.message} />
      {rows.map((row) => (
        <div key={row.id} className={styles.revealed}>
          <span className={styles.meta}>
            {row.car_devices ? `La pantalla «${row.car_devices.name}»` : 'El auto'} envió una clave de privacidad el{' '}
            {formatTimestampDate(row.created_at)} a las {timeOfDay(row.created_at)}.
            {inbox?.key && row.key_id !== inbox.key.key_id
              ? ' Es de antes de la última renovación del permiso: ya no se debería poder abrir.'
              : ''}
          </span>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => void importRow(row)}
              disabled={!canUse || shared.busy}
            >
              Guardar en la Bóveda
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => void discard(row)}
              disabled={shared.busy}
            >
              Descartar
            </button>
          </div>
        </div>
      ))}
    </Card>
  )
}

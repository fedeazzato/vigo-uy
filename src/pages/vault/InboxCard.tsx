import { Card, CardTitle, Alert } from '../../components/UI'
import { deleteInboxKey, deleteInboxRow } from '../../lib/vault/vaultApi'
import { MAX_WAITING_SENDINGS } from '../../lib/vault/limits'
import { enableInbox, importInbox } from '../../lib/vault/vault'
import { formatTimestampDate } from '../../lib/carLink'
import type { VaultInboxRow } from '../../types'
import styles from '../VaultPage.module.css'
import { confirmDialog } from '../../lib/confirmDialog'
import { Feedback } from './Feedback'
import { savedKeyMessage, timeOfDay, useFeedback, type Shared } from './shared'
import { useCarInbox } from './useCarInbox'

// ── Recibir la clave desde el auto (inbox, specs/vault-onboarding.md Phase C) ──

export function InboxCard({ shared }: { shared: Shared }) {
  const fb = useFeedback()
  const canUse = shared.prfUsable && shared.keys.length > 0
  const { inbox, load, privateItem, waiting, openable, stranded } = useCarInbox(shared, fb.setError)

  async function enable() {
    if (inbox?.key) {
      const unsaved =
        openable === 1
          ? 'Hay 1 envío del auto sin guardar. Si renovás el permiso, ya no se puede abrir, y la clave de privacidad que trae se puede perder: guardala antes.'
          : `Hay ${openable} envíos del auto sin guardar. Si renovás el permiso, ya no se pueden abrir, y las claves de privacidad que traen se pueden perder: guardalas antes.`
      const question =
        openable === 0
          ? 'Ya está activado. Si renovás el permiso, lo que el auto haya enviado con el anterior ya no se puede abrir. ¿Seguir?'
          : `${unsaved} ¿Renovar el permiso igual?`
      if (!(await confirmDialog(question, { danger: openable > 0 }))) return
    }
    fb.reset()
    shared.setBusy(true)
    const r = await enableInbox(shared.user, shared.keys)
    shared.setBusy(false)
    if (r.error) {
      fb.setError(r.error)
      return
    }
    fb.setMessage('Listo: el auto ya puede enviar tu clave de privacidad a tu Bóveda.')
    await shared.reload()
    await load()
  }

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
    else fb.setMessage(savedKeyMessage(r))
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

  return (
    <Card>
      <CardTitle icon="download">Recibir la clave desde el auto</CardTitle>
      <p className={styles.text}>
        Así el auto envía tu clave de privacidad directo a tu Bóveda, sin escribir nada. Viaja cifrada: WikiVigo
        no puede leerla. Lo que llega se guarda junto a las claves que ya tenés: ninguna se reemplaza.
      </p>
      <ol className={styles.howTo}>
        <li>Acá, una sola vez: «Permitir que el auto envíe la clave».</li>
        <li>
          En el auto: «Guardar mi clave en la Bóveda» en la primera pantalla de la Dashcam, o Dashcam › Ajustes ›
          Clave de privacidad › «Guardar en WikiVigo».
        </li>
        <li>
          Si el auto muestra un código QR, escanealo con este teléfono y tocá «Confirmar». Lo pide la primera vez y
          cada vez que renueves el permiso.
        </li>
        <li>De vuelta acá: «Guardar en la Bóveda» en el envío que aparece.</li>
      </ol>
      <p className={styles.status}>
        {inbox === null
          ? 'Cargando…'
          : inbox.key
            ? `Activado el ${formatTimestampDate(inbox.key.created_at)}`
            : 'Sin activar.'}
      </p>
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
      {inbox?.rows.map((row) => (
        <div key={row.id} className={styles.revealed}>
          <span className={styles.meta}>
            {row.car_devices ? `La pantalla «${row.car_devices.name}»` : 'El auto'} envió una clave de privacidad el{' '}
            {formatTimestampDate(row.created_at)} a las {timeOfDay(row.created_at)}.
            {inbox.key && row.key_id !== inbox.key.key_id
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
      <div className={styles.actions}>
        <button
          type="button"
          className={inbox?.key ? styles.secondaryBtn : styles.primaryBtn}
          onClick={() => void enable()}
          disabled={!canUse || shared.busy}
        >
          {inbox?.key ? 'Renovar el permiso' : 'Permitir que el auto envíe la clave'}
        </button>
      </div>
    </Card>
  )
}

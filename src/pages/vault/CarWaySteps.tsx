import { Card, CardTitle } from '../../components/UI'
import { enableInbox } from '../../lib/vault/vault'
import { formatTimestampDate } from '../../lib/carLink'
import styles from '../VaultPage.module.css'
import { confirmDialog } from '../../lib/confirmDialog'
import { Feedback } from './Feedback'
import { useFeedback, type Shared } from './shared'
import type { useCarInbox } from './useCarInbox'

/**
 * «Cómo se hace» (specs/vault-add-key-flow.md 3.5): the four steps, the permission status and the button that publishes the inbox
 * key. Moved from the former «Recibir la clave desde el auto» card with its texts and the question of `enable()`.
 */
export function CarWaySteps({ shared, carInbox }: { shared: Shared; carInbox: ReturnType<typeof useCarInbox> }) {
  const { inbox, load, openable } = carInbox
  const fb = useFeedback()
  const canUse = shared.prfUsable && shared.keys.length > 0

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

  return (
    <Card>
      <CardTitle icon="download">Cómo se hace</CardTitle>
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
      <Feedback error={fb.error} message={fb.message} />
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

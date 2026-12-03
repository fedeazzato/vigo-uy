import { useState } from 'react'
import { Card, CardTitle, Alert } from '../../components/UI'
import RecoveryWordsForm from '../../components/RecoveryWordsForm'
import RecoveryWordsGrid from '../../components/RecoveryWordsGrid'
import { deleteDashcamKey } from '../../lib/vault/vaultApi'
import { VAULT_INBOX_ENABLED } from '../../lib/vault/inboxFlag'
import { MAX_DASHCAM_KEYS } from '../../lib/vault/limits'
import { revealSecret, saveDashcamKey } from '../../lib/vault/vault'
import { formatTimestampDate } from '../../lib/carLink'
import type { VaultItemRow } from '../../types'
import styles from '../VaultPage.module.css'
import formStyles from '../../styles/formControls.module.css'
import { confirmDialog } from '../../lib/confirmDialog'
import { Feedback } from './Feedback'
import { COPY_WARNING, copySecret, savedKeyMessage, timeOfDay, useFeedback, useRevealed, type Shared } from './shared'

// ── Claves de privacidad (specs/vault-keys.md) ──────────────────────────────

export function DashcamCard({ shared }: { shared: Shared }) {
  const saved = shared.items
    .filter((i) => i.kind === 'dashcam_recovery')
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  const [typing, setTyping] = useState(false)
  const [revealed, setRevealed, hide] = useRevealed()
  /** The row the revealed words belong to (a row's IV never changes). */
  const [openIv, setOpenIv] = useState<string | null>(null)
  const fb = useFeedback()
  const canUse = shared.prfUsable && shared.keys.length > 0

  /** "30 nov", with the time when another key was saved the same day. */
  function savedOn(item: VaultItemRow): string {
    const date = formatTimestampDate(item.updated_at)
    const sameDay = saved.filter((i) => formatTimestampDate(i.updated_at) === date).length > 1
    return sameDay ? `${date} a las ${timeOfDay(item.updated_at)}` : date
  }

  async function onSaveTyped(text: string) {
    fb.reset()
    shared.setBusy(true)
    const result = await saveDashcamKey(shared.user, shared.keys, text, 'typed')
    shared.setBusy(false)
    if (result.error) fb.setError(result.error)
    else {
      hide()
      setTyping(false)
      fb.setMessage(savedKeyMessage(result))
    }
    await shared.reload()
  }

  async function reveal(item: VaultItemRow) {
    fb.reset()
    hide()
    shared.setBusy(true)
    const result = await revealSecret(shared.user, shared.keys, item)
    shared.setBusy(false)
    if (result.error) fb.setError(result.error)
    else {
      setOpenIv(item.iv)
      setRevealed(result.plaintext)
    }
    // Opening a key saved before 0092 adds its reference.
    if (item.ref === '') await shared.reload()
  }

  async function copy() {
    if (!revealed) return
    const error = await copySecret(revealed.value)
    if (error) fb.setError(error)
    else fb.setMessage(COPY_WARNING)
  }

  async function remove(item: VaultItemRow) {
    if (
      !(await confirmDialog(
        '¿Borrar esta clave? Las grabaciones hechas con ella, en cualquiera de tus autos, no se van a poder abrir después de un reinicio de fábrica, salvo que la tengas en papel.',
        { confirmLabel: 'Borrar', cancelLabel: 'No borrar', danger: true }
      ))
    )
      return
    fb.reset()
    hide()
    shared.setBusy(true)
    const result = await deleteDashcamKey(item.iv)
    shared.setBusy(false)
    if (result.error) fb.setError(result.error)
    else fb.setMessage('La clave se borró de la Bóveda.')
    await shared.reload()
  }

  return (
    <Card>
      <CardTitle icon="privacyKey">Claves de privacidad</CardTitle>
      <p className={styles.text}>
        Cada clave de privacidad abre lo que el auto cifró con ella: las grabaciones de la Dashcam y los recorridos de
        los viajes. Guardar otra no borra las anteriores. Una clave son 24 palabras: guardala, porque si el auto vuelve
        a fábrica hace falta para abrir las grabaciones anteriores. Por ahora no se puede cargar de nuevo desde la
        pantalla del auto; las copias que hagas en una memoria USB o en Google Drive se ven sin ella. Las palabras de la
        clave que usa el auto están en Dashcam › Ajustes › Clave de privacidad › «Ver las palabras». Si la Dashcam
        todavía no está instalada en el auto, aún no hay clave.
      </p>
      <p className={styles.status}>
        {saved.length === 0
          ? `Todavía no guardaste ninguna clave de privacidad. Tocá «Escribir las 24 palabras» y copialas de la pantalla del auto.${
              VAULT_INBOX_ENABLED
                ? ' O dejá que el auto la envíe solo: mirá «Recibir la clave desde el auto», acá abajo.'
                : ''
            }`
          : saved.length === 1
            ? '1 clave guardada.'
            : `${saved.length} claves guardadas.`}
      </p>
      {saved.length >= MAX_DASHCAM_KEYS && (
        <Alert type="info">
          Tu Bóveda ya tiene {MAX_DASHCAM_KEYS} claves de privacidad, el máximo. Para guardar otra, borrá antes
          una.
        </Alert>
      )}
      <Feedback error={fb.error} message={fb.message} />

      {saved.length > 0 && (
        <ul className={styles.keyList} aria-label="Claves de privacidad guardadas">
          {saved.map((item) => (
            <li key={item.iv} className={styles.savedKey}>
              <div className={styles.savedKeyHead}>
                <span className={styles.keyName}>Clave guardada el {savedOn(item)}</span>
                <div className={styles.actions}>
                  {!(revealed && openIv === item.iv) && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => void reveal(item)}
                      disabled={!canUse || shared.busy}
                      aria-label={`Ver la clave guardada el ${savedOn(item)}`}
                    >
                      Ver
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    onClick={() => void remove(item)}
                    disabled={shared.busy}
                    aria-label={`Borrar la clave guardada el ${savedOn(item)}`}
                  >
                    Borrar
                  </button>
                </div>
              </div>
              {revealed && openIv === item.iv && (
                <div className={styles.revealed}>
                  <RecoveryWordsGrid words={revealed.value.split(' ')} />
                  <span className={styles.meta}>
                    Guardada el {formatTimestampDate(revealed.savedAt)}. Se oculta sola en 2 minutos.
                  </span>
                  <div className={styles.actions}>
                    <button type="button" className={styles.secondaryBtn} onClick={() => void copy()}>
                      Copiar
                    </button>
                    <button type="button" className={styles.secondaryBtn} onClick={hide}>
                      Ocultar
                    </button>
                  </div>
                  <span className={formStyles.hint}>
                    Copiar pone la clave en el portapapeles, donde otras apps pueden leerla.
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {typing ? (
        <RecoveryWordsForm
          busy={shared.busy}
          onSave={(text) => void onSaveTyped(text)}
          onCancel={() => setTyping(false)}
        />
      ) : (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => {
              fb.reset()
              setTyping(true)
            }}
            disabled={!canUse || shared.busy}
          >
            Escribir las 24 palabras
          </button>
        </div>
      )}
    </Card>
  )
}

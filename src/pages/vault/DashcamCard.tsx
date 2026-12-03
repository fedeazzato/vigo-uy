import { useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle } from '../../components/UI'
import RecoveryWordsGrid from '../../components/RecoveryWordsGrid'
import { deleteDashcamKey } from '../../lib/vault/vaultApi'
import { VAULT_INBOX_ENABLED } from '../../lib/vault/inboxFlag'
import { MAX_DASHCAM_KEYS } from '../../lib/vault/limits'
import { revealSecret } from '../../lib/vault/vault'
import { formatTimestampDate } from '../../lib/carLink'
import type { VaultItemRow } from '../../types'
import styles from '../VaultPage.module.css'
import formStyles from '../../styles/formControls.module.css'
import { confirmDialog } from '../../lib/confirmDialog'
import { Feedback } from './Feedback'
import { MaxKeysNotice } from './MaxKeysNotice'
import { addKeyEntryPath } from './paths'
import { COPY_WARNING, copySecret, savedCountText, savedKeysOf, timeOfDay, useFeedback, useRevealed, type Shared } from './shared'

// ── Claves de privacidad (specs/vault-keys.md) ──────────────────────────────

export function DashcamCard({ shared }: { shared: Shared }) {
  const saved = savedKeysOf(shared.items)
  const [revealed, setRevealed, hide] = useRevealed()
  /** The row the revealed words belong to (a row's IV never changes). */
  const [openIv, setOpenIv] = useState<string | null>(null)
  const fb = useFeedback()
  const canUse = shared.prfUsable && shared.keys.length > 0
  const hint = canUse
    ? VAULT_INBOX_ENABLED
      ? 'Podés recibirla desde el auto o escribir las 24 palabras.'
      : null
    : 'Para agregar una clave, primero activá la Bóveda en «Llaves de la Bóveda».'

  /** "30 nov", with the time when another key was saved the same day. */
  function savedOn(item: VaultItemRow): string {
    const date = formatTimestampDate(item.updated_at)
    const sameDay = saved.filter((i) => formatTimestampDate(i.updated_at) === date).length > 1
    return sameDay ? `${date} a las ${timeOfDay(item.updated_at)}` : date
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
        pantalla del auto; las copias que hagas en una memoria USB o en Google Drive se ven sin ella.
      </p>
      <p className={styles.status}>
        {saved.length === 0
          ? VAULT_INBOX_ENABLED
            ? 'Todavía no guardaste ninguna clave de privacidad. Tocá «Agregar una clave a la Bóveda»: podés recibirla desde el auto o escribir las 24 palabras.'
            : 'Todavía no guardaste ninguna clave de privacidad. Tocá «Agregar una clave a la Bóveda» y copiá las 24 palabras de la pantalla del auto.'
          : savedCountText(saved.length)}
      </p>
      {saved.length >= MAX_DASHCAM_KEYS && <MaxKeysNotice />}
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

      <div className={styles.actions}>
        {canUse && !shared.busy ? (
          <Link to={addKeyEntryPath()} className={styles.primaryLink}>
            Agregar una clave a la Bóveda
          </Link>
        ) : (
          <button type="button" className={styles.primaryBtn} disabled>
            Agregar una clave a la Bóveda
          </button>
        )}
      </div>
      {hint && <p className={styles.hint}>{hint}</p>}
    </Card>
  )
}

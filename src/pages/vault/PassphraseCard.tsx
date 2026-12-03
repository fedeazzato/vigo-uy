import { useState } from 'react'
import { Card, CardTitle } from '../../components/UI'
import { deleteVaultItem } from '../../lib/vault/vaultApi'
import { revealSecret, saveSecret } from '../../lib/vault/vault'
import { SECRET_INPUT_PROPS } from '../../lib/vault/secretInput'
import { generatePassphrase, passphraseError } from '../../lib/vault/passphrase'
import { formatTimestampDate } from '../../lib/carLink'
import styles from '../VaultPage.module.css'
import formStyles from '../../styles/formControls.module.css'
import { confirmDialog } from '../../lib/confirmDialog'
import { Feedback } from './Feedback'
import { COPY_WARNING, copySecret, itemOf, useFeedback, useRevealed, type Shared } from './shared'

// ── Clave de respaldo de ajustes ─────────────────────────────────────────────

export function PassphraseCard({ shared }: { shared: Shared }) {
  const item = itemOf(shared.items, 'settings_backup_passphrase')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [revealed, setRevealed, hide] = useRevealed()
  const fb = useFeedback()
  const canUse = shared.prfUsable && shared.keys.length > 0

  async function store(value: string, source: 'generated' | 'typed'): Promise<boolean> {
    shared.setBusy(true)
    const result = await saveSecret(shared.user, shared.keys, 'settings_backup_passphrase', value, source)
    shared.setBusy(false)
    if (result.error) {
      fb.setError(result.error)
      return false
    }
    await shared.reload()
    return true
  }

  async function generate() {
    if (
      item &&
      !(await confirmDialog(
        'Ya tenés una clave de respaldo guardada. Si generás otra, la anterior se reemplaza y los respaldos cifrados con ella solo se abren con la anterior. ¿Generar una nueva?'
      ))
    )
      return
    fb.reset()
    hide()
    const value = generatePassphrase()
    if (await store(value, 'generated')) {
      // Shown once right away so it can be copied or written on paper.
      setRevealed({ v: 1, value, source: 'generated', savedAt: new Date().toISOString() })
      fb.setMessage('Clave de respaldo generada y guardada cifrada. Anotala también en papel.')
    }
  }

  async function saveExisting() {
    fb.reset()
    const problem = passphraseError(draft)
    if (problem) {
      fb.setError(problem)
      return
    }
    if (item && !(await confirmDialog('Ya tenés una clave de respaldo guardada. ¿Reemplazarla por esta?'))) return
    if (await store(draft, 'typed')) {
      setDraft('')
      setEditing(false)
      fb.setMessage('Clave de respaldo guardada cifrada en la Bóveda.')
    }
  }

  async function reveal() {
    if (!item) return
    fb.reset()
    shared.setBusy(true)
    const result = await revealSecret(shared.user, shared.keys, item)
    shared.setBusy(false)
    if (result.error) fb.setError(result.error)
    else setRevealed(result.plaintext)
  }

  async function copy() {
    if (!revealed) return
    const error = await copySecret(revealed.value)
    if (error) fb.setError(error)
    else fb.setMessage(COPY_WARNING)
  }

  async function remove() {
    if (
      !(await confirmDialog(
        '¿Borrar la clave de respaldo de la Bóveda? Si no la tenés anotada, los respaldos cifrados con ella no se van a poder abrir.'
      ))
    )
      return
    fb.reset()
    hide()
    shared.setBusy(true)
    const result = await deleteVaultItem('settings_backup_passphrase')
    shared.setBusy(false)
    if (result.error) fb.setError(result.error)
    else {
      fb.setMessage('La clave de respaldo se borró de la Bóveda.')
      await shared.reload()
    }
  }

  return (
    <Card>
      <CardTitle icon="save">Clave de respaldo de ajustes</CardTitle>
      <p className={styles.text}>
        La clave de respaldo que pide <code>backup_car.ps1</code> en la notebook para cifrar la parte secreta del respaldo
        de ajustes del auto (y para abrirla con <code>-Diff</code> o <code>-Restore</code>). Anotala también
        en papel: sin ella esos respaldos no se abren.
      </p>
      <p className={styles.status}>
        {item
          ? `Guardada · última actualización el ${formatTimestampDate(item.updated_at)}`
          : 'Todavía no guardaste una clave de respaldo.'}
      </p>
      <Feedback error={fb.error} message={fb.message} />

      {revealed && (
        <div className={styles.revealed}>
          <code className={styles.secret} aria-label="Clave de respaldo">
            {revealed.value}
          </code>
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
            Copiar pone la clave de respaldo en el portapapeles, donde otras apps pueden leerla.
          </span>
        </div>
      )}

      {editing ? (
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="vault-passphrase">
            Tu frase de respaldo actual
          </label>
          <input
            id="vault-passphrase"
            type="text"
            className={`${formStyles.input} ${styles.mono}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={400}
            {...SECRET_INPUT_PROPS}
          />
          <span className={formStyles.hint}>
            La misma que escribís en backup_car.ps1 (al menos 8 caracteres).
          </span>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => void saveExisting()}
              disabled={shared.busy || draft.length === 0}
            >
              Guardar en la Bóveda
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                setDraft('')
                setEditing(false)
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => void generate()}
            disabled={!canUse || shared.busy}
          >
            Generar una frase de respaldo fuerte
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => {
              fb.reset()
              setEditing(true)
            }}
            disabled={!canUse || shared.busy}
          >
            Guardar una que ya tengo
          </button>
          {item && !revealed && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => void reveal()}
              disabled={!canUse || shared.busy}
            >
              Ver
            </button>
          )}
          {item && (
            <button
              type="button"
              className={styles.dangerBtn}
              onClick={() => void remove()}
              disabled={shared.busy}
            >
              Borrar
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

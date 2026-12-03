import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Card, CardTitle, Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import RecoveryWordsForm from '../components/RecoveryWordsForm'
import { VAULT_PATH } from '../lib/hubSummary'
import { VAULT_INBOX_ENABLED } from '../lib/vault/inboxFlag'
import { PRF_UNSUPPORTED_MESSAGE } from '../lib/vault/webauthn'
import { saveDashcamKey } from '../lib/vault/vault'
import styles from './VaultPage.module.css'
import formStyles from '../styles/formControls.module.css'
import textLink from '../styles/textLink.module.css'
import { Feedback } from './vault/Feedback'
import { NeedsPasskeyNotice } from './vault/NeedsPasskeyNotice'
import { ADD_KEY_PATH } from './vault/paths'
import { savedCountText, savedKeyMessage, savedKeysOf, useFeedback, type Shared } from './vault/shared'
import { useVaultShared } from './vault/useVaultShared'

// «Escribir las 24 palabras» (specs/vault-add-key-flow.md 3.6, #97): the typing way, moved from the «Claves de privacidad» card.
// `RecoveryWordsForm` and the save (`saveDashcamKey`, one passkey prompt) are unchanged. The words are the form's own state:
// they never go into the address, the router state or storage, and leaving the screen drops them.

function WordsCard({ shared }: { shared: Shared }) {
  const navigate = useNavigate()
  const fb = useFeedback()
  /** True once a key was saved: the form is gone and the card says so. */
  const [done, setDone] = useState(false)
  const canUse = shared.prfUsable && shared.keys.length > 0
  const choicePath = VAULT_INBOX_ENABLED ? ADD_KEY_PATH : VAULT_PATH

  async function onSave(text: string) {
    fb.reset()
    shared.setBusy(true)
    const result = await saveDashcamKey(shared.user, shared.keys, text, 'typed')
    shared.setBusy(false)
    if (result.error) fb.setError(result.error)
    else {
      fb.setMessage(savedKeyMessage(result))
      setDone(true)
    }
    await shared.reload()
  }

  return (
    <Card>
      <CardTitle icon="privacyKey">Tu clave de privacidad</CardTitle>
      <Feedback error={fb.error} message={fb.message} />
      {done ? (
        <>
          <p className={styles.status}>{savedCountText(savedKeysOf(shared.items).length)}</p>
          <div className={styles.actions}>
            <Link to={VAULT_PATH} replace className={styles.primaryLink}>
              Ir a las claves
            </Link>
            {VAULT_INBOX_ENABLED ? (
              <Link to={ADD_KEY_PATH} replace className={styles.secondaryLink}>
                Agregar otra clave
              </Link>
            ) : (
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  fb.reset()
                  setDone(false)
                }}
              >
                Agregar otra clave
              </button>
            )}
          </div>
        </>
      ) : canUse ? (
        <>
          <RecoveryWordsForm
            busy={shared.busy}
            onSave={(text) => void onSave(text)}
            onCancel={() => navigate(choicePath, { replace: true })}
          />
          <p className={styles.hint}>
            <Link to={VAULT_PATH} className={textLink.inline}>
              Ver las claves guardadas
            </Link>
          </p>
        </>
      ) : (
        <p className={styles.hint}>Para agregar una clave, primero activá la Bóveda en «Llaves de la Bóveda».</p>
      )}
    </Card>
  )
}

export default function VaultAddKeyWordsPage() {
  const { shared, support, loadError } = useVaultShared()
  return (
    <div>
      <AreaHeader
        backTo={VAULT_INBOX_ENABLED ? ADD_KEY_PATH : VAULT_PATH}
        backLabel={VAULT_INBOX_ENABLED ? 'Agregar una clave' : 'Bóveda'}
        icon="lock"
        title="Escribir las 24 palabras"
        subtitle="Las palabras de la clave que usa el auto están en Dashcam › Ajustes › Clave de privacidad › «Ver las palabras». Si la Dashcam todavía no está instalada en el auto, aún no hay clave."
      />
      {support === 'unsupported' && <Alert type="warning">{PRF_UNSUPPORTED_MESSAGE}</Alert>}
      {loadError && <Alert type="danger">{loadError}</Alert>}
      {!shared ? (
        !loadError && <p className={formStyles.hint}>Cargando la Bóveda…</p>
      ) : (
        <>
          <NeedsPasskeyNotice shared={shared} />
          <WordsCard shared={shared} />
        </>
      )}
    </div>
  )
}

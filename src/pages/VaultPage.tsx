import { Link } from 'react-router'
import { Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import { VAULT_INBOX_ENABLED } from '../lib/vault/inboxFlag'
import { PRF_UNSUPPORTED_MESSAGE } from '../lib/vault/webauthn'
import styles from './VaultPage.module.css'
import formStyles from '../styles/formControls.module.css'
import { KeysCard } from './vault/KeysCard'
import { DashcamCard } from './vault/DashcamCard'
import { VaultInboxTop } from './vault/CarTopCards'
import { PassphraseCard } from './vault/PassphraseCard'
import { useVaultShared } from './vault/useVaultShared'

// "Bóveda" (specs/secret-vault.md R6, specs/vault-keys.md): the privacy keys
// (24 words each) and the settings-backup passphrase, end-to-end encrypted with a key that only
// the owner's passkeys (WebAuthn PRF) can unwrap. Plaintext lives only in
// this page's state, only while needed: revealed values disappear after two
// minutes, when the page is hidden and on unmount; inputs are emptied after
// saving. Nothing here logs or sends a plaintext value.

// ── Page ─────────────────────────────────────────────────────────────────────

export default function VaultPage() {
  const { shared, support, loadError } = useVaultShared()

  return (
    <div>
      <AreaHeader
        icon="lock"

        title="Bóveda"
        subtitle="Secretos del auto cifrados de punta a punta: solo se abren con la huella, el rostro o el bloqueo de pantalla de tus dispositivos. WikiVigo guarda únicamente datos cifrados."
      />

      {support === 'unsupported' && <Alert type="warning">{PRF_UNSUPPORTED_MESSAGE}</Alert>}
      {loadError && <Alert type="danger">{loadError}</Alert>}

      {!shared ? (
        !loadError && <p className={formStyles.hint}>Cargando la Bóveda…</p>
      ) : (
        <>
          {VAULT_INBOX_ENABLED && <VaultInboxTop shared={shared} />}
          <KeysCard shared={shared} />
          <DashcamCard shared={shared} />
          <PassphraseCard shared={shared} />
          <p className={styles.footnote}>
            Si perdés <strong>todas</strong> tus llaves, nadie puede abrir la Bóveda, tampoco WikiVigo: así
            funciona el cifrado de punta a punta. La clave de privacidad que usa hoy el auto sigue en él (Dashcam ›
            Ajustes › Clave de privacidad); las anteriores y la clave de respaldo, solo donde las hayas
            anotado.{' '}
            <Link to="/mi-vigo">Volver a Mi Vigo</Link>
          </p>
        </>
      )}
    </div>
  )
}

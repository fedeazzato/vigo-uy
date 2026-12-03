import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import { useAuth } from '../context/AuthContext'
import { fetchVault, type VaultSnapshot } from '../lib/vault/vaultApi'
import { VAULT_INBOX_ENABLED } from '../lib/vault/inboxFlag'
import { detectPrfSupport, PRF_UNSUPPORTED_MESSAGE, type PrfSupport } from '../lib/vault/webauthn'
import type { VaultUser } from '../lib/vault/vault'
import styles from './VaultPage.module.css'
import formStyles from '../styles/formControls.module.css'
import type { Shared } from './vault/shared'
import { KeysCard } from './vault/KeysCard'
import { DashcamCard } from './vault/DashcamCard'
import { CarRequestsCard } from './vault/CarRequestsCard'
import { InboxCard } from './vault/InboxCard'
import { PassphraseCard } from './vault/PassphraseCard'

// "Bóveda" (specs/secret-vault.md R6, specs/vault-keys.md): the privacy keys
// (24 words each) and the settings-backup passphrase, end-to-end encrypted with a key that only
// the owner's passkeys (WebAuthn PRF) can unwrap. Plaintext lives only in
// this page's state, only while needed: revealed values disappear after two
// minutes, when the page is hidden and on unmount; inputs are emptied after
// saving. Nothing here logs or sends a plaintext value.

// ── Page ─────────────────────────────────────────────────────────────────────

export default function VaultPage() {
  const { user } = useAuth()
  const [support, setSupport] = useState<PrfSupport>('unknown')
  const [snapshot, setSnapshot] = useState<VaultSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    const result = await fetchVault()
    setSnapshot({ keys: result.keys, items: result.items })
    setLoadError(result.error)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    let cancelled = false
    void detectPrfSupport().then((s) => {
      if (!cancelled) setSupport(s)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const vaultUser = useMemo<VaultUser | null>(
    () => (user ? { id: user.id, name: user.email ?? 'WikiVigo' } : null),
    [user]
  )
  const markUnsupported = useCallback(() => setSupport('unsupported'), [])

  const shared: Shared | null =
    vaultUser && snapshot
      ? {
          user: vaultUser,
          keys: snapshot.keys,
          items: snapshot.items,
          prfUsable: support !== 'unsupported',
          busy,
          setBusy,
          reload,
          markUnsupported,
        }
      : null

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
          {VAULT_INBOX_ENABLED && <CarRequestsCard />}
          <KeysCard shared={shared} />
          <DashcamCard shared={shared} />
          {VAULT_INBOX_ENABLED && <InboxCard shared={shared} />}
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

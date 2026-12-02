import { useEffect, useState } from 'react'
import { Card, CardTitle } from './UI'
import { useAuth, type LoginPasskey } from '../context/AuthContext'
import { confirmDialog } from '../lib/confirmDialog'
import { formatDate } from '../lib/format'
import styles from './accountCards.module.css'

/** What a login passkey is called in the list: the name the device gave it, or a plain one. */
export function passkeyLabel(passkey: LoginPasskey, index: number): string {
  const name = passkey.friendly_name?.trim()
  return name ? name : `Llave ${index + 1}`
}

// «Aparatos que entran sin código» (Mi Vigo › Cuenta, issue #52, specs/my-vigo-ia.md F-14): the account's LOGIN passkeys, listed and
// removable (Supabase Auth `passkey.list/delete`, the beta feature the «Entrar sin código» card registers with; the server answers
// only for the session's own user). The Bóveda's passkeys are another thing and are not listed or touched here. The card shows
// nothing until the list answers with at least one key: if the feature is not enabled for the project the list errors and the card
// stays out of the way (`[unverified]` against the live project: registering fails there, #43).
export default function LoginPasskeysCard() {
  const { passkeysSupported, listPasskeys, deletePasskey } = useAuth()
  const [passkeys, setPasskeys] = useState<LoginPasskey[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!passkeysSupported) return
    let cancelled = false
    void listPasskeys().then(({ data }) => {
      if (!cancelled && data) setPasskeys(data)
    })
    return () => {
      cancelled = true
    }
    // The list is read once when the page opens; the account changes only through this card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passkeysSupported])

  if (!passkeysSupported || (passkeys.length === 0 && !message)) return null

  async function remove(passkey: LoginPasskey, index: number) {
    const label = passkeyLabel(passkey, index)
    if (
      !(await confirmDialog(
        `¿Quitar «${label}»? Ese dispositivo deja de entrar sin código; seguís entrando con el código por email. La bóveda no cambia.`
      ))
    )
      return
    setBusyId(passkey.id)
    setError(null)
    setMessage(null)
    const { error: failure } = await deletePasskey(passkey.id)
    setBusyId(null)
    if (failure) {
      console.error('[passkey] deletePasskey failed', failure)
      setError('No pudimos quitar la llave de acceso. Probá de nuevo en un rato.')
      return
    }
    setPasskeys((current) => current.filter((p) => p.id !== passkey.id))
    setMessage(`«${label}» ya no entra sin código.`)
  }

  return (
    <Card>
      <CardTitle icon="🔑">Aparatos que entran sin código</CardTitle>
      {passkeys.length > 0 && (
        <ul className={styles.memberList}>
          {passkeys.map((p, i) => (
            <li key={p.id} className={styles.memberRow}>
              <span>
                {passkeyLabel(p, i)}
                <span className={styles.memberTag}>
                  {' '}
                  · creada el {formatDate(p.created_at.slice(0, 10))}
                  {p.last_used_at ? ` · última vez el ${formatDate(p.last_used_at.slice(0, 10))}` : ''}
                </span>
              </span>
              <button type="button" className={styles.removeLink} onClick={() => void remove(p, i)} disabled={busyId !== null}>
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p className={styles.blockText} role="status">
          {message}
        </p>
      )}
      {error && (
        <p className={styles.blockText} role="alert">
          {error}
        </p>
      )}
    </Card>
  )
}

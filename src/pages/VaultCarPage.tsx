import { FormEvent, useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Card, CardTitle, Alert } from '../components/UI'
import { VAULT_PATH } from '../lib/hubSummary'
import { VAULT_KEY } from '../lib/credentials'
import { useAuth } from '../context/AuthContext'
import { fetchCarConfirms, fetchInbox, fetchVault, rejectCarConfirm } from '../lib/vault/vaultApi'
import { VAULT_INBOX_ENABLED } from '../lib/vault/inboxFlag'
import { CAR_CODE_LENGTH, findCarRequest, isCarCode, normalizeCarCode } from '../lib/vault/carConfirm'
import { confirmCarInbox } from '../lib/vault/vault'
import { detectPrfSupport, PRF_UNSUPPORTED_MESSAGE, type PrfSupport } from '../lib/vault/webauthn'
import type { VaultCarConfirmRow, VaultInboxKeyRow, VaultItemRow, VaultKeyRow } from '../types'
import { ADD_KEY_CAR_PATH } from './vault/paths'
import styles from './VaultPage.module.css'
import formStyles from '../styles/formControls.module.css'

// "Confirmar desde el auto" (specs/vault-find-key.md R3): the car screen's QR opens #/mi-vigo/boveda/auto?k=CODE, and
// RequireAuth keeps the ?k= across the login detour. The code is taken out of the address at once and stays in this page's
// state: it is never sent or stored. Confirming proves to the screen, under that code, which inbox key is the owner's.

interface Loaded {
  keys: VaultKeyRow[]
  privateItem: VaultItemRow | null
  published: VaultInboxKeyRow | null
  requests: VaultCarConfirmRow[]
}

type Outcome = 'confirmed' | 'rejected'

const NO_MATCH =
  'Ese código no corresponde a ningún pedido abierto de tu cuenta. Puede haber vencido (10 minutos), estar mal escrito, o la pantalla estar conectada con otra cuenta.'

export default function VaultCarPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [code, setCode] = useState(() => normalizeCarCode(searchParams.get('k') ?? ''))
  const [draft, setDraft] = useState('')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The request the code belongs to: undefined while it is being looked for. */
  const [request, setRequest] = useState<VaultCarConfirmRow | null | undefined>(undefined)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [busy, setBusy] = useState(false)
  const [support, setSupport] = useState<PrfSupport>('unknown')

  useEffect(() => {
    if (searchParams.has('k')) setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])

  const load = useCallback(async () => {
    const [vault, inbox, confirms] = await Promise.all([fetchVault(), fetchInbox(), fetchCarConfirms()])
    setError(vault.error ?? inbox.error ?? confirms.error)
    setLoaded({
      keys: vault.keys,
      privateItem: vault.items.find((i) => i.kind === 'vault_inbox_private_key') ?? null,
      published: inbox.key,
      requests: confirms.requests,
    })
  }, [])

  useEffect(() => {
    if (VAULT_INBOX_ENABLED) void load()
  }, [load])

  useEffect(() => {
    let cancelled = false
    void detectPrfSupport().then((s) => {
      if (!cancelled) setSupport(s)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const codeComplete = isCarCode(code)

  useEffect(() => {
    let cancelled = false
    setRequest(undefined)
    if (!loaded || !codeComplete) return
    void findCarRequest(loaded.requests, code).then((found) => {
      if (!cancelled) setRequest(found)
    })
    return () => {
      cancelled = true
    }
  }, [loaded, code, codeComplete])

  function search(e: FormEvent) {
    e.preventDefault()
    const typed = normalizeCarCode(draft)
    if (!isCarCode(typed)) return
    setError(null)
    setCode(typed)
    // The screen may have asked after this page was loaded.
    void load()
  }

  async function confirm(found: VaultCarConfirmRow) {
    if (!user || !loaded?.privateItem || !loaded.published) return
    setError(null)
    setBusy(true)
    const result = await confirmCarInbox(
      { id: user.id, name: user.email ?? 'WikiVigo' },
      loaded.keys,
      loaded.privateItem,
      loaded.published,
      found.id,
      code
    )
    setBusy(false)
    if (result.error) {
      setError(result.error)
      return
    }
    setCode('')
    setOutcome('confirmed')
  }

  async function reject(found: VaultCarConfirmRow) {
    setError(null)
    setBusy(true)
    const result = await rejectCarConfirm(found.id)
    setBusy(false)
    if (result.error) {
      setError(result.error)
      return
    }
    setCode('')
    setOutcome('rejected')
  }

  const bovedaLink = (
    <div className={styles.actions}>
      <Link to="/mi-vigo/boveda" className={styles.primaryLink}>
        Ir a la Bóveda
      </Link>
    </div>
  )
  const screen = (r: VaultCarConfirmRow) =>
    r.car_devices ? `La pantalla «${r.car_devices.name}»` : 'El auto'
  const ready =
    loaded !== null && loaded.keys.length > 0 && loaded.privateItem !== null && loaded.published !== null

  function body() {
    if (!VAULT_INBOX_ENABLED)
      return <Alert type="warning">Recibir la clave desde el auto no está disponible en este momento.</Alert>
    if (outcome === 'confirmed')
      return (
        <>
          <Alert type="success">
            Confirmado. Mirá la pantalla del auto: en unos segundos envía la clave de privacidad. Después abrí la Bóveda y
            tocá «Guardar en la Bóveda».
          </Alert>
          {bovedaLink}
        </>
      )
    if (outcome === 'rejected')
      return (
        <>
          <Alert type="info">
            Pedido rechazado: no se envió nada. Si no reconocés esa pantalla, desconectala en Mi Vigo.
          </Alert>
          {bovedaLink}
        </>
      )
    if (!loaded) return <p className={formStyles.hint}>Cargando…</p>
    if (!ready)
      return (
        <>
          <p className={styles.text}>
            {loaded.keys.length === 0
              ? `Primero activá la Bóveda con una ${VAULT_KEY.nameInSentence} y tocá «Permitir que el auto envíe la clave». Después pedí un código nuevo en el auto.`
              : 'Primero tocá «Permitir que el auto envíe la clave» en la Bóveda. Después pedí un código nuevo en el auto.'}
          </p>
          <div className={styles.actions}>
            <Link to={ADD_KEY_CAR_PATH} className={styles.primaryLink}>
              Ir a recibir la clave
            </Link>
          </div>
        </>
      )
    if (codeComplete && request)
      return (
        <>
          <p className={styles.text}>
            <strong>{screen(request)}</strong> quiere guardar una clave de privacidad en tu Bóveda.
          </p>
          <p className={styles.text}>
            Seguí solo si estás frente a esa pantalla y vos tocaste «Guardar» en el auto. Al confirmar, el
            auto comprueba que lo que envía llega a tu Bóveda y a ningún otro lado.
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => void confirm(request)}
              disabled={busy || support === 'unsupported'}
            >
              Confirmar
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => void reject(request)}
              disabled={busy}
            >
              No fui yo
            </button>
          </div>
        </>
      )
    if (codeComplete && request === undefined) return <p className={formStyles.hint}>Buscando el pedido…</p>
    return (
      <form onSubmit={search}>
        {codeComplete && <Alert type="warning">{NO_MATCH}</Alert>}
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="vault-car-code">
            Código de la pantalla del auto
          </label>
          <input
            id="vault-car-code"
            type="text"
            className={`${formStyles.input} ${styles.mono}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={2 * CAR_CODE_LENGTH}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
          />
          <span className={formStyles.hint}>
            Escribí el código de {CAR_CODE_LENGTH} caracteres que muestra la pantalla del auto.
          </span>
        </div>
        <div className={styles.actions}>
          <button type="submit" className={styles.primaryBtn} disabled={!isCarCode(normalizeCarCode(draft))}>
            Buscar
          </button>
          <Link to="/mi-vigo/boveda" className={styles.secondaryLink}>
            Volver a la Bóveda
          </Link>
        </div>
      </form>
    )
  }

  return (
    <div>
      <AreaHeader
        backTo={VAULT_PATH}
        backLabel="Bóveda"
        icon="lock"
        title="Confirmar desde el auto"
        subtitle="La primera vez que la pantalla del auto envía una clave de privacidad, confirmás desde el teléfono que va a tu Bóveda."
      />
      {support === 'unsupported' && <Alert type="warning">{PRF_UNSUPPORTED_MESSAGE}</Alert>}
      <Card>
        <CardTitle icon="screen">Pedido del auto</CardTitle>
        {error && <Alert type="danger">{error}</Alert>}
        {body()}
      </Card>
    </div>
  )
}

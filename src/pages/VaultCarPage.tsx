import { FormEvent, useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Card, CardTitle, Alert } from '../components/UI'
import { VAULT_PATH } from '../lib/hubSummary'
import { VAULT_KEY } from '../lib/credentials'
import { useAuth } from '../context/AuthContext'
import { fetchCarConfirms, fetchCarRestores, fetchInbox, fetchVault, rejectCarConfirm } from '../lib/vault/vaultApi'
import { VAULT_INBOX_ENABLED } from '../lib/vault/inboxFlag'
import { VAULT_RESTORE_ENABLED } from '../lib/vault/restoreFlag'
import { findRestoreRequest } from '../lib/vault/restore'
import { CAR_CODE_LENGTH, findCarRequest, isCarCode, normalizeCarCode } from '../lib/vault/carConfirm'
import { confirmCarInbox } from '../lib/vault/vault'
import { detectPrfSupport, PRF_UNSUPPORTED_MESSAGE, type PrfSupport } from '../lib/vault/webauthn'
import type {
  VaultCarConfirmRow,
  VaultCarRestoreRow,
  VaultInboxKeyRow,
  VaultInboxRow,
  VaultItemRow,
  VaultKeyRow,
} from '../types'
import { ADD_KEY_CAR_PATH } from './vault/paths'
import { CarRestorePanel, type RestoreOutcome } from './vault/CarRestorePanel'
import { restoreOutcomeText } from './vault/shared'
import styles from './VaultPage.module.css'
import formStyles from '../styles/formControls.module.css'

// "Confirmar desde el auto" (specs/vault-find-key.md R3): the car screen's QR opens #/mi-vigo/boveda/auto?k=CODE, and
// RequireAuth keeps the ?k= across the login detour. The code is taken out of the address at once and stays in this page's
// state: it is never sent or stored. Confirming proves to the screen, under that code, which inbox key is the owner's.
// The same address also serves «Traer la clave» (specs/vault-restore.md R5): when the code is the tag of a pending restore
// request, the page offers to send the screen the saved keys instead.

interface Loaded {
  keys: VaultKeyRow[]
  privateItem: VaultItemRow | null
  published: VaultInboxKeyRow | null
  requests: VaultCarConfirmRow[]
  restores: VaultCarRestoreRow[]
  /** How many Dashcam keys the Bóveda holds. */
  savedCount: number
  /** Sendings the car made to the published inbox key and nobody saved yet. */
  waiting: VaultInboxRow[]
}

type Outcome = 'confirmed' | 'rejected' | { kind: 'sent'; result: Extract<RestoreOutcome, { kind: 'sent' }>['result'] }

const NONE = { requests: [], error: null }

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
  /** The same, among the requests for the saved keys. */
  const [restore, setRestore] = useState<VaultCarRestoreRow | null | undefined>(undefined)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [busy, setBusy] = useState(false)
  const [support, setSupport] = useState<PrfSupport>('unknown')

  useEffect(() => {
    if (searchParams.has('k')) setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])

  const load = useCallback(async () => {
    const [vault, inbox, confirms, restores] = await Promise.all([
      fetchVault(),
      VAULT_INBOX_ENABLED ? fetchInbox() : Promise.resolve({ key: null, rows: [], error: null }),
      VAULT_INBOX_ENABLED ? fetchCarConfirms() : Promise.resolve(NONE),
      VAULT_RESTORE_ENABLED ? fetchCarRestores() : Promise.resolve(NONE),
    ])
    setError(vault.error ?? inbox.error ?? confirms.error ?? restores.error)
    const privateItem = vault.items.find((i) => i.kind === 'vault_inbox_private_key') ?? null
    setLoaded({
      keys: vault.keys,
      privateItem,
      published: inbox.key,
      requests: confirms.requests,
      restores: restores.requests,
      savedCount: vault.items.filter((i) => i.kind === 'dashcam_recovery').length,
      // Only what the published key opens: an older sending cannot be saved from here.
      waiting: privateItem && inbox.key ? inbox.rows.filter((r) => r.key_id === inbox.key?.key_id) : [],
    })
  }, [])

  useEffect(() => {
    if (VAULT_INBOX_ENABLED || VAULT_RESTORE_ENABLED) void load()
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
    setRestore(undefined)
    if (!loaded || !codeComplete) return
    void findCarRequest(loaded.requests, code).then((found) => {
      if (!cancelled) setRequest(found)
    })
    void findRestoreRequest(loaded.restores, code).then((found) => {
      if (!cancelled) setRestore(found)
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

  function permissionFirst(l: Loaded) {
    return (
      <>
        <p className={styles.text}>
          {l.keys.length === 0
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
  }

  function body() {
    if (!VAULT_INBOX_ENABLED && !VAULT_RESTORE_ENABLED)
      return <Alert type="warning">Recibir la clave desde el auto no está disponible en este momento.</Alert>
    if (typeof outcome === 'object' && outcome?.kind === 'sent')
      return (
        <>
          <Alert type="success">{restoreOutcomeText(outcome.result)}</Alert>
          {bovedaLink}
        </>
      )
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
    // The permission for the car's sendings is what a confirmation needs; a request for the saved keys needs only a passkey.
    if (!ready && !(VAULT_RESTORE_ENABLED && loaded.keys.length > 0)) return permissionFirst(loaded)
    if (codeComplete && restore && user)
      return (
        <CarRestorePanel
          user={{ id: user.id, name: user.email ?? 'WikiVigo' }}
          keys={loaded.keys}
          privateItem={loaded.privateItem}
          savedCount={loaded.savedCount}
          waiting={loaded.waiting}
          request={restore}
          code={code}
          prfUsable={support !== 'unsupported'}
          onError={setError}
          onOutcome={(o) => {
            setCode('')
            setOutcome(o.kind === 'rejected' ? 'rejected' : o)
          }}
        />
      )
    if (codeComplete && request && !ready) return permissionFirst(loaded)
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
    if (codeComplete && (request === undefined || restore === undefined)) return <p className={formStyles.hint}>Buscando el pedido…</p>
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
        title={VAULT_RESTORE_ENABLED ? 'Pedido del auto' : 'Confirmar desde el auto'}
        subtitle={
          VAULT_RESTORE_ENABLED
            ? 'Cuando la pantalla del auto necesita tu Bóveda, lo confirmás desde el teléfono: para guardar una clave que envía, o para recibir la que ya guardaste.'
            : 'La primera vez que la pantalla del auto envía una clave de privacidad, confirmás desde el teléfono que va a tu Bóveda.'
        }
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

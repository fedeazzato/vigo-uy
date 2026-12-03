import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle, Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import RecoveryWordsForm from '../components/RecoveryWordsForm'
import RecoveryWordsGrid from '../components/RecoveryWordsGrid'
import { useAuth } from '../context/AuthContext'
import {
  deleteDashcamKey,
  deleteInboxKey,
  deleteInboxRow,
  deleteVaultItem,
  fetchCarConfirms,
  fetchInbox,
  fetchVault,
  rejectCarConfirm,
  type InboxSnapshot,
  type VaultSnapshot,
} from '../lib/vault/vaultApi'
import { VAULT_INBOX_ENABLED } from '../lib/vault/inboxFlag'
import { MAX_DASHCAM_KEYS, MAX_WAITING_SENDINGS } from '../lib/vault/limits'
import { detectPrfSupport, PRF_UNSUPPORTED_MESSAGE, type PrfSupport } from '../lib/vault/webauthn'
import {
  MAX_LABEL_LENGTH,
  deleteStoredItems,
  enableInbox,
  importInbox,
  enrolPasskey,
  guessDeviceLabel,
  removePasskey,
  revealSecret,
  saveDashcamKey,
  saveSecret,
  type DashcamKeyResult,
  type VaultUser,
} from '../lib/vault/vault'
import { SECRET_INPUT_PROPS } from '../lib/vault/secretInput'
import { generatePassphrase, passphraseError } from '../lib/vault/passphrase'
import type { VaultPlaintext } from '../lib/vault/envelope'
import { formatTimestampDate } from '../lib/carLink'
import { VAULT_KEY } from '../lib/credentials'
import type { VaultCarConfirmRow, VaultInboxRow, VaultItemKind, VaultItemRow, VaultKeyRow } from '../types'
import styles from './VaultPage.module.css'
import formStyles from '../styles/formControls.module.css'
import { confirmDialog } from '../lib/confirmDialog'

// "Bóveda" (specs/secret-vault.md R6, specs/vault-keys.md): the privacy keys
// (24 words each) and the settings-backup passphrase, end-to-end encrypted with a key that only
// the owner's passkeys (WebAuthn PRF) can unwrap. Plaintext lives only in
// this page's state, only while needed: revealed values disappear after two
// minutes, when the page is hidden and on unmount; inputs are emptied after
// saving. Nothing here logs or sends a plaintext value.

const REVEAL_MS = 2 * 60 * 1000

const COPY_WARNING =
  'Copiado. Lo copiado queda en el portapapeles: otras apps pueden leerlo. Pegalo donde lo necesites y después copiá otra cosa.'

interface Shared {
  user: VaultUser
  keys: VaultKeyRow[]
  items: VaultItemRow[]
  /** False when the browser cannot do PRF: nothing that needs a passkey is offered. */
  prfUsable: boolean
  busy: boolean
  setBusy: (busy: boolean) => void
  reload: () => Promise<void>
  markUnsupported: () => void
}

/** A revealed secret that clears itself after REVEAL_MS and when the page is hidden. */
function useRevealed() {
  const [value, setValue] = useState<VaultPlaintext | null>(null)
  const clear = useCallback(() => setValue(null), [])
  useEffect(() => {
    if (value === null) return
    const timer = setTimeout(clear, REVEAL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') clear()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', clear)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', clear)
    }
  }, [value, clear])
  return [value, setValue, clear] as const
}

function useFeedback() {
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const reset = useCallback(() => {
    setError(null)
    setMessage(null)
  }, [])
  return { error, message, setError, setMessage, reset }
}

function Feedback({ error, message }: { error: string | null; message: string | null }) {
  return (
    <>
      {error && <Alert type="danger">{error}</Alert>}
      {message && <Alert type="success">{message}</Alert>}
    </>
  )
}

async function copySecret(value: string): Promise<string | null> {
  try {
    await navigator.clipboard.writeText(value)
    return null
  } catch {
    return 'No se pudo copiar. Seleccioná el texto y copialo a mano.'
  }
}

function itemOf(items: VaultItemRow[], kind: VaultItemKind): VaultItemRow | undefined {
  return items.find((i) => i.kind === kind)
}

function timeOfDay(timestamp: string): string {
  const d = new Date(timestamp)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function savedKeyMessage(result: DashcamKeyResult): string {
  if (result.alreadySaved) return 'Esa clave ya estaba guardada.'
  return result.hasOthers ? 'Clave guardada. Las anteriores se conservaron.' : 'Clave guardada cifrada en la Bóveda.'
}

// ── Llaves de la Bóveda ─────────────────────────────────────────────────────────

function KeysCard({ shared }: { shared: Shared }) {
  const { keys, items } = shared
  const [label, setLabel] = useState(() => guessDeviceLabel())
  const fb = useFeedback()
  const orphan = keys.length === 0 && items.length > 0

  async function enrol() {
    fb.reset()
    shared.setBusy(true)
    const result = await enrolPasskey(shared.user, label, keys)
    shared.setBusy(false)
    if (result.error) {
      fb.setError(result.error)
      if (result.error === PRF_UNSUPPORTED_MESSAGE) shared.markUnsupported()
      return
    }
    fb.setMessage(
      keys.length === 0
        ? '¡Listo! La Bóveda quedó activada con esta llave.'
        : 'Llave agregada: desde ahora también abre la Bóveda.'
    )
    await shared.reload()
  }

  async function remove(key: VaultKeyRow) {
    const last = keys.length === 1
    const question = last
      ? `¿Quitar «${key.label}», tu única llave? Sin llaves nadie puede abrir la Bóveda, así que también se borra lo guardado (todas las claves de privacidad y la clave de respaldo).${
          VAULT_INBOX_ENABLED
            ? ' Lo que el auto envió y no guardaste tampoco se va a poder abrir, y ningún auto podrá mandarte claves de privacidad hasta que vuelvas a activar «Recibir la clave desde el auto».'
            : ''
        } La clave de privacidad que usa hoy el auto sigue en él; las anteriores, solo donde las hayas anotado.`
      : `¿Quitar «${key.label}»? Ese dispositivo ya no va a poder abrir la Bóveda; tus otras llaves siguen funcionando.`
    if (!(await confirmDialog(question))) return
    fb.reset()
    shared.setBusy(true)
    const result = await removePasskey(key, keys, items)
    shared.setBusy(false)
    if (result.error) {
      fb.setError(result.error)
      return
    }
    fb.setMessage(`«${key.label}» se quitó de la Bóveda.`)
    await shared.reload()
  }

  async function wipe() {
    if (!(await confirmDialog('¿Borrar lo guardado? Sin una llave no se puede abrir y no hay forma de recuperarlo.')))
      return
    fb.reset()
    shared.setBusy(true)
    const result = await deleteStoredItems(items)
    shared.setBusy(false)
    if (result.error) {
      fb.setError(result.error)
      return
    }
    fb.setMessage('Se borró lo guardado. Ya podés activar la Bóveda de nuevo.')
    await shared.reload()
  }

  return (
    <Card>
      <CardTitle icon={VAULT_KEY.icon}>{VAULT_KEY.listTitle}</CardTitle>
      <Feedback error={fb.error} message={fb.message} />

      {orphan ? (
        <>
          <Alert type="danger">
            Hay datos guardados en la Bóveda pero ninguna llave que los abra (se quitaron todas). No se pueden
            recuperar: borralos para empezar de nuevo. La clave de privacidad que usa hoy el auto sigue en él.
          </Alert>
          <button
            type="button"
            className={styles.dangerBtn}
            onClick={() => void wipe()}
            disabled={shared.busy}
          >
            Borrar lo guardado
          </button>
        </>
      ) : keys.length === 0 ? (
        <p className={styles.text}>
          La Bóveda se abre con una <strong>llave de la Bóveda</strong>: la huella, el rostro o el bloqueo de
          pantalla de tu teléfono. No hay contraseña que recordar.
        </p>
      ) : (
        <ul className={styles.keyList} aria-label={VAULT_KEY.listTitle}>
          {keys.map((k) => (
            <li key={k.credential_id} className={styles.keyRow}>
              <span className={styles.keyInfo}>
                <span className={styles.keyName}>{k.label}</span>
                <span className={styles.meta}>Agregada el {formatTimestampDate(k.created_at)}</span>
              </span>
              <button
                type="button"
                className={styles.dangerBtn}
                onClick={() => void remove(k)}
                disabled={shared.busy}
                aria-label={`Quitar ${k.label}`}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}

      {!orphan && <p className={styles.hint}>{VAULT_KEY.notTheSame}</p>}

      {keys.length === 1 && (
        <Alert type="info">
          Tenés una sola llave. Agregá otra en otro dispositivo (otro teléfono, una tablet o una llave de
          seguridad): si perdés este, es la única forma de volver a abrir la Bóveda.
        </Alert>
      )}

      {!orphan && shared.prfUsable && (
        <div className={styles.enrol}>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="vault-key-label">
              Nombre de este dispositivo
            </label>
            <input
              id="vault-key-label"
              type="text"
              className={formStyles.input}
              value={label}
              maxLength={MAX_LABEL_LENGTH}
              onChange={(e) => setLabel(e.target.value)}
              autoComplete="off"
            />
            <span className={formStyles.hint}>
              Así lo vas a ver en esta lista. No pongas datos personales.
            </span>
          </div>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => void enrol()}
            disabled={shared.busy}
          >
            {keys.length === 0 ? 'Activar con huella o rostro' : 'Agregar otro dispositivo'}
          </button>
          {keys.length > 0 && (
            <p className={formStyles.hint}>
              Para sumar otro teléfono, abrí WikiVigo en ese teléfono con tu cuenta y tocá «Agregar otro
              dispositivo»: primero confirmás con una llave que ya funciona (si está en otro teléfono, el
              navegador muestra un QR para usarla) y después se crea la nueva.
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

// ── Claves de privacidad (specs/vault-keys.md) ──────────────────────────────

function DashcamCard({ shared }: { shared: Shared }) {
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

// ── Un pedido del auto (specs/vault-find-key.md R3) ─────────────────────────

/** A screen that waits for the owner's confirmation, at the top of the page: its code expires in minutes. */
function CarRequestsCard() {
  const [requests, setRequests] = useState<VaultCarConfirmRow[]>([])
  const fb = useFeedback()

  // Nothing is said when the list cannot be read (as before 0093): the card only speaks of a request that is there.
  const load = useCallback(async () => {
    const r = await fetchCarConfirms()
    setRequests(r.requests)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function reject(request: VaultCarConfirmRow) {
    fb.reset()
    const r = await rejectCarConfirm(request.id)
    if (r.error) fb.setError(r.error)
    else fb.setMessage('Pedido rechazado: no se envió nada. Si no reconocés esa pantalla, desconectala en Mi Vigo.')
    await load()
  }

  if (requests.length === 0 && !fb.error && !fb.message) return null
  return (
    <Card>
      <CardTitle icon="screen">Tu auto espera tu confirmación</CardTitle>
      <Feedback error={fb.error} message={fb.message} />
      {requests.map((r) => (
        <div key={r.id} className={styles.revealed}>
          <p className={styles.text}>
            {r.car_devices ? `La pantalla «${r.car_devices.name}»` : 'El auto'} pide que confirmes tu Bóveda antes
            de enviarle una clave de privacidad. Escaneá el código que muestra, o escribilo acá.
          </p>
          <div className={styles.actions}>
            <Link to="/mi-vigo/boveda/auto" className={styles.primaryLink}>
              Escribir el código
            </Link>
            <button type="button" className={styles.secondaryBtn} onClick={() => void reject(r)}>
              No fui yo
            </button>
          </div>
        </div>
      ))}
    </Card>
  )
}

// ── Recibir la clave desde el auto (inbox, specs/vault-onboarding.md Phase C) ──

function InboxCard({ shared }: { shared: Shared }) {
  const [inbox, setInbox] = useState<InboxSnapshot | null>(null)
  const fb = useFeedback()
  const canUse = shared.prfUsable && shared.keys.length > 0
  const privateItem = itemOf(shared.items, 'vault_inbox_private_key')
  /** Sendings made to the current inbox key: the ones the server counts. */
  const waiting = inbox?.rows.filter((r) => r.key_id === inbox.key?.key_id).length ?? 0
  /** Of those, the ones a new inbox key would close; with the private half gone they cannot be opened anyway. */
  const openable = privateItem ? waiting : 0

  const { setError } = fb // stable (useState setter); `fb` itself is a new object on every render
  const load = useCallback(async () => {
    const r = await fetchInbox()
    if (r.error) setError(r.error)
    setInbox({ key: r.key, rows: r.rows })
  }, [setError])

  // Also when the passkeys change: removing the last one withdraws the key (#39), and the card must say so.
  const passkeyCount = shared.keys.length
  useEffect(() => {
    void load()
  }, [load, passkeyCount])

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

  /** A key left published with no passkey to open the vault (before #39, or removed from another tab): stop the car sending to it. */
  const stranded = inbox?.key != null && shared.keys.length === 0

  async function stopReceiving() {
    fb.reset()
    shared.setBusy(true)
    const r = await deleteInboxKey()
    shared.setBusy(false)
    if (r.error) fb.setError(r.error)
    else fb.setMessage('Listo: ningún auto puede enviar claves de privacidad a tu Bóveda hasta que vuelvas a activarlo.')
    await load()
  }

  async function importRow(row: VaultInboxRow) {
    if (!privateItem) {
      fb.setError(
        'Falta el permiso del envío: tocá de nuevo «Permitir que el auto envíe la clave» y pedile al auto que lo envíe otra vez.'
      )
      return
    }
    fb.reset()
    shared.setBusy(true)
    const r = await importInbox(shared.user, shared.keys, privateItem, row, inbox?.rows)
    shared.setBusy(false)
    if (r.error) fb.setError(r.error)
    else fb.setMessage(savedKeyMessage(r))
    await shared.reload()
    await load()
  }

  async function discard(row: VaultInboxRow) {
    if (
      !(await confirmDialog(
        '¿Descartar este envío? Si es la única copia de esa clave, las grabaciones hechas con ella no se van a poder abrir después de un reinicio de fábrica, salvo que la tengas en papel.',
        { confirmLabel: 'Descartar', cancelLabel: 'No descartar', danger: true }
      ))
    )
      return
    fb.reset()
    const r = await deleteInboxRow(row.id)
    if (r.error) fb.setError(r.error)
    await load()
  }

  return (
    <Card>
      <CardTitle icon="download">Recibir la clave desde el auto</CardTitle>
      <p className={styles.text}>
        Así el auto envía tu clave de privacidad directo a tu Bóveda, sin escribir nada. Viaja cifrada: WikiVigo
        no puede leerla. Lo que llega se guarda junto a las claves que ya tenés: ninguna se reemplaza.
      </p>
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
      {stranded && (
        <>
          <Alert type="warning">
            El envío desde el auto sigue activado, pero la Bóveda ya no tiene ninguna llave que la abra: lo que el auto
            mande no se podría leer. Dejá de recibir desde el auto; no se borra nada y lo podés volver a activar cuando
            tengas una llave de la Bóveda.
          </Alert>
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} onClick={() => void stopReceiving()} disabled={shared.busy}>
              Dejar de recibir desde el auto
            </button>
          </div>
        </>
      )}
      {waiting >= MAX_WAITING_SENDINGS && (
        <Alert type="warning">
          Hay {waiting} envíos sin guardar, el máximo. El auto no puede enviar otro hasta que guardes o descartes
          alguno.
        </Alert>
      )}
      <Feedback error={fb.error} message={fb.message} />
      {inbox?.rows.map((row) => (
        <div key={row.id} className={styles.revealed}>
          <span className={styles.meta}>
            {row.car_devices ? `La pantalla «${row.car_devices.name}»` : 'El auto'} envió una clave de privacidad el{' '}
            {formatTimestampDate(row.created_at)} a las {timeOfDay(row.created_at)}.
            {inbox.key && row.key_id !== inbox.key.key_id
              ? ' Es de antes de la última renovación del permiso: ya no se debería poder abrir.'
              : ''}
          </span>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => void importRow(row)}
              disabled={!canUse || shared.busy}
            >
              Guardar en la Bóveda
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => void discard(row)}
              disabled={shared.busy}
            >
              Descartar
            </button>
          </div>
        </div>
      ))}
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

// ── Clave de respaldo de ajustes ─────────────────────────────────────────────

function PassphraseCard({ shared }: { shared: Shared }) {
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

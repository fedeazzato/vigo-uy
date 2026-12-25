import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Alert, Card, CardTitle } from './UI'
import { useAuth } from '../context/AuthContext'
import { useAccountExport } from '../lib/useAccountExport'
import { CONFIRM_WORD, deleteMyAccount, deletionLines, fetchDeletionSummary, type DeletionSummary } from '../lib/accountDeletion'
import { carLicenseLines, deletedLicenseLines, fetchLicenseFates, type LicenseFates } from '../lib/myLicenses'
import { trackBusy } from '../lib/pwaUpdate'
import formStyles from '../styles/formControls.module.css'
import styles from './AccountDeletionCard.module.css'

type Step =
  | { kind: 'idle' }
  | { kind: 'counting' }
  | { kind: 'not_ready' }
  | { kind: 'error' }
  | { kind: 'blocked'; others: number }
  | { kind: 'review'; summary: DeletionSummary; licenses: LicenseFates | null }
  | { kind: 'done' }

const FAILED = 'No pudimos borrar tu cuenta. No se borró nada; probá de nuevo en un rato.'
const NOT_READY = 'Borrar la cuenta todavía no está disponible. Mientras tanto podés descargar tus datos.'
const SIGN_OUT_DELAY_MS = 2500

const blockedText = (others: number) =>
  `Administrás una familia con ${others === 1 ? '1 persona más' : `${others} personas más`}. Antes de borrar tu cuenta, pasale la administración a alguien.`

// «Borrar mi cuenta» (Mi Vigo › Cuenta, issue #216, specs/account-deletion.md): the export first, then what goes with its counts, the
// family rule (an administrator with members hands the family over first) and a confirmation that asks to type a word shown on the
// screen (lead, 2026-12-18: no extra code). What happens to the licenses (specs/licenses.md) is said only while they are in use. The Edge Function deletes the account; the session is then closed here.
export default function AccountDeletionCard() {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const exporter = useAccountExport()
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const [typed, setTyped] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(() => () => {
    if (timer.current != null) window.clearTimeout(timer.current)
  }, [])

  async function count() {
    setStep({ kind: 'counting' })
    setFailure(null)
    const [result, licenses] = await Promise.all([fetchDeletionSummary(), fetchLicenseFates()])
    if (result.state === 'not_ready') setStep({ kind: 'not_ready' })
    else if (result.state === 'error') setStep({ kind: 'error' })
    else if (result.summary.blocked) setStep({ kind: 'blocked', others: result.summary.family.others })
    else setStep({ kind: 'review', summary: result.summary, licenses })
  }

  async function confirm() {
    if (typed.trim().toUpperCase() !== CONFIRM_WORD || deleting) return
    setDeleting(true)
    setFailure(null)
    const result = await trackBusy(deleteMyAccount())
    setDeleting(false)
    if (result.ok) {
      setStep({ kind: 'done' })
      timer.current = window.setTimeout(() => {
        void signOut().finally(() => navigate('/', { replace: true }))
      }, SIGN_OUT_DELAY_MS)
      return
    }
    if (result.error === 'admin_with_members') void count()
    else setFailure(result.error === 'not_ready' ? NOT_READY : FAILED)
  }

  const exportButton = (
    <button type="button" className={styles.textButton} onClick={() => void exporter.start()} disabled={exporter.busy}>
      {exporter.busy ? 'Preparando tus datos…' : 'Descargar mis datos primero'}
    </button>
  )

  if (step.kind === 'done') {
    return (
      <Card>
        <CardTitle icon="warning">Borrar mi cuenta</CardTitle>
        <Alert type="success">Tu cuenta se borró. Cerramos la sesión.</Alert>
      </Card>
    )
  }

  const matches = typed.trim().toUpperCase() === CONFIRM_WORD
  return (
    <Card>
      <CardTitle icon="warning">Borrar mi cuenta</CardTitle>
      <p className={styles.text}>
        Se borran tu perfil, tu Bóveda, lo que mandó tu auto y lo que publicaste (viajes, service, repuestos). Antes de confirmar te
        mostramos cuántos de cada uno. No se puede deshacer.
      </p>
      {exportButton}
      {exporter.savedAs && !exporter.busy && <Alert type="success">Listo: se descargó «{exporter.savedAs}».</Alert>}
      {exporter.error && <Alert type="danger">{exporter.error}</Alert>}

      {step.kind === 'idle' && (
        <button type="button" className={styles.dangerButton} onClick={() => void count()}>
          Borrar mi cuenta…
        </button>
      )}
      {step.kind === 'counting' && <p className={styles.text}>Contando lo que tenés guardado…</p>}
      {step.kind === 'not_ready' && <Alert type="info">{NOT_READY}</Alert>}
      {step.kind === 'error' && (
        <>
          <Alert type="danger">No pudimos contar lo que tenés guardado. Probá de nuevo en un rato.</Alert>
          <button type="button" className={styles.dangerButton} onClick={() => void count()}>
            Borrar mi cuenta…
          </button>
        </>
      )}
      {step.kind === 'blocked' && (
        <>
          <Alert type="warning">{blockedText(step.others)}</Alert>
          <Link to="/mi-vigo/familia" className={styles.secondaryLink}>
            Ir a Mi familia
          </Link>
        </>
      )}
      {step.kind === 'review' && (
        <div className={styles.review}>
          <p className={styles.reviewTitle}>Se borra para siempre:</p>
          <ul className={styles.list}>
            {[...deletionLines(step.summary), ...deletedLicenseLines(step.licenses)].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {step.summary.car === null && step.summary.family.others > 0 && (
            <p className={styles.text}>
              Los datos del auto quedan con tu familia ({step.summary.family.others === 1 ? '1 persona' : `${step.summary.family.others} personas`}).
            </p>
          )}
          {carLicenseLines(step.licenses).map((line) => (
            <p key={line} className={styles.text}>
              {line}
            </p>
          ))}
          <div className={formStyles.field}>
            <label htmlFor="account-delete-word" className={formStyles.label}>
              Para confirmar, escribí {CONFIRM_WORD}
            </label>
            <input
              id="account-delete-word"
              className={formStyles.input}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </div>
          {failure && <Alert type="danger">{failure}</Alert>}
          <div className={styles.actions}>
            <button type="button" className={styles.dangerButton} onClick={() => void confirm()} disabled={!matches || deleting}>
              {deleting ? 'Borrando…' : 'Borrar mi cuenta para siempre'}
            </button>
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                setStep({ kind: 'idle' })
                setTyped('')
                setFailure(null)
              }}
              disabled={deleting}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </Card>
  )
}

import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Alert, Card, CardTitle, Skeleton } from '../components/UI'
import { useAuth } from '../context/AuthContext'
import { answerPinRequest, fetchPinRequest, type PinRequest } from '../lib/carPin'
import styles from './SellCar.module.css'

// The page of the car's QR code (specs/car-pin-confirm.md, issue #272): a first or a forgotten PIN is confirmed here. RequireAuth keeps the ?c=
// across the login. It is only read when the page opens, and answered only with a button.
export default function CarPinPage() {
  const [params] = useSearchParams()
  const { user, signOutHere } = useAuth()
  const code = params.get('c') ?? ''
  // another request, or another account in this browser, starts again: what one account was told is never shown to the next
  return <Confirmation key={`${user?.id} ${code}`} code={code} email={user?.email ?? null} signOutHere={signOutHere} />
}

interface ConfirmationProps {
  code: string
  email: string | null
  signOutHere: () => Promise<{ error: Error | null }>
}

function Confirmation({ code, email, signOutHere }: ConfirmationProps) {
  const [request, setRequest] = useState<PinRequest | undefined>(code ? undefined : { state: 'gone' })
  const [busy, setBusy] = useState(false)
  const [answered, setAnswered] = useState<'accepted' | 'refused' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (!code) return
    let cancelled = false
    void fetchPinRequest(code).then((r) => !cancelled && setRequest(r))
    return () => {
      cancelled = true
    }
  }, [code])

  async function answer(accept: boolean) {
    setBusy(true)
    setProblem(null)
    const r = await answerPinRequest(code, accept)
    setBusy(false)
    if (r === 'ok') setAnswered(accept ? 'accepted' : 'refused')
    else if (r === 'error') setProblem('No se pudo guardar tu respuesta. Revisá tu conexión y probá de nuevo.')
    else setRequest({ state: r })
  }

  async function retry() {
    setRequest(undefined)
    setRequest(await fetchPinRequest(code))
  }

  // signed out, RequireAuth sends the page to the login, which comes back here
  async function changeAccount() {
    setBusy(true)
    setProblem(null)
    const { error } = await signOutHere()
    if (!error) return
    setBusy(false)
    setProblem('No pudimos cerrar la sesión. Revisá tu conexión y probá de nuevo.')
  }

  return (
    <div className={styles.page}>
      <AreaHeader icon="screen" title="PIN del auto" />
      {problem && <Alert type="danger">{problem}</Alert>}
      {request === undefined && (
        <Card>
          <Skeleton lines={3} />
        </Card>
      )}
      {request?.state === 'open' && !answered && (
        <Card>
          <CardTitle>¿Elegir un PIN nuevo en «{request.name}»?</CardTitle>
          {request.facts && <p className={styles.text}>{request.facts}</p>}
          <p className={styles.text}>Aceptá solo si estás frente al auto.</p>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={() => void answer(true)} disabled={busy}>
              Aceptar
            </button>
            <button type="button" className={styles.secondary} onClick={() => void answer(false)} disabled={busy}>
              No fui yo
            </button>
          </div>
          <p className={styles.note}>El PIN se elige en la pantalla del auto. WikiVigo no lo recibe.</p>
        </Card>
      )}
      {answered === 'accepted' && <Alert type="success">Listo. Elegí el PIN nuevo en la pantalla del auto.</Alert>}
      {answered === 'refused' && <Alert type="success">Listo. El auto no va a cambiar el PIN.</Alert>}
      {request?.state === 'not_yours' && (
        <Card>
          <CardTitle>Esta cuenta no puede confirmarlo</CardTitle>
          <p className={styles.text}>
            Solo puede hacerlo quien administra la familia del auto, o alguien de esa familia con permiso para controlarlo.
          </p>
          {email && <p className={styles.text}>Entraste como {email}.</p>}
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={() => void changeAccount()} disabled={busy}>
              Usar otra cuenta
            </button>
          </div>
        </Card>
      )}
      {request?.state === 'gone' && (
        <Alert type="info">Este pedido ya no está vigente. Si todavía querés elegir un PIN nuevo, pedí otro código en la pantalla del auto.</Alert>
      )}
      {request?.state === 'error' && (
        <Card>
          <Alert type="warning">No pudimos leer el pedido del auto. Revisá tu conexión y probá de nuevo.</Alert>
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={() => void retry()}>
              Probar de nuevo
            </button>
          </div>
        </Card>
      )}
    </div>
  )
}

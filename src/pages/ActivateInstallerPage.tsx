import { useEffect, useRef, useState } from 'react'
import AreaHeader from '../components/AreaHeader'
import { Alert, Card, CardTitle, Skeleton } from '../components/UI'
import {
  agoInWords,
  carsLine,
  releasedLines,
  checkRequestCode,
  dateInWords,
  fetchMyActivation,
  issuedMessage,
  linkConsentMessage,
  recordLinkConsent,
  requestInstallCode,
  requestLinkedInstallCode,
  type IssueResult,
  type MyActivation,
} from '../lib/installerActivation'
import formStyles from '../styles/formControls.module.css'
import styles from './ActivateInstallerPage.module.css'

// «Activar el instalador» (specs/installer-activation.md, #154; the contract is the installer's, vigo-hack #722). The installer
// shows a REQUEST CODE for the car it is connected to; the tester pastes it here, signed in with their own account, and gets an
// INSTALL CODE for that one car to paste back into the installer. Only accounts on the allow list get codes: the rest see a plain
// notice. The page never sees a car id: the request code is an opaque string to the site. The installer opens this address
// (`#/mi-vigo/activar-instalador`) from its «Abrir WikiVigo» button, so the path is part of the contract.
// 0103 (issue #202): a checkbox, on by default, records the consent that the car's screen connects to this account's vehicle by itself
// (specs/installer-activation.md, "Connect the screen"). It is sent right after the install code is issued, for the same request code.

const NOT_ALLOWED = 'Tu cuenta todavía no está habilitada para el instalador. Escribinos para pedir acceso.'
const REVOKED = 'Tu acceso al instalador está suspendido. Escribinos si creés que es un error.'

type Issued = Extract<IssueResult, { ok: true }>

export default function ActivateInstallerPage() {
  const [mine, setMine] = useState<MyActivation | null | undefined>(undefined)
  const [request, setRequest] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [linkedProblem, setLinkedProblem] = useState<string | null>(null)
  const [issued, setIssued] = useState<Issued | null>(null)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const [linkScreen, setLinkScreen] = useState(true)
  const [linkLine, setLinkLine] = useState<string | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    void fetchMyActivation().then((m) => {
      if (!cancelled) setMine(m)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // The answer is announced and the keyboard lands on it.
  useEffect(() => {
    if (issued) resultRef.current?.focus()
  }, [issued])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setProblem(null)
    setCopied(null)
    setLinkLine(null)
    const local = await checkRequestCode(request)
    if (local && !local.ok) {
      setProblem(local.message)
      return
    }
    setBusy(true)
    const asked = request
    const result = await requestInstallCode(asked)
    if (!result.ok) {
      setBusy(false)
      setProblem(result.message)
      return
    }
    // The consent goes right after the code (it needs the code issued a moment ago). Unticked, an earlier consent for this car is
    // withdrawn and nothing is said.
    const consent = await recordLinkConsent(asked, linkScreen)
    setBusy(false)
    setLinkLine(linkScreen ? linkConsentMessage(consent) : null)
    setIssued(result)
    setRequest('')
    // the limit changed: read it again (a failed read leaves what was shown)
    void fetchMyActivation().then((m) => m && setMine(m))
  }

  // «Pedir un código nuevo para mi auto vinculado»: nothing is pasted; the car is the one linked to this account (specs/installer-activation.md)
  async function reissueLinked() {
    if (busy) return
    setProblem(null)
    setLinkedProblem(null)
    setCopied(null)
    setLinkLine(null)
    setBusy(true)
    const result = await requestLinkedInstallCode()
    setBusy(false)
    if (!result.ok) {
      setLinkedProblem(result.message)
      return
    }
    setIssued(result)
    void fetchMyActivation().then((m) => m && setMine(m))
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }

  const blocked = mine?.allowed === false ? NOT_ALLOWED : mine?.allowed && mine.revoked ? REVOKED : null
  const cars =
    issued?.carsUsed != null && issued.maxCars != null
      ? carsLine(issued.carsUsed, issued.maxCars)
      : mine?.allowed && !mine.revoked
        ? carsLine(mine.carsUsed, mine.maxCars)
        : null

  return (
    <div>
      <AreaHeader
        backTo="/mi-vigo/preparar"
        backLabel="Preparar mi Vigo"
        icon="maintenance"
        title="Activar el instalador"
        subtitle="Para instalar en tu auto necesitás un código de WikiVigo. Es un paso que se hace una sola vez por auto."
      />
      {mine === undefined && <Skeleton lines={3} />}
      {blocked && <Alert type="warning">{blocked}</Alert>}

      {mine?.allowed && !blocked && mine.linkedCar && (
        <Card>
          <CardTitle>Tu auto vinculado</CardTitle>
          <p className={styles.meta}>
            {mine.linkedCar.known ? 'Tu auto está activado y vinculado.' : 'Tu auto está vinculado a tu cuenta, pero todavía no lo activaste.'}
            {mine.linkedCar.lastSeenAt ? ` Lo vimos ${agoInWords(mine.linkedCar.lastSeenAt)}.` : ''}
          </p>
          <p className={styles.note}>
            No hace falta pegar nada: pedimos el código para ese auto. Cuenta como el mismo auto, no como uno más.
          </p>
          <div className={styles.actions}>
            <button type="button" className={formStyles.submitBtnCompact} onClick={() => void reissueLinked()} disabled={busy}>
              {busy ? 'Pidiendo…' : mine.linkedCar.known ? 'Pedir un código nuevo para mi auto vinculado' : 'Pedir el código para mi auto vinculado'}
            </button>
          </div>
          {linkedProblem && (
            <p className={formStyles.hintWarning} role="alert">
              {linkedProblem}
            </p>
          )}
        </Card>
      )}

      {mine !== undefined && !blocked && (
        <Card>
          <CardTitle step={1}>Pegá el código de pedido</CardTitle>
          <p className={styles.meta}>
            En el instalador, copiá el «Código de pedido» de tu auto y pegalo acá. Después copiá el código de instalación que te
            damos y pegalo en el instalador.
          </p>
          <form onSubmit={(e) => void submit(e)} noValidate>
            <div className={styles.field}>
              <label className={formStyles.label} htmlFor="activation-request">
                Código de pedido
              </label>
              <input
                id="activation-request"
                className={`${formStyles.input} ${styles.requestInput}`}
                value={request}
                onChange={(e) => setRequest(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? 'activation-problem' : 'activation-help'}
                placeholder="ABCD-EFGH-IJKL-MNOP-QRST"
              />
              {problem ? (
                <p id="activation-problem" className={formStyles.hintWarning} role="alert">
                  {problem}
                </p>
              ) : (
                <p id="activation-help" className={formStyles.hint}>
                  Son 20 letras y números, en grupos de cuatro. Si lo copiás desde el instalador no hace falta escribir nada.
                </p>
              )}
            </div>
            <label className={styles.consent}>
              <input type="checkbox" checked={linkScreen} onChange={(e) => setLinkScreen(e.target.checked)} />
              <span>
                Conectar la pantalla de este auto a mi Vigo en WikiVigo
                <span className={styles.consentHint}>
                  Se conecta sola la primera vez que tenga internet, sin escanear ningún código. Vale una sola vez, durante 48 horas.
                </span>
              </span>
            </label>
            <div className={styles.actions}>
              <button type="submit" className={formStyles.submitBtnCompact} disabled={busy || !request.trim()}>
                {busy ? 'Pidiendo…' : 'Pedir código'}
              </button>
            </div>
          </form>
          {cars && <p className={styles.note}>{cars}</p>}
          {mine?.allowed &&
            !mine.revoked &&
            releasedLines(mine.cars).map((line, i) => (
              <p key={i} className={styles.note}>
                {line}
              </p>
            ))}
        </Card>
      )}

      {issued && !blocked && (
        <Card>
          <CardTitle step={2}>Tu código de instalación</CardTitle>
          <div ref={resultRef} tabIndex={-1} role="status">
            <p className={styles.meta}>{issuedMessage(issued.expires)}</p>
            <code className={styles.code} aria-label="Código de instalación">
              {issued.code}
            </code>
            {linkLine && <p className={styles.note}>{linkLine}</p>}
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.secondaryBtn} onClick={() => void copy(issued.code)}>
              Copiar
            </button>
          </div>
          <p role="status" className={copied === 'no' ? formStyles.hintWarning : formStyles.hint}>
            {copied === 'yes' && 'Copiado.'}
            {copied === 'no' && 'No se pudo copiar. Seleccioná el código y copialo a mano.'}
          </p>
          <p className={styles.note}>
            Este código sirve para un solo auto, el que mostró ese código de pedido, y es personal: no lo compartas. Vence el{' '}
            {dateInWords(issued.expires)}. Si vence o lo perdés, pedí uno nuevo con el mismo código de pedido: no cuenta como un
            auto más.
          </p>
        </Card>
      )}
    </div>
  )
}

import { useState, useEffect, FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { PageHeader, Card, Alert } from '../components/UI'
import { TurnstileWidget, TURNSTILE_ENABLED } from '../components/TurnstileWidget'
import { useAuth } from '../context/AuthContext'
import { errorCode } from '../lib/errorCode'
import { toFriendlyError } from '../lib/errors'
import { LOGIN_PASSKEY } from '../lib/credentials'
import styles from './LoginPage.module.css'
import formStyles from '../styles/formControls.module.css'
import GlossaryLink from '../components/GlossaryLink'
import { InlineIcon } from '../components/InlineIcon'

const RESEND_COOLDOWN_SECONDS = 60
// How long the Cloudflare check may take before the page stops saying «Verificando…» and offers a retry (issue #87).
export const CAPTCHA_WAIT_MS = 20_000

type Step = 'email' | 'code'

export default function LoginPage() {
  const { sendOtp, verifyOtp, status, passkeysSupported, signInWithPasskey } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  // Where RequireAuth bounced the user from, if anywhere; go back there
  // after signing in instead of always landing on Mi actividad.
  const from = (location.state as { from?: string } | null)?.from

  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [passkeyPending, setPasskeyPending] = useState(false)

  const [emailInput, setEmailInput] = useState('')
  const [codeInput, setCodeInput] = useState('')
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [turnstileKey, setTurnstileKey] = useState(0)
  // The check errored or never produced a token within CAPTCHA_WAIT_MS: show a way out instead of waiting forever.
  const [captchaFailed, setCaptchaFailed] = useState(false)

  // One gate for «Entrar sin código» and «Enviar código» (issue #87): closed until the widget
  // hands over a token; it closes again when the token expires or the widget errors.
  const captchaPending = TURNSTILE_ENABLED && !captchaToken

  // Give up waiting for a token after CAPTCHA_WAIT_MS. Restarts whenever the widget is mounted again
  // (retry, a used token, the step changes), and stops once a token arrives.
  useEffect(() => {
    if (!captchaPending) return
    const id = setTimeout(() => setCaptchaFailed(true), CAPTCHA_WAIT_MS)
    return () => clearTimeout(id)
  }, [captchaPending, turnstileKey, step])

  function handleCaptchaToken(token: string | null) {
    setCaptchaToken(token)
    if (token) setCaptchaFailed(false)
  }

  function handleCaptchaError() {
    setCaptchaToken(null)
    setCaptchaFailed(true)
  }

  function handleCaptchaRetry() {
    setCaptchaToken(null)
    setCaptchaFailed(false)
    setTurnstileKey((k) => k + 1)
  }

  // Same message and way out wherever the gated buttons are waiting on the check.
  const captchaFailure = captchaFailed && captchaPending && (
    <div role="alert">
      <p className={styles.loginHint}>
        No pudimos verificar que sos una persona. Recargá la página para intentar de nuevo.
      </p>
      <button type="button" className={formStyles.submitBtnCompact} onClick={handleCaptchaRetry}>
        Reintentar
      </button>
    </div>
  )

  useEffect(() => {
    if (status === 'signedIn') void navigate(from ?? '/mi-vigo', { replace: true })
  }, [status, navigate, from])

  useEffect(() => {
    if (cooldown <= 0) return
    const id = setInterval(() => setCooldown((c) => c - 1), 1000)
    return () => clearInterval(id)
  }, [cooldown])

  async function handleSendOtp(e: FormEvent) {
    e.preventDefault()
    const value = emailInput.trim()
    if (!value) {
      setError('Escribí tu email para recibir el código.')
      return
    }
    if (TURNSTILE_ENABLED && !captchaToken) {
      setError('Completá la verificación de seguridad (la casilla de verificación) y probá de nuevo.')
      return
    }

    setSubmitting(true)
    setError(null)
    const { error } = await sendOtp(value, captchaToken)
    setSubmitting(false)
    setCaptchaToken(null)
    setTurnstileKey((k) => k + 1)

    if (error) {
      setError(toFriendlyError(error))
      return
    }
    setEmail(value)
    setCodeInput('')
    setStep('code')
    setCooldown(RESEND_COOLDOWN_SECONDS)
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault()
    const code = codeInput.trim()
    if (!code) return

    setSubmitting(true)
    setError(null)
    const { error } = await verifyOtp(email, code)
    setSubmitting(false)

    if (error) setError(toFriendlyError(error))
  }

  async function handlePasskeySignIn() {
    // The server checks the CAPTCHA on this call too (error «captcha_failed», issue #43): same gate as the e-mail code.
    if (TURNSTILE_ENABLED && !captchaToken) {
      setError('Completá la verificación de seguridad (la casilla de verificación) y probá de nuevo.')
      return
    }
    setPasskeyPending(true)
    setError(null)
    const { error } = await signInWithPasskey(captchaToken)
    setPasskeyPending(false)
    // Turnstile tokens are single-use: clear it and remount the widget for the next try.
    setCaptchaToken(null)
    setTurnstileKey((k) => k + 1)
    // On success, the auth state listener flips `status` to 'signedIn' and
    // the redirect effect above takes over — nothing else to do here.
    if (error) {
      console.error('[passkey] signInWithPasskey failed', error)
      // The short code tells the causes apart without the console (issue #43; same code as the card in Cuenta).
      setError(`No se pudo entrar sin código. Probá con el código por email. (Código: ${errorCode(error)})`)
    }
  }

  async function handleResend() {
    if (cooldown > 0) return
    // Resend goes through the same CAPTCHA gate as the first send — otherwise
    // it would be a Turnstile bypass (or always fail if Supabase enforces
    // CAPTCHA server-side).
    if (TURNSTILE_ENABLED && !captchaToken) return
    setSubmitting(true)
    setError(null)
    const { error } = await sendOtp(email, captchaToken)
    setSubmitting(false)
    // Turnstile tokens are single-use: clear it and remount the widget so the
    // next resend needs a fresh one.
    setCaptchaToken(null)
    setTurnstileKey((k) => k + 1)
    if (error) setError(toFriendlyError(error))
    else setCooldown(RESEND_COOLDOWN_SECONDS)
  }

  return (
    <div>
      <PageHeader
        icon="user"
        title="Iniciar sesión"
        subtitle="Sin contraseña: te enviamos un código por email."
      />

      <Card>
        {from && status !== 'signedIn' && (
          <Alert type="info">Para esa sección necesitás iniciar sesión. Es rápido: solo tu email.</Alert>
        )}
        {error && <Alert type="danger">{error}</Alert>}

        {step === 'email' && TURNSTILE_ENABLED && (
          <TurnstileWidget key={turnstileKey} onToken={handleCaptchaToken} onError={handleCaptchaError} />
        )}
        {/* Say why the buttons below are disabled instead of leaving them mute (issue #87). */}
        {step === 'email' && captchaPending && !captchaFailed && (
          <p className={styles.loginHint} role="status">
            Verificando que sos una persona…
          </p>
        )}
        {step === 'email' && captchaFailure}

        {step === 'email' && passkeysSupported && (
          <>
            <button
              type="button"
              className={`${formStyles.submitBtnCompact} ${styles.submitSpacing}`}
              onClick={handlePasskeySignIn}
              disabled={passkeyPending || captchaPending}
            >
              {passkeyPending ? (
                'Verificando…'
              ) : (
                <>
                  <InlineIcon name={LOGIN_PASSKEY.icon} />
                  {LOGIN_PASSKEY.name}
                </>
              )}
            </button>
            <p className={styles.loginHint}>
              <GlossaryLink term="entrar-sin-codigo">{LOGIN_PASSKEY.name}</GlossaryLink> usa tu huella, tu
              cara o el PIN del teléfono, si ya lo activaste en Mi Vigo › Cuenta.
            </p>
            <p className={styles.divider}>o con tu email</p>
          </>
        )}

        {step === 'email' ? (
          <form className={styles.loginForm} onSubmit={handleSendOtp}>
            <label className={formStyles.label} htmlFor="login-email">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              className={formStyles.input}
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="tu@email.com"
              autoFocus
              disabled={submitting}
            />
            <button
              type="submit"
              className={`${formStyles.submitBtnCompact} ${styles.submitSpacing}`}
              disabled={submitting || captchaPending}
            >
              {submitting ? 'Enviando…' : 'Enviar código'}
            </button>
          </form>
        ) : (
          <form className={styles.loginForm} onSubmit={handleVerifyOtp}>
            <p className={styles.loginHint}>
              Enviamos un código de 8 dígitos a <strong>{email}</strong>. Si no llega en un minuto, revisá la
              carpeta de spam.
            </p>
            <label className={formStyles.label} htmlFor="login-code">
              Código de verificación
            </label>
            <input
              id="login-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={10}
              className={`${formStyles.input} ${styles.codeInput}`}
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="12345678"
              autoFocus
              disabled={submitting}
            />
            <button
              type="submit"
              className={`${formStyles.submitBtnCompact} ${styles.submitSpacing}`}
              disabled={submitting}
            >
              {submitting ? 'Verificando…' : 'Verificar'}
            </button>
            {TURNSTILE_ENABLED && (
              <TurnstileWidget key={turnstileKey} onToken={handleCaptchaToken} onError={handleCaptchaError} />
            )}
            {/* Explain the disabled resend button instead of leaving it mute. */}
            {captchaFailure}
            {captchaPending && !captchaFailed && cooldown === 0 && (
              <p className={styles.loginHint}>
                Para reenviar el código, primero completá la verificación de seguridad de arriba.
              </p>
            )}
            <div className={styles.secondaryActions}>
              <button
                type="button"
                className={styles.linkBtn}
                onClick={handleResend}
                disabled={submitting || cooldown > 0 || captchaPending}
              >
                {cooldown > 0 ? `Reenviar código (${cooldown}s)` : 'Reenviar código'}
              </button>
              <button
                type="button"
                className={styles.linkBtn}
                onClick={() => {
                  setStep('email')
                  setError(null)
                }}
                disabled={submitting}
              >
                Cambiar email
              </button>
            </div>
          </form>
        )}
      </Card>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import LicenseReturned from '../components/LicenseReturned'
import { Alert, Card, CardTitle, Skeleton } from '../components/UI'
import { confirmDialog } from '../lib/confirmDialog'
import { SELL_PATH } from '../lib/carRelease'
import { LICENSE_MESSAGES, answerLicenseClaim, fetchLicenseNotice, type ClaimAnswer, type LicenseNotice } from '../lib/carLicense'
import styles from './SellCar.module.css'

const QUESTION: Partial<Record<ClaimAnswer, [string, string]>> = {
  leave: ['¿Dejarle la licencia a la otra cuenta? Deja de ser tuya. No se puede deshacer.', 'Sí, dejar la licencia'],
  take: ['¿Llevarte la licencia? Vuelve a tu cuenta y ese auto se queda sin ella.', 'Sí, llevármela'],
}
const ANSWERED: Record<ClaimAnswer, string> = {
  leave: 'Listo: la licencia pasó a la otra cuenta.',
  take: 'Listo: la licencia vuelve a tu cuenta. La podés usar en otro auto cuando este se conecte a internet, o en 30 días como mucho.',
  not_me: 'Listo: la licencia sigue en tu cuenta y en tu auto.',
}
const STILL: Partial<Record<LicenseNotice['state'], string>> = {
  left: 'Esta licencia quedó en el auto. Ya no está en tu cuenta.',
  elsewhere: LICENSE_MESSAGES.in_use,
  in_use: 'No hay nada para contestar: la licencia sigue en uso en tu auto.',
}

const day = (iso: string) => new Date(iso).toLocaleDateString('es-UY', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')

// The page of a license's notice (specs/licenses.md, issue #270): another account linked the car (the question and its three answers), the
// license came back, or it stayed on the car. It never says which account, nor whether it bought the car: the site does not know.
export default function CarLicensePage() {
  const [params] = useSearchParams()
  const id = params.get('l')
  const [notice, setNotice] = useState<LicenseNotice | null | undefined>(id ? undefined : null)
  const [busy, setBusy] = useState(false)
  const [answered, setAnswered] = useState<ClaimAnswer | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    void fetchLicenseNotice({ license: id }).then((n) => !cancelled && setNotice(n))
    return () => {
      cancelled = true
    }
  }, [id])

  async function answer(what: ClaimAnswer) {
    if (!notice?.license) return
    const question = QUESTION[what]
    if (question && !(await confirmDialog(question[0], { confirmLabel: question[1], danger: what === 'leave' }))) return
    setBusy(true)
    setError(null)
    const r = await answerLicenseClaim(notice.license, what)
    // it was closed meanwhile (the 7 days, or the car itself): what it is now
    if (!r.ok && r.error === 'no_claim') setNotice(await fetchLicenseNotice({ license: notice.license }))
    setBusy(false)
    if (r.ok) setAnswered(what)
    else setError(r.message)
  }

  const claim = notice?.state === 'claim' && !answered
  return (
    <div className={styles.page}>
      <AreaHeader backTo="/notificaciones" backLabel="Notificaciones" icon="license" title="La licencia de tu auto" />
      {error && <Alert type="danger">{error}</Alert>}
      {notice === undefined && (
        <Card>
          <Skeleton lines={3} />
        </Card>
      )}
      {claim && (
        <Card>
          <CardTitle>Otra cuenta se conectó a tu auto. ¿Lo vendiste?</CardTitle>
          <ul className={styles.facts}>
            <li className={styles.fact}>
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>Si lo vendiste</span>
                <span className={styles.choiceHint}>
                  Podés dejarle la licencia a esa cuenta, y deja de ser tuya, o llevártela para usarla en otro auto.
                </span>
              </span>
            </li>
            <li className={styles.fact}>
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>Si no fuiste vos</span>
                <span className={styles.choiceHint}>La licencia sigue en tu cuenta y esa cuenta no puede volver a pedirla.</span>
              </span>
            </li>
          </ul>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={() => void answer('leave')} disabled={busy}>
              Sí, dejar la licencia
            </button>
            <button type="button" className={styles.secondary} onClick={() => void answer('take')} disabled={busy}>
              Sí, llevármela
            </button>
            <button type="button" className={styles.secondary} onClick={() => void answer('not_me')} disabled={busy}>
              No fui yo
            </button>
          </div>
          {notice.until && (
            <p className={styles.note}>
              Podés contestar hasta el {day(notice.until)}. Si no contestás y el auto no se vuelve a conectar con tu cuenta, la licencia sale de
              ese auto y vuelve a la tuya.
            </p>
          )}
        </Card>
      )}
      {answered && <Alert type="success">{ANSWERED[answered]}</Alert>}
      {(answered === 'leave' || answered === 'take') && (
        <Card>
          <CardTitle icon="handover">Falta sacar el auto de tu cuenta</CardTitle>
          <p className={styles.text}>Al liberarlo se borra la ubicación guardada. Tu historial queda con vos.</p>
          <div className={styles.actions}>
            <Link to={SELL_PATH} className={styles.secondary}>
              Vender o entregar el auto
            </Link>
          </div>
        </Card>
      )}
      {notice?.state === 'returned' && notice.license && <LicenseReturned license={notice.license} />}
      {notice !== undefined && !claim && !answered && notice?.state !== 'returned' && (
        <Alert type="info">{(notice && STILL[notice.state]) ?? 'Este aviso ya no está vigente. No tenés que hacer nada.'}</Alert>
      )}
    </div>
  )
}

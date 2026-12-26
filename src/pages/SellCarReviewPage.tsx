import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Alert, Card } from '../components/UI'
import { Icon } from '../components/Icon'
import { fetchMyCarRole, type CarRole } from '../lib/carRole'
import { fetchCarDevices } from '../lib/carLink'
import { confirmDialog } from '../lib/confirmDialog'
import { SELL_DONE_PATH, SELL_PATH, parseHandover, releaseFacts, releaseMyCar } from '../lib/carRelease'
import { fetchMyCarLicense, licenseLine, licenseOptions, parseLicenseDone, type LicenseChoice, type MyCarLicense } from '../lib/carLicense'
import styles from './SellCar.module.css'

// «Antes de liberarlo», step 2 (mock-ups 05 and 09): what goes and what stays, the unticked «Borrar también los datos que mandó este auto»
// (Q6), and the danger button with a confirmation. Members who may only view are told so and see no button (the server refuses them too).
// When the car has a license, what to do with it is asked here (specs/licenses.md, issue #270); without one, or before licenses are in use,
// the page is the one of always.
export default function SellCarReviewPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const handover = parseHandover(params.get('entrega'))
  const [role, setRole] = useState<CarRole | null | undefined>(undefined)
  const [screens, setScreens] = useState<number | null>(null)
  const [deleteData, setDeleteData] = useState(false)
  const [license, setLicense] = useState<MyCarLicense | null | undefined>(undefined)
  const [choice, setChoice] = useState<LicenseChoice>('take')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchMyCarRole().then((r) => !cancelled && setRole(r))
    void fetchMyCarLicense().then((l) => !cancelled && setLicense(l))
    void fetchCarDevices().then((r) => !cancelled && setScreens(r.error ? null : r.devices.filter((d) => !d.revoked_at).length))
    return () => {
      cancelled = true
    }
  }, [])

  const options = licenseOptions(license)
  const line = licenseLine(license)

  async function release() {
    const about = !options
      ? ''
      : choice === 'leave'
        ? ' La licencia queda en el auto para la próxima cuenta que se conecte.'
        : license?.mine || license?.state === 'taken'
          ? ' La licencia vuelve a tu cuenta.'
          : ' La licencia vuelve a la cuenta de su dueño.'
    const question = deleteData
      ? `¿Liberar el auto? La pantalla se desconecta, se borra la ubicación guardada y también los datos que mandó el auto.${about} No se puede deshacer.`
      : `¿Liberar el auto? La pantalla se desconecta y se borra la ubicación guardada. Tu historial queda en tu cuenta.${about} No se puede deshacer.`
    if (!(await confirmDialog(question, { confirmLabel: 'Liberar el auto', danger: true }))) return
    setBusy(true)
    setError(null)
    const result = options ? await releaseMyCar(deleteData, choice) : await releaseMyCar(deleteData)
    setBusy(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    const others = result.license === 'taken' && license?.state === 'on_car' && !license.mine
    const done = parseLicenseDone(others ? 'returned' : (result.license ?? null))
    void navigate(`${SELL_DONE_PATH}?entrega=${handover}${done ? `&licencia=${done}` : ''}`, { replace: true })
  }

  const viewOnly = role === 'view'

  return (
    <div className={styles.page}>
      <AreaHeader
        backTo={SELL_PATH}
        backLabel="Vender o entregar"
        icon="handover"
        title="Antes de liberarlo"
        subtitle="Esto pasa cuando liberás el auto, y esto no."
      />
      {viewOnly && (
        <Alert type="warning">
          Tu permiso en esta familia es solo ver. Liberar el auto lo puede hacer quien administra la familia o tiene control.
        </Alert>
      )}
      {screens === 0 && !viewOnly && (
        <Alert type="info">
          La pantalla ya está desconectada. Igual podés liberarlo: se borra la ubicación guardada y, si querés, los datos que mandó.
        </Alert>
      )}
      {handover === 'con' && !viewOnly && (
        <Alert type="info">
          Si el auto está en modo invitado, apagalo antes desde Controles: después de liberarlo ya no vas a poder hacerlo desde acá.
        </Alert>
      )}
      <Card>
        <ul className={styles.facts}>
          {releaseFacts(Boolean(license)).map((f) => (
            <li key={f.title} className={styles.fact}>
              <Icon name={f.icon} size={20} className={styles.factGlyph} />
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>{f.title}</span>
                <span className={styles.choiceHint}>{f.text}</span>
              </span>
            </li>
          ))}
        </ul>
        {!viewOnly && (
          <>
            {options && (
              <fieldset className={`${styles.fieldset} ${styles.license}`}>
                <legend className={styles.legend}>¿Qué hacemos con la licencia?</legend>
                {options.map((o) => (
                  <label key={o.value} className={styles.choice}>
                    <input type="radio" name="license" value={o.value} checked={choice === o.value} onChange={() => setChoice(o.value)} />
                    <span className={styles.choiceText}>
                      <span className={styles.choiceTitle}>{o.title}</span>
                      <span className={styles.choiceHint}>{o.text}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {line && <Alert type="info">{line}</Alert>}
            <label className={styles.choice}>
              <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} />
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>Borrar también los datos que mandó este auto</span>
                <span className={styles.choiceHint}>Batería, viajes medidos, avisos y odómetro. Si no lo marcás, quedan en tu cuenta.</span>
              </span>
            </label>
            {error && <Alert type="danger">{error}</Alert>}
            <div className={styles.actions}>
              <button type="button" className={styles.danger} onClick={() => void release()} disabled={busy || role === undefined || license === undefined}>
                {busy ? 'Liberando…' : 'Liberar el auto'}
              </button>
            </div>
          </>
        )}
      </Card>
    </div>
  )
}

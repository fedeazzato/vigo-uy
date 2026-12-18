import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Alert, Card } from '../components/UI'
import { Icon } from '../components/Icon'
import { fetchMyCarRole, type CarRole } from '../lib/carRole'
import { fetchCarDevices } from '../lib/carLink'
import { confirmDialog } from '../lib/confirmDialog'
import { RELEASE_FACTS, SELL_DONE_PATH, SELL_PATH, parseHandover, releaseMyCar } from '../lib/carRelease'
import styles from './SellCar.module.css'

// «Antes de liberarlo», step 2 (mock-ups 05 and 09): what goes and what stays, the unticked «Borrar también los datos que mandó este auto»
// (Q6), and the danger button with a confirmation. Members who may only view are told so and see no button (the server refuses them too).
export default function SellCarReviewPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const handover = parseHandover(params.get('entrega'))
  const [role, setRole] = useState<CarRole | null | undefined>(undefined)
  const [screens, setScreens] = useState<number | null>(null)
  const [deleteData, setDeleteData] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchMyCarRole().then((r) => !cancelled && setRole(r))
    void fetchCarDevices().then((r) => !cancelled && setScreens(r.error ? null : r.devices.filter((d) => !d.revoked_at).length))
    return () => {
      cancelled = true
    }
  }, [])

  async function release() {
    const question = deleteData
      ? '¿Liberar el auto? La pantalla se desconecta, se borra la ubicación guardada y también los datos que mandó el auto. No se puede deshacer.'
      : '¿Liberar el auto? La pantalla se desconecta y se borra la ubicación guardada. Tu historial queda en tu cuenta. No se puede deshacer.'
    if (!(await confirmDialog(question, { confirmLabel: 'Liberar el auto', danger: true }))) return
    setBusy(true)
    setError(null)
    const result = await releaseMyCar(deleteData)
    setBusy(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    void navigate(`${SELL_DONE_PATH}?entrega=${handover}`, { replace: true })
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
          {RELEASE_FACTS.map((f) => (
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
            <label className={styles.choice}>
              <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} />
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>Borrar también los datos que mandó este auto</span>
                <span className={styles.choiceHint}>Batería, viajes medidos, avisos y odómetro. Si no lo marcás, quedan en tu cuenta.</span>
              </span>
            </label>
            {error && <Alert type="danger">{error}</Alert>}
            <div className={styles.actions}>
              <button type="button" className={styles.danger} onClick={() => void release()} disabled={busy || role === undefined}>
                {busy ? 'Liberando…' : 'Liberar el auto'}
              </button>
            </div>
          </>
        )}
      </Card>
    </div>
  )
}

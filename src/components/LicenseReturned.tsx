import { useState } from 'react'
import { Alert, Card, CardTitle } from './UI'
import { confirmDialog } from '../lib/confirmDialog'
import { leaveLicenseOnCar } from '../lib/carLicense'
import styles from '../pages/SellCar.module.css'

// «La licencia volvió a tu cuenta.» and «Dejarla en el auto» (specs/licenses.md, issue #270), on the page of «Tu auto se desconectó» and on the
// license's own page. The server refuses it when the license is on another car by now.
export default function LicenseReturned({ license }: { license: string }) {
  const [busy, setBusy] = useState(false)
  const [left, setLeft] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function leave() {
    const question = '¿Dejar la licencia en el auto? Queda para la próxima cuenta que se conecte a este auto. Deja de ser tuya.'
    if (!(await confirmDialog(question, { confirmLabel: 'Dejarla en el auto', danger: true }))) return
    setBusy(true)
    setError(null)
    const r = await leaveLicenseOnCar(license)
    setBusy(false)
    if (r.ok) setLeft(true)
    else setError(r.message)
  }

  return (
    <Card>
      <CardTitle icon="license">La licencia del auto</CardTitle>
      {left ? (
        <Alert type="success">Listo: la licencia quedó en el auto, para la próxima cuenta que se conecte.</Alert>
      ) : (
        <>
          <p className={styles.text}>
            <strong>La licencia volvió a tu cuenta.</strong> Si vendiste el auto, podés dejarla para quien lo conecte ahora.
          </p>
          {error && <Alert type="danger">{error}</Alert>}
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={() => void leave()} disabled={busy}>
              {busy ? 'Guardando…' : 'Dejarla en el auto'}
            </button>
          </div>
        </>
      )}
    </Card>
  )
}

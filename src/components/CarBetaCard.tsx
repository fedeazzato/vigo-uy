import { useState } from 'react'
import { Alert, Card, CardTitle } from './UI'
import {
  BETA_EXPLAINER,
  betaCardMode,
  leaveCarBeta,
  requestCarBeta,
} from '../lib/carBeta'
import { useCarLink } from '../context/CarLinkContext'
import styles from './CarBetaCard.module.css'

// "Probar versiones beta" (specs/car-updates.md "Pedir beta", migration 0084). Rendered only for the vehicle's creator and
// members with control (my_car_beta answers allowed:false to everybody else: the database decides, this only hides) and only
// when a screen is connected (beta is about the car's updater). Asking sends a request the release maintainer approves in
// Moderación; leaving (or cancelling a pending request) is immediate.
export default function CarBetaCard() {
  // The beta state and whether a screen is connected come from the shared car link (read once for the whole page).
  const { beta: state, hasCar, refreshBeta } = useCarLink({ beta: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!state || !state.allowed || !hasCar) return null

  async function act(p: () => Promise<string | null>) {
    setBusy(true)
    setError(null)
    const err = await p()
    if (err) setError(err)
    await refreshBeta()
    setBusy(false)
  }

  const mode = betaCardMode(state)
  const ask = (
    <button
      type="button"
      className={styles.primaryBtn}
      disabled={busy}
      onClick={() => void act(requestCarBeta)}
    >
      Quiero probar las versiones beta
    </button>
  )

  return (
    <Card>
      <CardTitle icon="flask">Probar versiones beta</CardTitle>
      <p className={styles.text}>{BETA_EXPLAINER}</p>
      {error && <Alert type="danger">{error}</Alert>}
      {mode === 'beta' && (
        <>
          <p className={styles.state}>Tu auto está en beta.</p>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={busy}
            onClick={() => void act(leaveCarBeta)}
          >
            Salir de beta
          </button>
        </>
      )}
      {mode === 'pending' && (
        <>
          <p className={styles.state}>Pedido enviado. Te avisamos cuando lo revisemos.</p>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={busy}
            onClick={() => void act(leaveCarBeta)}
          >
            Cancelar pedido
          </button>
        </>
      )}
      {mode === 'rejected' && (
        <>
          <p className={styles.state}>Tu último pedido no fue aprobado esta vez. Podés volver a pedirlo.</p>
          {ask}
        </>
      )}
      {mode === 'none' && ask}
    </Card>
  )
}

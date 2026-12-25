import { useState } from 'react'
import { useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Alert, Card, CardTitle } from '../components/UI'
import { SELLER_CAR_STEPS, parseHandover, shareUsedCarGuide, type ShareOutcome } from '../lib/carRelease'
import { LICENSE_DONE_TEXT, parseLicenseDone } from '../lib/carLicense'
import styles from './SellCar.module.css'

const SHARE_MESSAGE: Record<ShareOutcome, string | null> = {
  shared: null,
  cancelled: null,
  copied: 'Copiamos el enlace de la guía. Pegalo en un mensaje para quien lo compra.',
  failed: 'No se pudo compartir. La guía está en Aprender › «Compré un Vigo usado».',
}

// «El auto quedó libre», step 3 (mock-up 05, last frame): the seller's car-side checklist, ticked by the seller, and «Compartir la guía» for
// the buyer. Nothing here names who connects the car next (S5).
export default function SellCarDonePage() {
  const [params] = useSearchParams()
  const handover = parseHandover(params.get('entrega'))
  const license = parseLicenseDone(params.get('licencia'))
  const [ticked, setTicked] = useState<boolean[]>(() => SELLER_CAR_STEPS.map(() => false))
  const [shareMessage, setShareMessage] = useState<string | null>(null)

  async function share() {
    setShareMessage(SHARE_MESSAGE[await shareUsedCarGuide()])
  }

  return (
    <div className={styles.page}>
      <AreaHeader backTo="/mi-vigo/pantalla" backLabel="Pantalla y mejoras" icon="check" title="El auto quedó libre" />
      <Alert type="success">
        Ya no está conectado a tu cuenta. Quien lo compra lo conecta desde la pantalla, con su teléfono.
      </Alert>
      {license && <Alert type="info">{LICENSE_DONE_TEXT[license]}</Alert>}
      <Card>
        <CardTitle icon="car">{handover === 'con' ? 'Antes de entregarlo, en el auto' : 'Si todavía podés, en el auto'}</CardTitle>
        {SELLER_CAR_STEPS.map((step, i) => (
          <label key={step} className={styles.choice}>
            <input
              type="checkbox"
              checked={ticked[i]}
              onChange={(e) => setTicked((t) => t.map((v, j) => (j === i ? e.target.checked : v)))}
            />
            <span className={styles.choiceText}>{step}</span>
          </label>
        ))}
        <p className={styles.note}>Las marcás vos: el sitio no puede ver el auto.</p>
      </Card>
      <Card>
        <CardTitle icon="guide">Para quien lo compra</CardTitle>
        <p className={styles.text}>Mandale la guía «Compré un Vigo usado»: cómo crear su cuenta y conectar la pantalla.</p>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={() => void share()}>
            Compartir la guía
          </button>
        </div>
        {shareMessage && (
          <p className={styles.note} role="status">
            {shareMessage}
          </p>
        )}
      </Card>
    </div>
  )
}

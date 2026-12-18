import { useState } from 'react'
import { useNavigate } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Card } from '../components/UI'
import { SELL_REVIEW_PATH, type Handover } from '../lib/carRelease'
import styles from './SellCar.module.css'

// «Vender o entregar el auto», step 1 (specs/selling-a-car.md R3, issue #212; mock-up 05, first frame): how the handover goes. The choice
// only changes the words of the last step; the release is the same. Reached from «Pantalla y mejoras» and from «Cuenta».
export default function SellCarPage() {
  const navigate = useNavigate()
  const [handover, setHandover] = useState<Handover>('con')

  return (
    <div className={styles.page}>
      <AreaHeader
        backTo="/mi-vigo/pantalla"
        backLabel="Pantalla y mejoras"
        icon="handover"
        title="Vender o entregar el auto"
        subtitle="Liberá el auto de tu cuenta para que quien lo compra lo conecte a la suya. Tu historial queda con vos."
      />
      <Card>
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>¿Cómo es la entrega?</legend>
          <label className={styles.choice}>
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>Estoy con quien lo compra</span>
              <span className={styles.choiceHint}>Lo liberás ahora y le mostrás cómo conectarlo.</span>
            </span>
            <input type="radio" name="handover" value="con" checked={handover === 'con'} onChange={() => setHandover('con')} />
          </label>
          <label className={styles.choice}>
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>Ya no tengo el auto</span>
              <span className={styles.choiceHint}>Lo liberás desde acá; quien lo tiene lo conecta cuando quiera.</span>
            </span>
            <input type="radio" name="handover" value="sin" checked={handover === 'sin'} onChange={() => setHandover('sin')} />
          </label>
        </fieldset>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => void navigate(`${SELL_REVIEW_PATH}?entrega=${handover}`)}>
            Seguir
          </button>
        </div>
      </Card>
    </div>
  )
}

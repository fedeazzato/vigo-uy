import { useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle } from './UI'
import { BUYER_CAR_STEPS, USED_CAR_GUIDE_PATH } from '../lib/carRelease'
import { CONTROLS_PATH } from '../lib/hubSummary'
import styles from '../pages/SellCar.module.css'

// «Si el auto ya tuvo dueño» (specs/selling-a-car.md R3, issue #212; mock-up 06, first frame): on «Conectar la pantalla» right after a screen
// was connected, always (lead, 2026-12-18: «Always after a first connection»), because the site never knows, and never says, whether a car
// had another account before. Its words fit a new car too.
export default function UsedCarCard() {
  const [ticked, setTicked] = useState<boolean[]>(() => BUYER_CAR_STEPS.map(() => false))
  return (
    <Card>
      <CardTitle icon="handover">Si el auto ya tuvo dueño</CardTitle>
      <p className={styles.text}>Si lo compraste usado, hacelo tuyo del todo, en el auto:</p>
      {BUYER_CAR_STEPS.map((step, i) => (
        <label key={step} className={styles.choice}>
          <input type="checkbox" checked={ticked[i]} onChange={(e) => setTicked((t) => t.map((v, j) => (j === i ? e.target.checked : v)))} />
          <span className={styles.choiceText}>{step}</span>
        </label>
      ))}
      <div className={styles.actions}>
        <Link to={CONTROLS_PATH} className={styles.secondary}>
          Ir a Controles
        </Link>
        <Link to={USED_CAR_GUIDE_PATH} className={styles.secondary}>
          Ver la guía «Compré un Vigo usado»
        </Link>
      </div>
    </Card>
  )
}

import { AreaRow } from './UI'
import { ACCOUNT_PATH, CONTROLS_PATH, DATA_PATH, FAMILY_PATH, SCREEN_PATH, VAULT_PATH } from '../lib/hubSummary'
import styles from './HubGroups.module.css'

export interface HubAreaStates {
  controls: string
  data: string
  screen: string
  family: string
  vault: string
  account: string
}

interface HubAreasProps {
  states: HubAreaStates
}

// The six areas of Mi Vigo as rows (specs/my-vigo-ia.md 3.2, W3a-d): each is a page or a route of its own (Controles, Datos,
// Pantalla y mejoras, Familia, Bóveda, Cuenta) and says its state in one line. The hub reads and polls nothing for them.
export default function HubAreas({ states }: HubAreasProps) {
  return (
    <section aria-labelledby="hub-areas" className={styles.areas}>
      <h2 id="hub-areas" className={styles.hidden}>
        Áreas de Mi Vigo
      </h2>
      <AreaRow icon="🎛️" title="Controles" state={states.controls} to={CONTROLS_PATH} />
      <AreaRow icon="📊" title="Datos" state={states.data} to={DATA_PATH} />
      <AreaRow icon="🧩" title="Pantalla y mejoras" state={states.screen} to={SCREEN_PATH} />
      <AreaRow icon="👨‍👩‍👧" title="Familia" state={states.family} to={FAMILY_PATH} />
      <AreaRow icon="🔐" title="Bóveda" state={states.vault} to={VAULT_PATH} />
      <AreaRow icon="👤" title="Cuenta" state={states.account} to={ACCOUNT_PATH} />
    </section>
  )
}

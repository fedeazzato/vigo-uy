import { Link } from 'react-router'
import { Card, CardTitle } from './UI'
import styles from './CarDraftsCard.module.css'

// Mi Vigo entry to "Diagnósticos del auto" (specs/car-diagnostics.md R3). `CarMoreDetails` reads the diagnostics (members of the
// vehicle; moderators see every vehicle's) and renders this card only when there is at least one.
export default function CarDiagnosticsCard({ count }: { count: number }) {
  return (
    <Card>
      <CardTitle icon="pulse">Diagnósticos del auto</CardTitle>
      <p className={styles.text}>
        {count === 1 ? 'Hay un diagnóstico enviado' : `Hay ${count} diagnósticos enviados`} desde Mi Vigo en
        el auto, con los registros de las apps para analizar un problema.
      </p>
      <Link to="/mi-vigo/diagnosticos" className={styles.link}>
        Ver diagnósticos
      </Link>
    </Card>
  )
}

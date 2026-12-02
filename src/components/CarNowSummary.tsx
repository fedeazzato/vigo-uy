import { Link } from 'react-router'
import { Card, CardTitle, StatGrid, SourceChip } from './UI'
import { describeCarStatus } from '../lib/carStatus'
import { connectionLabel, isOnline } from '../lib/carRemote'
import { useCarLink } from '../context/CarLinkContext'
import { CONTROLS_PATH } from '../lib/hubSummary'
import styles from './CarStatusCard.module.css'

// «Tu auto ahora» on the hub (specs/my-vigo-ia.md 3.2, W3a): the compact, read-only view: online, battery, range, cable and the time
// to full while charging. The buttons, the orders and the update notices stay in the full card of the Controles area. Rendered
// only with a connected screen (without one the hub shows the «connect the screen» card in its place). It takes the shared car
// link, which keeps the data re-read while this card is mounted and the page is visible.
export default function CarNowSummary() {
  const { status, hasCar, lastSeenAt, now } = useCarLink({ live: true })
  if (!hasCar) return null

  const online = isOnline(lastSeenAt, now)
  const v = status ? describeCarStatus(status, now) : null
  const stats = v
    ? [
        v.battery && { value: v.battery, label: 'Batería' },
        v.range && { value: v.range, label: 'Autonomía' },
        v.plug && { value: v.plug, label: 'Cable' },
      ].filter((x): x is { value: string; label: string } => Boolean(x))
    : []

  return (
    <Card>
      <CardTitle icon="🔋">Tu auto ahora</CardTitle>
      <p className={styles.connection}>
        <span className={`${styles.dot} ${online ? styles.dotOn : ''}`} aria-hidden="true" />
        {connectionLabel(lastSeenAt, now)} <SourceChip source="car" />
      </p>
      {stats.length > 0 && <StatGrid stats={stats} />}
      {v?.remain && <p className={styles.liveLine}>{v.remain}</p>}
      {v && <p className={styles.when}>Último dato {v.when}</p>}
      <p className={styles.note}>
        Para abrir ventanas o cambiar el límite de carga, andá a <Link to={CONTROLS_PATH}>Controles</Link>.
      </p>
    </Card>
  )
}

import { Card, CardTitle, StatGrid, SourceChip, Alert } from './UI'
import { describeCarStatus, carStatusNotes } from '../lib/carStatus'
import { connectionLabel, isOnline } from '../lib/carRemote'
import { useCarLink } from '../context/CarLinkContext'
import CarUpdateInfo from './CarUpdateInfo'
import CarRemoteCard from './CarRemoteCard'
import { CAR_REMOTE_ENABLED } from '../lib/carRemoteFlag'
import { useCarUpdateInfo } from '../lib/useCarUpdateInfo'
import styles from './CarStatusCard.module.css'

// "Tu auto ahora" (specs/car-status-e1.md R4; owner decision 2026-11-24 #2: one card for status + online/offline + last update):
// the only place the site shows the linked car's status (owner at the car
// 2026-11-22: "Control remoto" no longer repeats it). The newest snapshot the car sent (trip end, charge end, or a live row
// while it is on); for a fresh live row also the time to full (while charging) and the charge limit. Shown only when a row
// exists for the member's vehicle (RLS); hidden otherwise, including before migration 0048 is applied. The row and the devices
// come from the shared car link (CarLinkContext), which re-reads them while this card is mounted and the page is visible. Never a location. Below it, the car updater's
// status and the Google software notices (specs/car-updates.md R8, owner O6; hidden before migration 0059).
export default function CarStatusCard() {
  const { status, hasCar, lastSeenAt, now } = useCarLink({ live: true })
  // null = no linked car (or not loaded yet). Control remoto is only its buttons, rendered below the status.
  const link = hasCar ? { lastSeenAt } : null
  const updateInfo = useCarUpdateInfo()

  const online = link ? isOnline(link.lastSeenAt, now) : false
  const connection = link && (
    <p className={styles.connection}>
      <span className={`${styles.dot} ${online ? styles.dotOn : ''}`} aria-hidden="true" />
      {connectionLabel(link.lastSeenAt, now)} <SourceChip source="car" />
    </p>
  )

  // vigo-hack#1077: online but not sending the battery -> ask to turn the switch on; offline with day-old data -> it sleeps.
  const notes = carStatusNotes(status, online, now)
  const hint = link && notes.hint && <Alert type="info">{notes.hint}</Alert>

  // Control remoto: buttons only, inside this card (owner decision 2026-11-24 #2); VITE_CAR_REMOTE gate unchanged.
  const remote = CAR_REMOTE_ENABLED && <CarRemoteCard />

  if (!status && !updateInfo.update && !link) return null
  if (!status)
    return (
      <Card>
        <CardTitle icon="battery">Tu auto ahora</CardTitle>
        {connection}
        {hint}
        {remote}
        <CarUpdateInfo {...updateInfo} />
      </Card>
    )
  const v = describeCarStatus(status, now)
  const stats = [
    v.battery && { value: v.battery, label: 'Batería' },
    v.range && { value: v.range, label: v.rangeLabel },
    v.plug && { value: v.plug, label: 'Cable' },
  ].filter((x): x is { value: string; label: string } => Boolean(x))

  return (
    <Card>
      <CardTitle icon="battery">Tu auto ahora</CardTitle>
      {connection}
      {hint}
      {stats.length > 0 && <StatGrid stats={stats} />}
      {(v.remain || v.limit) && (
        <div className={styles.live}>
          {v.remain && <p className={styles.liveLine}>{v.remain}</p>}
          {v.limit && <p className={styles.liveLine}>{v.limit}</p>}
        </div>
      )}
      <p className={styles.when}>Último dato {v.when}</p>
      <p className={styles.note}>
        {v.live
          ? 'El auto lo envía mientras está encendido y con internet.'
          : 'Último dato que el auto envió con conexión; no es en vivo.'}
        {notes.sleepNote && ` ${notes.sleepNote}`}
      </p>
      {remote}
      <CarUpdateInfo {...updateInfo} />
    </Card>
  )
}

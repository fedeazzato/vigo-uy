// A4 "Próximo service" (specs/car-service-reminders-a4.md R4): from the odometer the linked car reports and the vehicle's
// service entries, the next service of the importer's schedule and how far it is. "Registrar service" opens the new-entry form
// prefilled with the car's odometer and the service's name (the draft; nothing is saved until the owner submits it). Hidden
// until the car has reported an odometer.
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  draftLink,
  fetchServiceEntries,
  nextService,
  reminderText,
  type ServiceEntryLite,
} from '../lib/serviceReminder'
import { useCarLink } from '../context/CarLinkContext'
import { formatRelativeTime } from '../lib/format'
import { Alert, Card, CardTitle } from './UI'
import styles from './FirmwareCard.module.css'

export default function ServiceReminderCard() {
  // The odometer comes with the status row of the shared car link; the service entries are read once per vehicle.
  const { status } = useCarLink()
  const vehicleId = status?.vehicle_id ?? null
  const odometerKm = status?.odometer_km ?? null
  const hasOdometer = odometerKm != null
  const [entries, setEntries] = useState<{ vehicleId: string; list: ServiceEntryLite[] } | null>(null)

  useEffect(() => {
    if (!vehicleId || !hasOdometer) return
    let alive = true
    void fetchServiceEntries(vehicleId).then((list) => {
      if (alive) setEntries({ vehicleId, list })
    })
    return () => {
      alive = false
    }
    // Once per vehicle: an odometer that moves while the page is open does not re-read the entries.
  }, [vehicleId, hasOdometer])

  if (!status || odometerKm == null || entries?.vehicleId !== vehicleId) return null
  const data = { odometerKm, observedAt: status.observed_at, entries: entries.list }
  const r = nextService(data.odometerKm, data.entries)
  const text = reminderText(r)

  return (
    <Card>
      <CardTitle icon="🛠️">Próximo service</CardTitle>
      <p className={styles.big}>{r.label}</p>
      {r.state === 'due' ? <Alert type="warning">{text}</Alert> : <p className={styles.own}>{text}</p>}
      <p className={styles.note}>
        Odómetro del auto: {data.odometerKm.toLocaleString('es-UY')} km (
        {formatRelativeTime(new Date(data.observedAt))}).{' '}
        {r.lastService
          ? `Último service registrado: ${r.lastService.odometer_km.toLocaleString('es-UY')} km.`
          : 'Todavía no registraste ningún service.'}{' '}
        Service cada 15.000 km o 12 meses; el primero a los 5.000 km.
      </p>
      {r.state !== 'ok' && (
        <Link to={draftLink(r, data.odometerKm)} className={styles.link}>
          Registrar service
        </Link>
      )}
    </Card>
  )
}

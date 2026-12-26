import { useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle, Alert } from './UI'
import { canControl } from '../lib/carRole'
import { formatTimestampDate, lastSeenLabel, revokeCarDevice } from '../lib/carLink'
import type { CarDevice } from '../types'
import { useCarLink } from '../context/CarLinkContext'
import styles from './CarDevicesCard.module.css'
import formStyles from '../styles/formControls.module.css'
import { confirmDialog } from '../lib/confirmDialog'
import { fetchMyCarLicense } from '../lib/carLicense'

// "Dispositivos vinculados" (specs/car-link-phase0.md R4): the car head
// units linked to the member's vehicle. RLS returns only this vehicle's
// devices; revoking takes effect on the device's next call. The devices and the caller's role come from the shared car link
// (CarLinkContext), read once for the whole page.
export default function CarDevicesCard() {
  // role null = unknown: the button stays, as before roles existed (specs/family-car-roles.md).
  const { devices, devicesError, role, refresh } = useCarLink()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const error = actionError ?? devicesError

  async function revoke(device: CarDevice) {
    // null while licenses are not in use: then nothing is said of them
    const license = (await fetchMyCarLicense()) ? ' Si el auto tiene una licencia, vuelve a la cuenta de su dueño.' : ''
    if (
      !(await confirmDialog(
        `¿Desconectar «${device.name}»? El auto deja de poder enviar datos a tu Vigo. Para volver a usarlo hay que conectar la pantalla de nuevo.${license}`
      ))
    )
      return
    setBusyId(device.id)
    setActionError(null)
    setMessage(null)
    const result = await revokeCarDevice(device.id)
    setBusyId(null)
    if (result.error) {
      setActionError(result.error)
      return
    }
    setMessage(`«${device.name}» quedó desconectado.`)
    void refresh()
  }

  const now = new Date()
  const activeCount = (devices ?? []).filter((d) => !d.revoked_at).length

  return (
    <Card>
      <CardTitle icon="screen">Pantalla del auto conectada</CardTitle>
      {error && <Alert type="danger">{error}</Alert>}
      {message && <Alert type="info">{message}</Alert>}
      {devices === null ? (
        <p className={formStyles.hint}>Cargando dispositivos…</p>
      ) : devices.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyText}>
            Todavía no conectaste la pantalla de tu Vigo. En el auto, abrí <strong>Mi Vigo</strong> y tocá el
            botón de <strong>WikiVigo</strong>: vas a ver un código y un QR.
          </p>
          <Link to="/mi-vigo/vincular" className={styles.linkBtn}>
            Conectar la pantalla
          </Link>
        </div>
      ) : (
        <>
          <ul className={styles.list}>
            {devices.map((d) => (
              <li key={d.id} className={`${styles.row} ${d.revoked_at ? styles.revoked : ''}`}>
                <span className={styles.info}>
                  <span className={styles.name}>{d.name}</span>
                  {/* The version and when the screen was last seen are shown once, as facts: «Software de tu auto» and
                      «Tu auto ahora» (the newest screen). Only with several screens does each say when it was seen. */}
                  <span className={styles.meta}>Conectado el {formatTimestampDate(d.created_at, now)}</span>
                  {d.revoked_at ? (
                    <span className={styles.meta}>Desconectado el {formatTimestampDate(d.revoked_at, now)}</span>
                  ) : (
                    activeCount > 1 && <span className={styles.meta}>{lastSeenLabel(d.last_seen_at, now)}</span>
                  )}
                </span>
                {/* Unlinking is for the vehicle's creator and members with control; the server refuses a view-only member (0070). */}
                {!d.revoked_at && canControl(role) && (
                  <button
                    type="button"
                    className={styles.revokeBtn}
                    onClick={() => void revoke(d)}
                    disabled={busyId !== null}
                  >
                    {busyId === d.id ? 'Desconectando…' : 'Desconectar'}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className={formStyles.hint}>
            ¿Otro auto?{' '}
            <Link to="/mi-vigo/vincular" className={styles.touchLink}>
              Conectar la pantalla
            </Link>
          </p>
        </>
      )}
    </Card>
  )
}

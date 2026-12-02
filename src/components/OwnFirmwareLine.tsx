// Mi Vigo keeps one line about the car's head-unit software (owner decision 2026-11-24 #7); the community table of versions
// (FirmwareCard) lives on Novedades. Hidden until the car reported its version (or before migration 0056).
import { Link } from 'react-router'
import { useCarLink } from '../context/CarLinkContext'
import styles from './accountCards.module.css'

export default function OwnFirmwareLine() {
  // The version comes with the status row the shared car link already reads (car_status.fw_version, 0054).
  const { firmware: mine } = useCarLink()

  if (!mine) return null
  return (
    <p className={styles.blockText}>
      🧩 Tu pantalla: versión <code>{mine}</code> —{' '}
      <Link to="/novedades" className={styles.touchLink}>
        ¿hay una más nueva?
      </Link>
    </p>
  )
}

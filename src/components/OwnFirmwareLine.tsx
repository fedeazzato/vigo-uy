// Mi auto keeps one «Software» fact (owner decision 2026-11-24 #7, specs/my-vigo-ia.md 3.1): the head unit's version, the Mi Vigo
// app on it and the community upgrades' version, named once instead of in three places. The community table of versions
// (FirmwareCard) lives on Novedades. Hidden until the car reported one of them.
import { Link } from 'react-router'
import { Card, FactList, FactRow } from './UI'
import { useVehicleFacts } from '../lib/useVehicleFacts'
import { softwareSummary } from '../lib/vehicleFacts'
import styles from './accountCards.module.css'

export default function OwnFirmwareLine() {
  const { facts } = useVehicleFacts()
  const software = facts ? softwareSummary(facts) : null
  if (!software) return null
  return (
    <Card>
      <FactList>
        <FactRow
          label="Software de tu auto"
          value={software}
          source="car"
          note={
            <>
              Son tres cosas distintas: el sistema de la pantalla, la app Mi Vigo y las mejoras de la comunidad.{' '}
              <Link to="/novedades" className={styles.touchLink}>
                ¿Hay una más nueva?
              </Link>
            </>
          }
        />
      </FactList>
    </Card>
  )
}

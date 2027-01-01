import { Link } from 'react-router'
import AreaPage, { HUB_PATH } from '../components/AreaPage'
import { Card } from '../components/UI'
import CarDataCard, { CarDataPrivacy } from '../components/CarDataCard'
import CarDraftsCard from '../components/CarDraftsCard'
import HiddenPlacesCard from '../components/HiddenPlacesCard'
import ServiceReminderCard from '../components/ServiceReminderCard'
import BestTrips from '../components/BestTrips'
import { useCarLink } from '../context/CarLinkContext'
import { useMyCarData } from '../lib/useMyCarData'
import styles from './DatosPage.module.css'

// «Datos» (/mi-vigo/datos, specs/my-vigo-ia.md 3.2, W3a): what the car has gathered and what the owner logged: the drafts waiting,
// «Datos del auto» (km, battery, consumption, warnings), the next service and the longest trips; and, last, «Privacidad»: what is
// shared with the community and the buttons that delete. The cards moved from «Mi auto» unchanged, apart from taking the sharing
// and delete controls out of the statistics (CarDataPrivacy). Each decides for itself whether it shows.
export default function DatosPage() {
  const { hasCar } = useCarLink()
  const carData = useMyCarData()

  return (
    <AreaPage title="Datos" subtitle="Lo que tu auto fue juntando y lo que registraste vos.">
      <CarDraftsCard />
      <CarDataCard state={carData} />
      <ServiceReminderCard />
      <BestTrips />
      {carData.loaded && !carData.hasData && (
        <Card>
          <p className={styles.text}>
            {hasCar === false
              ? 'Cuando conectes la pantalla de tu auto, acá vas a ver los kilómetros, la batería y el consumo.'
              : 'Todavía no llegaron datos de tu auto. Aparecen después de los primeros viajes y cargas.'}
          </p>
          {hasCar === false && (
            <Link to={HUB_PATH} className={styles.link}>
              Volver a Mi Vigo
            </Link>
          )}
        </Card>
      )}
      <HiddenPlacesCard />
      <CarDataPrivacy state={carData} />
    </AreaPage>
  )
}

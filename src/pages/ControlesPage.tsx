import AreaPage from '../components/AreaPage'
import CarStatusCard from '../components/CarStatusCard'
import CarGuestCard from '../components/CarGuestCard'
import CarLocationCard from '../components/CarLocationCard'
import CarDevicesCard from '../components/CarDevicesCard'
import SendPlaceCard from '../components/SendPlaceCard'
import { CAR_REMOTE_ENABLED } from '../lib/carRemoteFlag'
import { CAR_LOCATION_ENABLED } from '../lib/carLocationFlag'
import { useCarLink } from '../context/CarLinkContext'

// «Controles» (/mi-vigo/controles, specs/my-vigo-ia.md 3.2, W3a): what the owner does to the car from here: «Tu auto ahora» with the
// remote buttons and the orders, guest mode, where the car is and sending it a destination. The cards moved from «Mi auto»
// unchanged and decide for themselves whether they show (role, flag, what the car reported). Without a connected screen there is
// nothing to control: the card that connects it is shown instead.
export default function ControlesPage() {
  const { hasCar } = useCarLink()
  return (
    <AreaPage title="Controles" subtitle="Lo que le pedís a tu auto desde acá.">
      {hasCar === false ? (
        <CarDevicesCard />
      ) : (
        <>
          {/* One "Tu auto ahora" card: status, online/offline and the Control remoto buttons (owner decision 2026-11-24 #2). */}
          <CarStatusCard />
          {/* "Modo invitado" (specs/guest-mode.md R4): creator / control only, once the car reported support. */}
          <CarGuestCard />
          {/* "Dónde está tu auto" (specs/car-location.md R5): creator / control only, opt-in on the car. */}
          {CAR_LOCATION_ENABLED && <CarLocationCard />}
          {CAR_REMOTE_ENABLED && <SendPlaceCard />}
        </>
      )}
    </AreaPage>
  )
}

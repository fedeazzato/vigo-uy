import { Link } from 'react-router'
import AreaPage from '../components/AreaPage'
import { Card, CardTitle } from '../components/UI'
import CarDevicesCard from '../components/CarDevicesCard'
import CarBetaCard from '../components/CarBetaCard'
import CarMoreDetails from '../components/CarMoreDetails'
import OwnFirmwareLine from '../components/OwnFirmwareLine'
import { INSTALLER_FEATURES_PATH } from '../lib/installerFeatures'
import { SELL_PATH } from '../lib/carRelease'
import { useInstallerFeaturesAccess } from '../lib/installerFeaturesAccess'
import styles from './PantallaPage.module.css'

// «Pantalla y mejoras» (/mi-vigo/pantalla, specs/my-vigo-ia.md 3.2, W3b): the screen linked to the car and the software on it, the
// community's improvements, the beta, the service steps and, folded away, the diagnostics and the installer's reports. The cards are the ones «Configuración
// y service» held, unchanged and in the same order; each decides for itself whether it shows (role, beta, what the car reported).
// The route that links a screen (/mi-vigo/vincular?c=, printed by the car as a QR) is not part of this page and does not change.
export default function PantallaPage() {
  const showInstallerFeatures = useInstallerFeaturesAccess() === 'allowed'
  return (
    <AreaPage title="Pantalla y mejoras" subtitle="La pantalla de tu auto y lo que le sumás a tu Vigo.">
      <CarDevicesCard />
      <OwnFirmwareLine />
      <Card>
        <CardTitle icon="community">Mejoras de la comunidad</CardTitle>
        <p className={styles.text}>
          Sumale a tu Vigo las aplicaciones de la comunidad: el modo invitado para el lavadero o el estacionamiento, Waze
          en la pantalla, Android Auto sin cable, un copiloto que te entiende en español, un Centro de Energía inteligente
          (tus viajes y cargas registrados solos, los cargadores de Uruguay a un toque), una dashcam, la radio y la
          galería mejoradas y tu auto en WikiVigo. Se instalan una vez, desde una computadora con Windows.
        </p>
        {showInstallerFeatures && (
          <>
            <Link to={INSTALLER_FEATURES_PATH} className={styles.link}>
              Qué agrega el instalador
            </Link>{' '}
          </>
        )}
        <Link to="/mi-vigo/preparar" className={styles.link}>
          Preparar mi Vigo
        </Link>{' '}
        <Link to="/novedades" className={styles.link}>
          Novedades de las mejoras
        </Link>
      </Card>
      {/* "Probar versiones beta" (specs/car-updates.md "Pedir beta"): creator / control with a connected screen only. */}
      <CarBetaCard />
      <Card>
        <CardTitle icon="maintenance">¿Vas al service?</CardTitle>
        <ol className={styles.steps}>
          <li>Antes de ir: en el instalador tocá «Antes del service».</li>
          <li>Al volver: tocá «Después del service» y vuelven las mejoras y tus ajustes.</li>
        </ol>
        <Link to="/mi-vigo/configuracion" className={styles.link}>
          Ver qué cambió en el auto
        </Link>
      </Card>
      {/* «Vender o entregar el auto» (specs/selling-a-car.md R3): the seller's way out; the pages say who may release. */}
      <Card>
        <CardTitle icon="handover">Vender o entregar el auto</CardTitle>
        <p className={styles.text}>Si el auto deja de ser tuyo, liberalo: quien lo recibe lo conecta a su cuenta. Tu historial queda con vos.</p>
        <Link to={SELL_PATH} className={styles.link}>
          Vender o entregar el auto
        </Link>
      </Card>
      <CarMoreDetails summary="Más detalles (para curiosos)" className={styles.more} />
    </AreaPage>
  )
}

import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AreaRow, Card, CardTitle, Alert, HeadingLevel } from './UI'
import ProfileCard from './ProfileCard'
import VehicleCard from './VehicleCard'
import CarDevicesCard from './CarDevicesCard'
import CarDiagnosticsCard from './CarDiagnosticsCard'
import OwnFirmwareLine from './OwnFirmwareLine'
import PasskeyCard from './PasskeyCard'
import CarBetaCard from './CarBetaCard'
import { useAuth } from '../context/AuthContext'
import { INSTALLER_FEATURES_PATH } from '../lib/installerFeatures'
import { useInstallerFeaturesAccess } from '../lib/installerFeaturesAccess'
import { CONTROLS_PATH, DATA_PATH, VAULT_PATH, type HubGroupId } from '../lib/hubSummary'
import styles from './HubGroups.module.css'

export interface HubAreaStates {
  controls: string
  data: string
  screen: string
  family: string
  vault: string
  account: string
}

interface HubAreasProps {
  states: HubAreaStates
  /** The areas open under their rows. */
  open: ReadonlySet<HubGroupId>
  onToggle: (group: HubGroupId) => void
  /** The vehicle has a connected screen; null until known. Without one the connect card is at the top of the hub. */
  hasCar: boolean | null
  showNamePrompt: boolean
  onDismissNamePrompt: () => void
}

// The six areas of Mi Vigo as rows (specs/my-vigo-ia.md 3.2, W3a). Controles, Datos and Bóveda are pages of their own. Pantalla y
// mejoras, Familia and Cuenta have no page yet (W3b-d): until then their cards stay exactly as they were, in the same order, and
// open in place under their row, so nothing is out of reach and no row leads nowhere. Their cards mount only while open, so the
// closed hub reads and polls nothing for them. Each group goes when its page lands.
export default function HubAreas({ states, open, onToggle, hasCar, showNamePrompt, onDismissNamePrompt }: HubAreasProps) {
  return (
    <section aria-labelledby="hub-areas" className={styles.areas}>
      <h2 id="hub-areas" className={styles.hidden}>
        Áreas de Mi Vigo
      </h2>
      <Row icon="🎛️" title="Controles" state={states.controls} to={CONTROLS_PATH} />
      <Row icon="📊" title="Datos" state={states.data} to={DATA_PATH} />
      <Row icon="🧩" title="Pantalla y mejoras" state={states.screen} group="screen" open={open} onToggle={onToggle}>
        <ScreenGroup hasCar={hasCar} />
      </Row>
      <Row icon="👨‍👩‍👧" title="Familia" state={states.family} group="family" open={open} onToggle={onToggle}>
        <VehicleCard />
      </Row>
      <Row icon="🔐" title="Bóveda" state={states.vault} to={VAULT_PATH} />
      <Row icon="👤" title="Cuenta" state={states.account} group="account" open={open} onToggle={onToggle}>
        <AccountGroup showNamePrompt={showNamePrompt} onDismissNamePrompt={onDismissNamePrompt} />
      </Row>
    </section>
  )
}

interface RowProps {
  icon: string
  title: string
  state: string
  to?: string
  group?: HubGroupId
  open?: ReadonlySet<HubGroupId>
  onToggle?: (group: HubGroupId) => void
  children?: ReactNode
}

function Row({ icon, title, state, to, group, open, onToggle, children }: RowProps) {
  const expanded = group != null && open?.has(group) === true
  const regionId = group ? `hub-group-${group}` : undefined
  return (
    <div>
      <AreaRow
        icon={icon}
        title={title}
        state={state}
        to={to}
        expanded={group ? expanded : undefined}
        onToggle={group && onToggle ? () => onToggle(group) : undefined}
        controls={regionId}
      />
      {expanded && (
        <div id={regionId} className={styles.group}>
          <HeadingLevel level={3}>{children}</HeadingLevel>
        </div>
      )}
    </div>
  )
}

// «Pantalla y mejoras»: what «Configuración y service» held, unchanged. Without a connected screen the screen card is at the top
// of the hub instead (MyVigoHub), so it is not repeated here. The Bóveda card is now its own row.
function ScreenGroup({ hasCar }: { hasCar: boolean | null }) {
  const showInstallerFeatures = useInstallerFeaturesAccess() === 'allowed'
  return (
    <>
      {hasCar === true && <CarDevicesCard />}
      <OwnFirmwareLine />
      <Card>
        <CardTitle icon="🛠️">Mejoras de la comunidad</CardTitle>
        <p className={styles.vaultText}>
          Sumale a tu Vigo las aplicaciones de la comunidad: el modo invitado para el lavadero o el estacionamiento, Waze
          en la pantalla, Android Auto sin cable, un copiloto que te entiende en español, un Centro de Energía inteligente
          (tus viajes y cargas registrados solos, los cargadores de Uruguay a un toque), una dashcam, la radio y la
          galería mejoradas y tu auto en WikiVigo. Se instalan una vez, desde una computadora con Windows.
        </p>
        {showInstallerFeatures && (
          <>
            <Link to={INSTALLER_FEATURES_PATH} className={styles.vaultLink}>
              Qué agrega el instalador
            </Link>{' '}
          </>
        )}
        <Link to="/mi-vigo/preparar" className={styles.vaultLink}>
          Preparar mi Vigo
        </Link>{' '}
        <Link to="/novedades" className={styles.vaultLink}>
          Novedades de las mejoras
        </Link>
      </Card>
      {/* "Probar versiones beta" (specs/car-updates.md "Pedir beta"): creator / control with a connected screen only. */}
      <CarBetaCard />
      <Card>
        <CardTitle icon="🧰">¿Vas al service?</CardTitle>
        <ol className={styles.steps}>
          <li>Antes de ir: en el instalador tocá «Antes del service».</li>
          <li>Al volver: tocá «Después del service» y vuelven las mejoras y tus ajustes.</li>
        </ol>
        <Link to="/mi-vigo/configuracion" className={styles.vaultLink}>
          Ver qué cambió en el auto
        </Link>
      </Card>
      <CarDiagnosticsCard collapsible="Más detalles (para curiosos)" className={styles.more} />
    </>
  )
}

// «Cuenta»: what «Tu cuenta» held, unchanged. The suspended-account notice is at the top of the hub, where it cannot be missed.
function AccountGroup({
  showNamePrompt,
  onDismissNamePrompt,
}: {
  showNamePrompt: boolean
  onDismissNamePrompt: () => void
}) {
  const { profile, user, signOut } = useAuth()
  return (
    <>
      {showNamePrompt && profile && (
        <Alert type="info">
          Elegí cómo querés aparecer en la comunidad — ahora te mostramos como <strong>{profile.display_name}</strong>.
          Podés cambiar tu nombre acá abajo.{' '}
          <button className={styles.dismissBtn} onClick={onDismissNamePrompt}>
            Ocultar
          </button>
        </Alert>
      )}
      <ProfileCard />
      <PasskeyCard />
      {/* The only sign-out on a phone: the sidebar's is hidden at 700 px and below (UX audit F-4). */}
      <Card>
        <CardTitle>Sesión iniciada</CardTitle>
        {user?.email && (
          <p className={styles.vaultText}>
            Entraste como <strong className={styles.email}>{user.email}</strong>.
          </p>
        )}
        <button type="button" className={styles.signOutBtn} onClick={() => void signOut()}>
          Cerrar sesión
        </button>
      </Card>
    </>
  )
}

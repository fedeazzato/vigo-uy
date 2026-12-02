import type { ReactNode } from 'react'
import { AreaRow, Card, CardTitle, Alert, HeadingLevel } from './UI'
import ProfileCard from './ProfileCard'
import VehicleCard from './VehicleCard'
import PasskeyCard from './PasskeyCard'
import { useAuth } from '../context/AuthContext'
import { CONTROLS_PATH, DATA_PATH, SCREEN_PATH, VAULT_PATH, type HubGroupId } from '../lib/hubSummary'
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
  showNamePrompt: boolean
  onDismissNamePrompt: () => void
}

// The six areas of Mi Vigo as rows (specs/my-vigo-ia.md 3.2, W3a). Controles, Datos, Pantalla y mejoras (W3b) and Bóveda are pages
// of their own. Familia and Cuenta have no page yet (W3c-d): until then their cards stay exactly as they were, in the same order,
// and open in place under their row, so nothing is out of reach and no row leads nowhere. Their cards mount only while open, so
// the closed hub reads and polls nothing for them. Each group goes when its page lands.
export default function HubAreas({ states, open, onToggle, showNamePrompt, onDismissNamePrompt }: HubAreasProps) {
  return (
    <section aria-labelledby="hub-areas" className={styles.areas}>
      <h2 id="hub-areas" className={styles.hidden}>
        Áreas de Mi Vigo
      </h2>
      <Row icon="🎛️" title="Controles" state={states.controls} to={CONTROLS_PATH} />
      <Row icon="📊" title="Datos" state={states.data} to={DATA_PATH} />
      <Row icon="🧩" title="Pantalla y mejoras" state={states.screen} to={SCREEN_PATH} />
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

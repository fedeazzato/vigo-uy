import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Card, Alert } from '../components/UI'
import VehicleIdentityCard from '../components/VehicleIdentityCard'
import CarNowSummary from '../components/CarNowSummary'
import CarDevicesCard from '../components/CarDevicesCard'
import HubTodo from '../components/HubTodo'
import HubAreas from '../components/HubGroups'
import { useAuth } from '../context/AuthContext'
import { useCarLink } from '../context/CarLinkContext'
import { useVehicleFacts } from '../lib/useVehicleFacts'
import { softwareSummary } from '../lib/vehicleFacts'
import { useHubSummary } from '../lib/useHubSummary'
import {
  accountState,
  buildTodo,
  controlsState,
  familyState,
  screenState,
  vaultState,
  type HubGroupId,
} from '../lib/hubSummary'
import styles from './MyVigoHub.module.css'

// Default display names assigned by handle_new_user (migration 0018) look
// like "Miembro 1234" — prompt those users to pick a real public name.
const PLACEHOLDER_NAME = /^Miembro \d{4}$/

// «Mi auto», the hub of Mi Vigo (specs/my-vigo-ia.md 3.2, W3a, decision 2026-12-02): which Vigo this is, how the car is now, what is
// waiting («Para hacer») and one row per area with its state in one line. It is read-only (no remote buttons) and cheap: the car's
// data comes from the shared car link, the rest are a few counts (useHubSummary). A row opens an area page (Controles, Datos, Bóveda)
// or, until W3b-d give their pages to Pantalla y mejoras, Familia and Cuenta, opens that group in place.
export default function MyVigoHub() {
  const { status, profile } = useAuth()
  const signedIn = status === 'signedIn'
  const location = useLocation()

  // Which groups are open under their rows. The desktop area buttons open one by navigating here with it in the state.
  const requested = (location.state as { open?: HubGroupId } | null)?.open
  const [open, setOpen] = useState<ReadonlySet<HubGroupId>>(() => new Set(requested ? [requested] : []))
  const [lastRequested, setLastRequested] = useState(requested)
  if (requested !== lastRequested) {
    setLastRequested(requested)
    if (requested) setOpen(new Set([...open, requested]))
  }
  const toggle = (group: HubGroupId) => {
    const next = new Set(open)
    if (next.has(group)) next.delete(group)
    else next.add(group)
    setOpen(next)
  }

  const [namePromptDismissed, setNamePromptDismissed] = useState(false)
  const showNamePrompt =
    !namePromptDismissed && profile != null && PLACEHOLDER_NAME.test(profile.display_name)

  // Whether the vehicle has a connected screen; null until known. Without one «connect the screen» is the first thing to do, so its
  // card replaces «Tu auto ahora» at the top (UX audit F-6). It is the first answer of the shared car link, kept: a screen
  // connected or disconnected while the hub is open does not move the card from one place to the other (it would lose its state).
  const link = useCarLink({ enabled: signedIn })
  const [hasCar, setHasCar] = useState<boolean | null>(null)
  if (hasCar === null && link.hasCar !== null) setHasCar(link.hasCar)

  const { facts } = useVehicleFacts({ enabled: signedIn })
  const summary = useHubSummary(signedIn)
  const todo = buildTodo({
    drafts: summary.drafts,
    service: summary.service,
    vaultKeys: summary.vaultKeys,
    placeholderName: showNamePrompt,
  })

  return (
    <div>
      {/* Signed out, the page is only the identity card: say what signing in adds (UX audit F-7). */}
      {status === 'signedOut' && (
        <Card>
          <p className={styles.text}>
            Iniciá sesión para conectar la pantalla de tu auto, ver sus datos y compartir tu Vigo con tu familia.
          </p>
          <Link to="/login" className={styles.link}>
            Iniciar sesión
          </Link>
        </Card>
      )}

      {signedIn && profile?.banned_at && (
        <Alert type="danger">Tu cuenta está suspendida: no podés publicar contenido nuevo.</Alert>
      )}

      {/* Which Vigo this is (model and colour, the car's odometer): the editor is «Tu Vigo» (/mi-vigo/vehiculo). */}
      <VehicleIdentityCard signedIn={signedIn} />

      {signedIn && (
        <>
          {hasCar === false ? <CarDevicesCard /> : <CarNowSummary />}
          <HubTodo items={todo} loaded={summary.loaded} onOpen={(group) => setOpen(new Set([...open, group]))} />
          <HubAreas
            states={{
              controls: controlsState({ hasCar: link.hasCar, role: link.role, remoteOn: link.remoteOn }),
              data: 'Kilómetros, batería, consumo y avisos del tablero',
              screen: screenState(link.hasCar, facts ? softwareSummary(facts) : null),
              family: familyState(link.role),
              vault: vaultState(summary.vaultKeys),
              account: accountState(profile?.display_name, profile?.city),
            }}
            open={open}
            onToggle={toggle}
            hasCar={hasCar}
            showNamePrompt={showNamePrompt}
            onDismissNamePrompt={() => setNamePromptDismissed(true)}
          />
        </>
      )}
    </div>
  )
}

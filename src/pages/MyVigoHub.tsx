import { useState } from 'react'
import { Link } from 'react-router'
import { Card, Alert } from '../components/UI'
import VehicleIdentityCard from '../components/VehicleIdentityCard'
import CarNowSummary from '../components/CarNowSummary'
import SetupCard from '../components/SetupCard'
import HubTodo from '../components/HubTodo'
import HubAreas from '../components/HubGroups'
import { useAuth } from '../context/AuthContext'
import { useCarLink } from '../context/CarLinkContext'
import { useVehicleFacts } from '../lib/useVehicleFacts'
import { softwareSummary } from '../lib/vehicleFacts'
import { useHubSummary } from '../lib/useHubSummary'
import { useSetupProgress } from '../lib/useSetupProgress'
import { canControl } from '../lib/carRole'
import {
  accountState,
  isPlaceholderName,
  buildTodo,
  controlsState,
  familyState,
  screenState,
  vaultState,
} from '../lib/hubSummary'
import styles from './MyVigoHub.module.css'

// «Mi auto», the hub of Mi Vigo (specs/my-vigo-ia.md 3.2, W3a, decision 2026-12-02): which Vigo this is, how the car is now, what is
// waiting («Para hacer») and one row per area with its state in one line. It is read-only (no remote buttons) and cheap: the car's
// data comes from the shared car link, the rest are a few counts (useHubSummary). Each row opens its area's page (Controles, Datos, Pantalla y
// mejoras, Familia, Bóveda, Cuenta).
export default function MyVigoHub() {
  const { status, profile } = useAuth()
  const signedIn = status === 'signedIn'

  // The default name is a «Para hacer» item that opens Cuenta, where the name is chosen; it stays until the name changes.
  const showNamePrompt = profile != null && isPlaceholderName(profile.display_name)

  // Whether the vehicle has a connected screen; null until known. Without one there is no «Tu auto ahora», and the setup checklist is
  // sure to show (step 4 is open), so it may draw its skeleton. It is the first answer of the shared car link, kept: a screen connected
  // or disconnected while the hub is open does not move the cards around.
  const link = useCarLink({ enabled: signedIn })
  const [hasCar, setHasCar] = useState<boolean | null>(null)
  if (hasCar === null && link.hasCar !== null) setHasCar(link.hasCar)

  const { facts } = useVehicleFacts({ enabled: signedIn })
  const summary = useHubSummary(signedIn)
  // «Empezar con tu Vigo» (specs/setup-checklist.md): first on the hub until all five steps are done; it replaces the «Conectá la
  // pantalla» card (the list of screens is on «Pantalla y mejoras»). The summary's passkey count saves the key read when there is no Bóveda.
  const setup = useSetupProgress({ enabled: signedIn, vaultKeys: summary.loaded ? summary.vaultKeys : 'loading' })
  const setupShown = signedIn && !setup.remembered && setup.view?.complete !== true
  const todo = buildTodo({
    setupShown,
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

      {signedIn && (
        <SetupCard
          progress={setup}
          certain={hasCar === false}
          family={summary.members === 1 && link.roleLoaded && canControl(link.role)}
        />
      )}

      {/* Which Vigo this is (model and color, the car's odometer): the editor is «Tu Vigo» (/mi-vigo/vehiculo). */}
      <VehicleIdentityCard signedIn={signedIn} />

      {signedIn && (
        <>
          {hasCar !== false && <CarNowSummary />}
          <HubTodo items={todo} loaded={summary.loaded} />
          <HubAreas
            states={{
              controls: controlsState({ hasCar: link.hasCar, role: link.role, remoteOn: link.remoteOn }),
              data: 'Kilómetros, batería y consumo',
              screen: screenState(link.hasCar, facts ? softwareSummary(facts) : null),
              family: familyState(link.role, summary.members),
              vault: vaultState(summary.vaultKeys),
              account: accountState(profile?.display_name, profile?.city),
            }}
          />
        </>
      )}
    </div>
  )
}

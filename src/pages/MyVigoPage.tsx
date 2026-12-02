import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  useUserPrefs,
  MODELS,
  COLORS,
  COLOR_HEX,
  COLOR_DARK_TEXT,
  COLOR_BORDER,
} from '../context/UserPrefsContext'
import type { Model, TripLog } from '../types'
import { Card, CardTitle, Alert, SectionGroup } from '../components/UI'
import { CarPreview } from '../components/CarPreview'
import ProfileCard from '../components/ProfileCard'
import VehicleCard from '../components/VehicleCard'
import CarDevicesCard from '../components/CarDevicesCard'
import CarStatusCard from '../components/CarStatusCard'
import CarDraftsCard from '../components/CarDraftsCard'
import CarDataCard from '../components/CarDataCard'
import CarDiagnosticsCard from '../components/CarDiagnosticsCard'
import SendPlaceCard from '../components/SendPlaceCard'
import ServiceReminderCard from '../components/ServiceReminderCard'
import OwnFirmwareLine from '../components/OwnFirmwareLine'
import PasskeyCard from '../components/PasskeyCard'
import { CAR_REMOTE_ENABLED } from '../lib/carRemoteFlag'
import { CAR_LOCATION_ENABLED } from '../lib/carLocationFlag'
import CarLocationCard from '../components/CarLocationCard'
import DeferUntilNear from '../components/DeferUntilNear'
import CarBetaCard from '../components/CarBetaCard'
import CarGuestCard from '../components/CarGuestCard'
import { useAuth } from '../context/AuthContext'
import { useCarLink } from '../context/CarLinkContext'
import { supabase } from '../lib/supabaseClient'
import { formatDate } from '../lib/format'
import { INSTALLER_FEATURES_PATH } from '../lib/installerFeatures'
import { useInstallerFeaturesAccess } from '../lib/installerFeaturesAccess'
import styles from './MyVigoPage.module.css'

const MODEL_INFO: Record<Model, { battery: string; extra: string }> = {
  E2: { battery: '44,94 kWh', extra: 'Autonomía estándar' },
  'E2+': { battery: '51,87 kWh', extra: 'Mayor autonomía · Pack ADAS' },
}

// Default display names assigned by handle_new_user (migration 0018) look
// like "Miembro 1234" — prompt those users to pick a real public name.
const PLACEHOLDER_NAME = /^Miembro \d{4}$/

export default function MyVigoPage() {
  const { model, color, setModel, setColor, clear } = useUserPrefs()
  const { status, profile, user, signOut } = useAuth()
  const showInstallerFeatures = useInstallerFeaturesAccess() === 'allowed'
  const [namePromptDismissed, setNamePromptDismissed] = useState(false)
  const showNamePrompt =
    !namePromptDismissed && profile != null && PLACEHOLDER_NAME.test(profile.display_name)

  // Whether the vehicle has a connected screen; null until known. Without one, "connect the screen" is the first thing to do,
  // so its card goes to the top instead of the middle of the settings (UX audit F-6, specs/my-vigo-ia.md W1).
  // It is the first answer of the shared car link, kept: a screen connected or disconnected while the page is open does not move the
  // card from one place to the other (it would lose its state).
  const { hasCar: linked } = useCarLink({ enabled: status === 'signedIn' })
  const [hasCar, setHasCar] = useState<boolean | null>(null)
  if (hasCar === null && linked !== null) setHasCar(linked)

  return (
    <div>
      {status === 'signedIn' && hasCar === false && <CarDevicesCard />}

      {/* Signed out, the page is only the two pickers: say what signing in adds (UX audit F-7). */}
      {status === 'signedOut' && (
        <Card>
          <p className={styles.vaultText}>
            Iniciá sesión para conectar la pantalla de tu auto, ver sus datos y compartir tu Vigo con tu
            familia.
          </p>
          <Link to="/login" className={styles.vaultLink}>
            Iniciar sesión
          </Link>
        </Card>
      )}

      {(model || color) && (
        <div className={styles.currentSelection}>
          {color && (
            <span
              className={styles.colorDot}
              aria-hidden="true"
              style={{
                background: COLOR_HEX[color],
                border: COLOR_BORDER[color] ? `1.5px solid ${COLOR_BORDER[color]}` : undefined,
              }}
            />
          )}
          <span>
            {model && color ? (
              <>
                Tu Vigo es{' '}
                <strong>
                  {model} {color}
                </strong>
              </>
            ) : model ? (
              <>
                Modelo seleccionado: <strong>{model}</strong>
              </>
            ) : (
              <>
                Color seleccionado: <strong>{color}</strong>
              </>
            )}
          </span>
          <button className={styles.clearBtn} onClick={clear}>
            Limpiar
          </button>
        </div>
      )}

      {/* Desktop: the two pickers sit side by side (plan phase 2, item 5). */}
      <div className={styles.pickersRow}>
        <Card>
          <CardTitle icon="⚙️">Modelo</CardTitle>
          <div className={styles.modelGrid}>
            {MODELS.map((m) => (
              <button
                key={m}
                className={`${styles.modelCard} ${model === m ? styles.selected : ''}`}
                onClick={() => setModel(m)}
                aria-pressed={model === m}
              >
                <div className={styles.modelName}>{m}</div>
                <div className={styles.modelBattery}>{MODEL_INFO[m].battery}</div>
                <div className={styles.modelExtra}>{MODEL_INFO[m].extra}</div>
              </button>
            ))}
          </div>
        </Card>

        <Card>
          <CarPreview color={color} />
          <CardTitle icon="🎨">Color</CardTitle>
          <div className={styles.colorGrid}>
            {COLORS.map((c) => (
              <button
                key={c}
                className={`${styles.swatchBtn} ${color === c ? styles.selected : ''}`}
                onClick={() => setColor(c)}
                aria-pressed={color === c}
              >
                <span
                  className={styles.swatch}
                  aria-hidden="true"
                  style={{
                    background: COLOR_HEX[c],
                    borderColor: COLOR_BORDER[c] ?? 'transparent',
                    color: COLOR_DARK_TEXT[c] ? '#1a1a18' : '#fff',
                  }}
                />
                <span className={styles.colorLabel}>{c}</span>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {status === 'signedIn' && (
        <>
          {/* Each group hides its header while nothing is under it (no car, no data...): the cards decide for themselves. */}
          <SectionGroup
            label="🚗 Tu auto"
            hint="Lo que tu auto manda es privado: lo ven solo quienes comparten tu Vigo, y nada se publica sin que lo confirmes."
            hintClassName={styles.sectionHint}
          >
            {/* One "Tu auto ahora" card: status, online/offline and the Control remoto buttons (owner decision 2026-11-24 #2). */}
            <CarStatusCard />
            {/* "Modo invitado" (specs/guest-mode.md R4): creator / control only, once the car reported support. */}
            <CarGuestCard />
            {/* "Dónde está tu auto" (specs/car-location.md R5): creator / control only, opt-in on the car. */}
            {CAR_LOCATION_ENABLED && <CarLocationCard />}
            {CAR_REMOTE_ENABLED && <SendPlaceCard />}
            <ServiceReminderCard />
            <DeferUntilNear>
              <CarDraftsCard />
            </DeferUntilNear>
          </SectionGroup>

          <DeferUntilNear>
            <SectionGroup label="📊 Datos y estadísticas">
              <CarDataCard />
            </SectionGroup>
          </DeferUntilNear>

          <SectionGroup label="🔧 Configuración y service">
            {/* Without a connected screen this card is at the top of the page instead. */}
            {hasCar === true && <CarDevicesCard />}
            <OwnFirmwareLine />
            <Card>
              <CardTitle icon="🛠️">Mejoras de la comunidad</CardTitle>
              <p className={styles.vaultText}>
                Sumale a tu Vigo las aplicaciones de la comunidad: el modo invitado para el lavadero o el
                estacionamiento, Waze en la pantalla, Android Auto sin cable, un copiloto que te entiende en
                español, un Centro de Energía inteligente (tus viajes y cargas registrados solos, los
                cargadores de Uruguay a un toque), una dashcam, la radio y la galería mejoradas y tu auto en
                WikiVigo. Se instalan una vez, desde una computadora con Windows.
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
            <Card>
              <CardTitle icon="🔐">Bóveda</CardTitle>
              <p className={styles.vaultText}>
                Un lugar seguro para las claves de la dashcam y la clave de respaldo. Se abre solo con tu
                huella o tu cara; ni nosotros podemos leerlas.
              </p>
              <Link to="/mi-vigo/boveda" className={styles.vaultLink}>
                Abrir la bóveda
              </Link>
            </Card>
          </SectionGroup>

          <SectionGroup label="👤 Tu cuenta">
            {profile?.banned_at && (
              <Alert type="danger">Tu cuenta está suspendida: no podés publicar contenido nuevo.</Alert>
            )}
            {showNamePrompt && (
              <Alert type="info">
                Elegí cómo querés aparecer en la comunidad — ahora te mostramos como{' '}
                <strong>{profile.display_name}</strong>. Podés cambiar tu nombre acá abajo.{' '}
                <button className={styles.dismissBtn} onClick={() => setNamePromptDismissed(true)}>
                  Ocultar
                </button>
              </Alert>
            )}
            <ProfileCard />
            <PasskeyCard />
            <DeferUntilNear>
              <VehicleCard />
            </DeferUntilNear>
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
          </SectionGroup>

          <DeferUntilNear>
            <CarDiagnosticsCard collapsible="Más detalles (para curiosos)" className={styles.more} />
          </DeferUntilNear>
        </>
      )}

      {status === 'signedIn' && (
        <DeferUntilNear>
          <BestTrips />
        </DeferUntilNear>
      )}
    </div>
  )
}

// Personal touch instead of the community-wide leaderboard (that lives on /comunidad): the three longest trips logged for the
// user's own vehicle. RLS returns exactly the caller's vehicle; vehicle-mates' trips show up only if public and not hidden.
// Its own component so it fetches only when the end of the page is near (DeferUntilNear).
function BestTrips() {
  const [topTrips, setTopTrips] = useState<TripLog[]>([])

  useEffect(() => {
    const client = supabase
    if (!client) return
    let cancelled = false

    async function load() {
      const { data: vehicle } = await client!.from('vehicles').select('id').maybeSingle()
      if (!vehicle || cancelled) return
      const { data: trips } = await client!
        .from('trip_logs')
        .select('*')
        .eq('vehicle_id', vehicle.id)
        .not('distance_km', 'is', null)
        .order('distance_km', { ascending: false })
        .limit(3)
      if (!cancelled) setTopTrips((trips ?? []) as TripLog[])
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  if (topTrips.length === 0) return null
  return (
    <SectionGroup label="🏁 Tus mejores viajes">
      <Card>
        <CardTitle icon="🏁">Los viajes más largos de tu vehículo</CardTitle>
        <ol className={styles.topTrips}>
          {topTrips.map((trip, i) => (
            <li key={trip.id} className={styles.topTripRow}>
              <span className={styles.topTripMedal} aria-hidden="true">
                {['🥇', '🥈', '🥉'][i]}
              </span>
              <span className={styles.topTripInfo}>
                <span className={styles.topTripTitle}>{trip.title}</span>
                <span className={styles.topTripMeta}>
                  {trip.origin} → {trip.destination} · {formatDate(trip.trip_date)}
                </span>
              </span>
              <span className={styles.topTripKm}>{trip.distance_km!.toLocaleString('es-UY')} km</span>
            </li>
          ))}
        </ol>
      </Card>
    </SectionGroup>
  )
}

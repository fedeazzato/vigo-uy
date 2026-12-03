import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Card, CardTitle, FactList, FactRow } from '../components/UI'
import VehicleEditor from '../components/VehicleEditor'
import PlateField from '../components/PlateField'
import { useAuth } from '../context/AuthContext'
import { useUserPrefs } from '../context/UserPrefsContext'
import { useVehicleFacts } from '../lib/useVehicleFacts'
import {
  batteryFact,
  connectionView,
  fetchBatteryEstimate,
  formatKm,
  softwareSummary,
  whenLabel,
} from '../lib/vehicleFacts'
import styles from './VehiclePage.module.css'

// «Tu Vigo» (/mi-vigo/vehiculo, specs/my-vigo-ia.md W2): the one place where the owner's choices (model, colour, plate) and what
// the connected car reports (odometer, software, online) sit together, each fact once with the chip that says where it comes
// from. The model and colour editor is the same one as ever (UserPrefsContext, mirrored by ProfilePrefsSync): there is no second.
// Public on purpose, like Mi auto: a visitor can still pick a model and colour on this device.
export default function VehiclePage() {
  const { status } = useAuth()
  const signedIn = status === 'signedIn'
  const { model } = useUserPrefs()
  const { facts, now } = useVehicleFacts({ enabled: signedIn, poll: true })
  const hasCar = facts?.hasCar === true

  // The battery estimate comes from the car's charges, so it is read only once a screen is linked.
  const [estimate, setEstimate] = useState<number | null>(null)
  useEffect(() => {
    if (!hasCar) return
    let alive = true
    void fetchBatteryEstimate().then((e) => {
      if (alive) setEstimate(e)
    })
    return () => {
      alive = false
    }
  }, [hasCar])

  const battery = batteryFact(model, hasCar ? estimate : null)
  const software = facts ? softwareSummary(facts) : null
  const connection = connectionView(facts?.lastSeenAt ?? null, now)
  const odometer = facts?.odometer ?? null

  return (
    <div>
      <AreaHeader
        title="Tu Vigo"
        subtitle="Lo que elegiste y lo que tu auto informa, cada dato una sola vez y con su fuente."
      />

      {status === 'signedOut' && (
        <Card>
          <p className={styles.text}>
            Podés elegir el modelo y el color en este aparato. Iniciá sesión para guardarlos en tu cuenta y
            ver acá lo que informa tu auto.
          </p>
          <Link to="/login" className={styles.button}>
            Iniciar sesión
          </Link>
        </Card>
      )}

      <VehicleEditor
        carModel={facts?.reportedModel ?? null}
        carColor={facts?.reportedColor ?? null}
        reported={facts?.reported ?? null}
        now={now}
        hasCar={hasCar}
        signedIn={signedIn}
      />

      {signedIn && (
        <>
          <Card>
            <CardTitle>Datos de tu Vigo</CardTitle>
            {facts === null ? (
              <p className={styles.text}>Cargando…</p>
            ) : (
              <>
                {(battery || hasCar) && (
                  <FactList>
                    {hasCar && odometer && (
                      <FactRow
                        label="Odómetro"
                        value={formatKm(odometer.km)}
                        source="car"
                        when={whenLabel(odometer.at, now)}
                        note="Los viajes y los services que anotaste guardan su propio kilometraje."
                      />
                    )}
                    {battery && (
                      <FactRow
                        label="Batería"
                        value={battery.value}
                        source={battery.source}
                        note={battery.note}
                      />
                    )}
                    {hasCar && software && (
                      <FactRow
                        label="Software"
                        value={software}
                        source="car"
                        note={
                          <>
                            Son tres cosas distintas: el sistema de la pantalla, la app Mi Vigo y las mejoras de la
                            comunidad.{' '}
                            <Link to="/novedades" className={styles.inlineLink}>
                              ¿Hay una más nueva?
                            </Link>
                          </>
                        }
                      />
                    )}
                    {hasCar && (
                      <FactRow
                        label="Conexión"
                        value={connection.value}
                        source="car"
                        note={connection.note}
                      />
                    )}
                  </FactList>
                )}
                {!hasCar && (
                  <>
                    <p className={styles.text}>
                      Cuando conectes la pantalla de tu auto, acá vas a ver su odómetro, la batería, el software y
                      si está en línea.
                    </p>
                    <Link to="/mi-vigo/vincular" className={styles.button}>
                      Conectar la pantalla
                    </Link>
                  </>
                )}
              </>
            )}
          </Card>

          <Card>
            <CardTitle icon="plate">Matrícula</CardTitle>
            <PlateField />
          </Card>
        </>
      )}
    </div>
  )
}

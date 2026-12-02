import { Link } from 'react-router'
import { useUserPrefs, COLOR_HEX, COLOR_BORDER } from '../context/UserPrefsContext'
import { Card, CardTitle, FactList, FactRow, SourceChip } from './UI'
import { useVehicleFacts } from '../lib/useVehicleFacts'
import { formatKm, whenLabel } from '../lib/vehicleFacts'
import styles from './VehicleIdentityCard.module.css'

export const VEHICLE_PATH = '/mi-vigo/vehiculo'

// «Tu Vigo» at the top of «Mi auto» (specs/my-vigo-ia.md W2): which car this is (the owner's model and colour, with their
// chip) and the car's odometer once, with its chip. It replaces the «Tu Vigo es…» strip and the two pickers, which now live on
// the page «Editar» opens. The odometer is shown only here on this page: «Datos del auto» and «Próximo service» no longer repeat it.
export default function VehicleIdentityCard({ signedIn }: { signedIn: boolean }) {
  const { model, color } = useUserPrefs()
  const { facts, now } = useVehicleFacts({ enabled: signedIn })
  const odometer = facts?.odometer ?? null
  const chosen = model || color

  return (
    <Card>
      <CardTitle>Tu Vigo</CardTitle>
      <div className={styles.head}>
        <span
          className={styles.tile}
          aria-hidden="true"
          style={{
            background: color ? COLOR_HEX[color] : undefined,
            border: color && COLOR_BORDER[color] ? `1.5px solid ${COLOR_BORDER[color]}` : undefined,
          }}
        />
        <div className={styles.name}>
          {chosen ? (
            <>
              <strong className={styles.title}>{['Vigo', model, color].filter(Boolean).join(' ')}</strong>
              <SourceChip source="user" />
            </>
          ) : (
            <span className={styles.empty}>Todavía no elegiste el modelo y el color de tu Vigo.</span>
          )}
        </div>
      </div>
      {odometer && (
        <FactList>
          <FactRow
            label="Odómetro"
            value={formatKm(odometer.km)}
            source="car"
            when={whenLabel(odometer.at, now)}
          />
        </FactList>
      )}
      <Link to={VEHICLE_PATH} className={styles.edit}>
        {chosen ? 'Editar' : 'Elegir modelo y color'}
      </Link>
    </Card>
  )
}

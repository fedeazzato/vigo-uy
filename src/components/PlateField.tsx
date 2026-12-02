import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { toFriendlyError } from '../lib/errors'
import { Alert, SourceChip } from './UI'
import styles from './accountCards.module.css'
import formStyles from '../styles/formControls.module.css'

// The vehicle's optional plate (it moved here from «Mi vehículo»: it is a fact about the car, and «Tu Vigo» is where those
// live). RLS returns exactly the caller's vehicle; the plate is visible only to its members, never in the community.
export default function PlateField() {
  const [vehicle, setVehicle] = useState<{ id: string; plate: string | null } | null>(null)
  const [plate, setPlate] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const client = supabase
    if (!client) return
    let alive = true
    void client
      .from('vehicles')
      .select('id, plate')
      .maybeSingle()
      .then(({ data }) => {
        if (!alive || !data) return
        setVehicle(data)
        setPlate(data.plate ?? '')
      })
    return () => {
      alive = false
    }
  }, [])

  async function save() {
    if (!supabase || !vehicle) return
    setBusy(true)
    setError(null)
    setMessage(null)
    const next = plate.trim() || null
    const { error: updateError } = await supabase.from('vehicles').update({ plate: next }).eq('id', vehicle.id)
    setBusy(false)
    if (updateError) {
      setError(toFriendlyError(updateError))
      return
    }
    setVehicle({ ...vehicle, plate: next })
    setMessage('Matrícula guardada.')
  }

  if (!vehicle) return null
  return (
    <div className={formStyles.field}>
      <label className={formStyles.label} htmlFor="vehicle-plate">
        Número de matrícula <SourceChip source="user" />
      </label>
      {error && <Alert type="danger">{error}</Alert>}
      {message && <Alert type="info">{message}</Alert>}
      <div className={styles.inlineRow}>
        <input
          id="vehicle-plate"
          type="text"
          className={formStyles.input}
          value={plate}
          onChange={(e) => setPlate(e.target.value)}
          placeholder="ABC 1234"
        />
        <button
          type="button"
          className={styles.secondaryBtn}
          onClick={() => void save()}
          disabled={busy || plate.trim() === (vehicle.plate ?? '')}
        >
          Guardar
        </button>
      </div>
      <span className={formStyles.hint}>
        Solo la ven los integrantes de tu Vigo. Nunca se muestra en la comunidad.
      </span>
    </div>
  )
}

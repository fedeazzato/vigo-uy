import { FormEvent, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Card, CardTitle, Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import { SCREEN_PATH } from '../lib/hubSummary'
import VaultChecklist from '../components/VaultChecklist'
import UsedCarCard from '../components/UsedCarCard'
import { supabase } from '../lib/supabaseClient'
import {
  MAX_DEVICE_NAME_LENGTH,
  PAIRING_CODE_LENGTH,
  claimCarPairing,
  fetchMyVehicleMemberNames,
  hasLookalikeCharacters,
  isValidPairingCode,
  normalizePairingCode,
  type CarChoice,
  type ClaimedDevice,
} from '../lib/carLink'
import styles from './LinkCarPage.module.css'
import choiceStyles from './SellCar.module.css'
import formStyles from '../styles/formControls.module.css'

// "Vincular auto" (specs/car-link-phase0.md R3): the phone side of the
// TV-login style pairing. The car's QR opens #/mi-vigo/vincular?c=CODE;
// RequireAuth keeps the ?c= across the login detour.
export default function LinkCarPage() {
  const [searchParams] = useSearchParams()
  const [code, setCode] = useState(() =>
    normalizePairingCode(searchParams.get('c') ?? '').slice(0, PAIRING_CODE_LENGTH)
  )
  const [name, setName] = useState('')
  const [members, setMembers] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [capReached, setCapReached] = useState(false)
  // Only when the server cannot tell which of the family's cars the screen is in (migration 0144).
  const [cars, setCars] = useState<CarChoice[]>([])
  const [carId, setCarId] = useState('')
  const [linked, setLinked] = useState<ClaimedDevice | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchMyVehicleMemberNames().then((names) => {
      if (!cancelled) setMembers(names)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const valid = isValidPairingCode(code) && (cars.length === 0 || carId !== '')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    setCapReached(false)
    const result = await claimCarPairing(code, name, carId || undefined)
    setBusy(false)
    if (result.chooseCar) {
      setCars(result.chooseCar)
      setCarId('')
      return
    }
    if (result.error || !result.device) {
      setError(result.error)
      setCapReached(result.capReached === true)
      return
    }
    setLinked(result.device)
  }

  return (
    <div>
      <AreaHeader
        backTo={SCREEN_PATH}
        backLabel="Pantalla y mejoras"
        icon="link"

        title="Conectar la pantalla"
        subtitle="Conectá la pantalla de tu Vigo con WikiVigo, sin escribir tu email en el auto."
      />

      <Card>
        <CardTitle>Código del auto</CardTitle>
        {!supabase && <Alert type="warning">Conectar la pantalla no está disponible en este momento.</Alert>}

        {linked ? (
          <div className={styles.done}>
            <Alert type="success">
              ¡Listo! <strong>{linked.name}</strong> quedó conectado a tu Vigo. En unos segundos la
              pantalla del auto lo va a confirmar.
              {linked.replaced > 0 && (
                <>
                  {' '}
                  {linked.replaced === 1
                    ? 'Reemplazó a la pantalla anterior de este auto, que quedó desconectada.'
                    : `Reemplazó a las ${linked.replaced} pantallas anteriores de este auto, que quedaron desconectadas.`}
                </>
              )}
            </Alert>
            {/* The list of screens is on «Pantalla y mejoras» (the hub shows it only while no screen is connected). */}
            <Link to={SCREEN_PATH} className={styles.primaryLink}>
              Ver pantallas conectadas
            </Link>
            {/* specs/vault-onboarding.md Phase B: the next steps instead of a dead end. */}
            {/* specs/selling-a-car.md R3: after a first connection (not a reinstall that replaced this family's own screen). */}
            {linked.replaced === 0 && <UsedCarCard />}
            <VaultChecklist />
          </div>
        ) : (
          <form className={formStyles.form} onSubmit={submit}>
            <p className={styles.steps}>
              En el auto, abrí <strong>Mi Vigo</strong> y tocá el botón de <strong>WikiVigo</strong>. Escaneá
              el código QR con el teléfono o escribí acá el código de {PAIRING_CODE_LENGTH} caracteres que
              aparece en la pantalla. Vence a los 10 minutos.
            </p>

            {error && (
              <Alert type="danger">
                {error}
                {capReached && (
                  <>
                    {' '}
                    {/* #196: never a dead end; the list, with «Desconectar», is on «Pantalla y mejoras». */}
                    <Link to={SCREEN_PATH}>Ver pantallas conectadas</Link>
                  </>
                )}
              </Alert>
            )}

            <div className={formStyles.field}>
              <label className={formStyles.label} htmlFor="pairing-code">
                Código
              </label>
              <input
                id="pairing-code"
                type="text"
                className={`${formStyles.input} ${styles.codeInput}`}
                value={code}
                onChange={(e) => {
                  setCode(normalizePairingCode(e.target.value).slice(0, PAIRING_CODE_LENGTH))
                  setError(null)
                  setCapReached(false)
                  setCars([])
                  setCarId('')
                }}
                placeholder="K7Q2M9"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-describedby="pairing-code-hint"
              />
              <span id="pairing-code-hint" className={formStyles.hint}>
                {hasLookalikeCharacters(code)
                  ? 'El código del auto no usa las letras I, L ni O, ni los números 0 y 1. Revisalo en la pantalla.'
                  : 'Mayúsculas o minúsculas, da igual.'}
              </span>
            </div>

            <div className={formStyles.field}>
              <label className={formStyles.label} htmlFor="pairing-name">
                Nombre del auto (opcional)
              </label>
              <input
                id="pairing-name"
                type="text"
                className={formStyles.input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Vigo"
                maxLength={MAX_DEVICE_NAME_LENGTH}
              />
              <span className={formStyles.hint}>
                Así lo vas a ver en la lista de pantallas conectadas.
              </span>
            </div>

            {cars.length > 0 && (
              <fieldset className={choiceStyles.fieldset}>
                <legend className={choiceStyles.legend}>¿En qué auto está esta pantalla?</legend>
                {cars.map((car) => (
                  <label key={car.id} className={choiceStyles.choice}>
                    <span className={choiceStyles.choiceText}>
                      <span className={choiceStyles.choiceTitle}>{car.label}</span>
                      <span className={choiceStyles.choiceHint}>
                        {car.screens.length > 0 ? `Pantalla conectada: ${car.screens.join(', ')}` : 'Sin pantalla conectada'}
                      </span>
                    </span>
                    <input type="radio" name="car" value={car.id} checked={carId === car.id} onChange={() => setCarId(car.id)} />
                  </label>
                ))}
              </fieldset>
            )}

            {members.length > 0 && (
              <p className={styles.target}>
                Se va a conectar al Vigo de: <strong>{members.join(', ')}</strong>
              </p>
            )}

            <button type="submit" className={styles.submitBtn} disabled={!valid || busy || !supabase}>
              {busy ? 'Conectando…' : 'Conectar la pantalla'}
            </button>

            <p className={formStyles.hint}>
              El auto solo podrá enviar datos a este Vigo y nada se publica en la comunidad sin que lo
              confirmes desde tu teléfono. Podés desconectarlo cuando quieras en{' '}
              <Link to="/mi-vigo">Mi Vigo</Link>.
            </p>
          </form>
        )}
      </Card>
    </div>
  )
}

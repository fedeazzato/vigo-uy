import { useState, useEffect, FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { PageHeader, Card, FormError, FieldMessage, Alert, Skeleton, Segmented } from '../components/UI'
import { useAuth } from '../context/AuthContext'
import { useUserPrefs, MODELS } from '../context/UserPrefsContext'
import { supabase } from '../lib/supabaseClient'
import { formatRelativeTime, parseLocaleNumber, todayIsoDate } from '../lib/format'
import { createChargingStation, fetchChargingNetworks, fetchChargingStations } from '../lib/communityData'
import { CONNECTORS_BY_CURRENT, DEFAULT_CONNECTOR } from '../lib/stations'
import { clearDraft, loadDraft, saveDraft, type StoredDraft } from '../lib/tripDraftStore'
import { useEntrySubmit } from '../lib/useEntrySubmit'
import { useFieldErrors, type FieldErrors } from '../lib/fieldErrors'
import { useMediaQuery, MOBILE_QUERY } from '../lib/useMediaQuery'
import type {
  ChargingNetwork,
  ChargingStation,
  StationConnector,
  StationCurrentType,
  TripChargingStop,
  Model,
} from '../types'
import CityCombobox from '../components/CityCombobox'
import LocationPicker from '../components/LocationPicker'
import type { LatLng } from '../components/LocationPicker'
import StationPickerModal from '../components/StationPickerModal'
import { NotesField, RatingField, ShareCheckbox } from '../components/EntryFormShell'
import { Icon } from '../components/Icon'
import { LabelGlyph } from '../components/LabelGlyph'
import type { IconName } from '../components/Icon'
import styles from './NewTripLogPage.module.css'
import formStyles from '../styles/formControls.module.css'
import { confirmDialog } from '../lib/confirmDialog'

// The form is a 3-step wizard (mobile redesign): short screens beat one long
// scroll. Step 1 holds the required basics, everything after is optional.
const STEP_TITLES: Record<number, string> = {
  1: 'Lo básico',
  2: '¿Cómo estuvo?',
  3: 'Compartir',
}
const LAST_STEP = 3

// Form state keeps every value as a string; numbers are parsed only on
// submit.
export interface StopDraft {
  name: string
  note: string
  distanceFromPrevious: string
  arrivalPercentage: string
  departurePercentage: string
  durationMinutes: string
  averageSpeed: string
  cost: string
  energyKwh: string
  stationId: string
}

function emptyStop(): StopDraft {
  return {
    name: '',
    note: '',
    distanceFromPrevious: '',
    arrivalPercentage: '',
    departurePercentage: '',
    durationMinutes: '',
    averageSpeed: '',
    cost: '',
    energyKwh: '',
    stationId: '',
  }
}

function stopToDraft(stop: TripChargingStop): StopDraft {
  return {
    name: stop.name,
    note: stop.note ?? '',
    distanceFromPrevious:
      stop.distance_from_previous_km != null ? String(stop.distance_from_previous_km) : '',
    arrivalPercentage: stop.arrival_percentage != null ? String(stop.arrival_percentage) : '',
    departurePercentage: stop.departure_percentage != null ? String(stop.departure_percentage) : '',
    durationMinutes: stop.duration_minutes != null ? String(stop.duration_minutes) : '',
    averageSpeed: stop.average_speed_kmh != null ? String(stop.average_speed_kmh) : '',
    cost: stop.cost_uyu != null ? String(stop.cost_uyu) : '',
    energyKwh: stop.energy_kwh != null ? String(stop.energy_kwh) : '',
    stationId: stop.station_id ?? '',
  }
}

// Everything the new-trip form needs to resume exactly where it left off.
// Only the *new-trip* path is drafted (see specs/trip-draft-autosave.md) --
// editing an already-saved trip never reads or writes this.
export interface TripDraftState {
  step: number
  origin: string
  destination: string
  distanceKm: string
  tripDate: string
  model: Model | ''
  startingCharge: string
  endingCharge: string
  averageSpeed: string
  stops: StopDraft[]
  rating: number | null
  notes: string
  isPublic: boolean
  showDetails: boolean
}

// A draft with nothing but defaults (today's date, the preferred model,
// "compartir" left on) isn't worth persisting -- it would just make an
// untouched form falsely offer to "resume" itself next time. Once any real
// content is present, autosaving kicks in and this also becomes the signal
// to show the "Descartar viaje" action.
function isDraftWorthSaving(s: TripDraftState): boolean {
  return (
    s.origin.trim() !== '' ||
    s.destination.trim() !== '' ||
    s.distanceKm.trim() !== '' ||
    s.stops.length > 0 ||
    s.notes.trim() !== '' ||
    s.rating !== null ||
    s.startingCharge.trim() !== '' ||
    s.endingCharge.trim() !== '' ||
    s.averageSpeed.trim() !== ''
  )
}

function isValidNonNegative(n: number | undefined): boolean {
  return n === undefined || n >= 0
}

function isValidPercentage(n: number | undefined): boolean {
  return n === undefined || (n >= 0 && n <= 100)
}

// The title is derived, not asked for: nobody knows what to "title" a trip,
// and origin/destination already say it all. Exported for tests.
export function tripTitle(origin: string, destination: string): string {
  return `${origin.trim()} → ${destination.trim()}`
}

// A stop with literally nothing filled in (the common case of an "+
// Agregar parada" card the user opened and never touched) is dropped
// silently. Anything else needs a name -- see parseStopDrafts below.
function isBlankStop(s: StopDraft): boolean {
  return (
    !s.name.trim() &&
    !s.stationId &&
    !s.note.trim() &&
    !s.distanceFromPrevious.trim() &&
    !s.arrivalPercentage.trim() &&
    !s.departurePercentage.trim() &&
    !s.durationMinutes.trim() &&
    !s.averageSpeed.trim() &&
    !s.cost.trim() &&
    !s.energyKwh.trim()
  )
}

// Converts the string drafts into the charging_stops jsonb payload,
// validating as it goes. Completely empty stops are skipped; a stop with
// any data but no name/station is a validation error instead of a silent
// drop -- previously any unnamed stop vanished with no warning, taking
// whatever else the user had typed into it along with it. Exported for
// tests: this is the exact shape sent to the database.
export function parseStopDrafts(
  stops: StopDraft[]
): { stops: TripChargingStop[] } | { error: string; field: string } {
  const cleanStops: TripChargingStop[] = []
  for (const [i, s] of stops.entries()) {
    if (isBlankStop(s)) continue
    if (!s.name.trim() && !s.stationId) {
      return {
        error: `Ponele un nombre a la parada ${i + 1} o elegí un cargador de la lista.`,
        field: `stop-${i}-name`,
      }
    }
    const arrival = parseLocaleNumber(s.arrivalPercentage)
    const departure = parseLocaleNumber(s.departurePercentage)
    if (!isValidPercentage(arrival) || !isValidPercentage(departure)) {
      return {
        error: 'Los porcentajes de batería en las paradas deben estar entre 0 y 100.',
        field: `stop-${i}-${isValidPercentage(arrival) ? 'departure' : 'arrival'}`,
      }
    }
    const stopSpeed = parseLocaleNumber(s.averageSpeed)
    if (!isValidNonNegative(stopSpeed)) {
      return { error: 'Escribí la velocidad media entre paradas solo con números.', field: `stop-${i}-speed` }
    }
    const cost = parseLocaleNumber(s.cost)
    if (!isValidNonNegative(cost)) {
      return { error: 'Escribí el costo de la carga solo con números.', field: `stop-${i}-cost` }
    }
    const energy = parseLocaleNumber(s.energyKwh)
    if (energy !== undefined && !(energy > 0)) {
      return { error: 'La energía cargada (kWh) tiene que ser más que cero.', field: `stop-${i}-energy` }
    }
    const stop: TripChargingStop = { name: s.name.trim() }
    if (s.note.trim()) stop.note = s.note.trim()
    const distanceFromPrevious = parseLocaleNumber(s.distanceFromPrevious)
    if (!isValidNonNegative(distanceFromPrevious)) {
      return { error: 'Escribí la distancia entre paradas solo con números.', field: `stop-${i}-distance` }
    }
    if (distanceFromPrevious !== undefined) stop.distance_from_previous_km = distanceFromPrevious
    if (arrival !== undefined) stop.arrival_percentage = arrival
    if (departure !== undefined) stop.departure_percentage = departure
    const duration = parseLocaleNumber(s.durationMinutes)
    if (!isValidNonNegative(duration)) {
      return { error: 'Escribí los minutos de carga solo con números.', field: `stop-${i}-duration` }
    }
    if (duration !== undefined) stop.duration_minutes = duration
    if (stopSpeed !== undefined) stop.average_speed_kmh = stopSpeed
    if (cost !== undefined) stop.cost_uyu = cost
    if (energy !== undefined) stop.energy_kwh = energy
    if (s.stationId) stop.station_id = s.stationId
    cleanStops.push(stop)
  }
  return { stops: cleanStops }
}

// One labeled text input inside a charging-stop card. The ids follow the
// `stop-<index>-<field>` scheme the tests query by.
function StopField({
  id,
  label,
  icon,
  value,
  onChange,
  placeholder,
  inputMode,
  fields,
}: {
  id: string
  label: string
  icon?: IconName
  value: string
  onChange: (value: string) => void
  placeholder: string
  inputMode?: 'numeric' | 'decimal'
  fields: FieldErrors
}) {
  return (
    <div className={formStyles.field}>
      <label className={styles.smallLabel} htmlFor={id}>
        {icon && <LabelGlyph name={icon} size={14} />}
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode={inputMode}
        className={formStyles.input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        {...fields.attrs(id)}
      />
      <FieldMessage id={id} invalid={fields.invalid} />
    </div>
  )
}

// Inline "link this stop to a real station" form: shown for a free-text
// charging stop so its cost data can count toward charging_cost_stats (a
// bare name never does, by design — see D4). Creates the station via the
// shared createChargingStation helper and hands the new row back to the
// parent, which links the stop to it exactly as picking it from the
// dropdown would.
function AddStationInline({
  index,
  name,
  userId,
  networks,
  onCreated,
}: {
  index: number
  name: string
  userId: string
  networks: ChargingNetwork[]
  onCreated: (station: ChargingStation) => void
}) {
  const [open, setOpen] = useState(false)
  const [network, setNetwork] = useState(networks[0]?.slug ?? 'otro')
  const [currentType, setCurrentType] = useState<StationCurrentType>('DC')
  const [connector, setConnector] = useState<StationConnector>(DEFAULT_CONNECTOR.DC)
  const [city, setCity] = useState('')
  const [location, setLocation] = useState<LatLng | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function changeCurrentType(next: StationCurrentType) {
    setCurrentType(next)
    if (!CONNECTORS_BY_CURRENT[next].includes(connector)) {
      setConnector(DEFAULT_CONNECTOR[next])
    }
  }

  async function submit() {
    if (!location) {
      setError('Marcá la ubicación de la estación en el mapa.')
      return
    }
    setBusy(true)
    setError(null)
    const { station, error: createError } = await createChargingStation({
      userId,
      name,
      network,
      city: city.trim() || null,
      connector,
      currentType,
      lat: location.lat,
      lng: location.lng,
    })
    setBusy(false)
    if (createError || !station) {
      setError(createError ?? 'No se pudo agregar la estación.')
      return
    }
    onCreated(station)
    setOpen(false)
  }

  if (!open) {
    return (
      <button type="button" className={styles.addStationBtn} onClick={() => setOpen(true)}>
        + Agregar esta parada como estación de la comunidad
      </button>
    )
  }

  return (
    <div className={styles.addStationInline}>
      {error && <FormError>{error}</FormError>}
      <div className={styles.stopMainRow}>
        <div className={formStyles.field}>
          <label className={styles.smallLabel} htmlFor={`new-station-network-${index}`}>
            <LabelGlyph name="network" size={14} />
            Red
          </label>
          <select
            id={`new-station-network-${index}`}
            className={formStyles.input}
            value={network}
            onChange={(e) => setNetwork(e.target.value)}
          >
            {networks.map((n) => (
              <option key={n.slug} value={n.slug}>
                {n.name}
              </option>
            ))}
          </select>
        </div>
        <div className={formStyles.field}>
          <label className={styles.smallLabel} htmlFor={`new-station-city-${index}`}>
            <LabelGlyph name="pin" size={14} />
            Ciudad
          </label>
          <input
            id={`new-station-city-${index}`}
            type="text"
            className={formStyles.input}
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
        </div>
      </div>
      <div className={styles.stopMainRow}>
        <div className={formStyles.field}>
          <label className={styles.smallLabel} htmlFor={`new-station-current-${index}`}>
            <LabelGlyph name="charge" size={14} />
            Corriente
          </label>
          <select
            id={`new-station-current-${index}`}
            className={formStyles.input}
            value={currentType}
            onChange={(e) => changeCurrentType(e.target.value as StationCurrentType)}
          >
            <option value="AC">AC (lenta)</option>
            <option value="DC">DC (rápida)</option>
          </select>
        </div>
        <div className={formStyles.field}>
          <label className={styles.smallLabel} htmlFor={`new-station-connector-${index}`}>
            <LabelGlyph name="plug" size={14} />
            Conector
          </label>
          <select
            id={`new-station-connector-${index}`}
            className={formStyles.input}
            value={connector}
            onChange={(e) => setConnector(e.target.value as StationConnector)}
          >
            {CONNECTORS_BY_CURRENT[currentType].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className={formStyles.field}>
        <label className={styles.smallLabel}>
          <LabelGlyph name="route" size={14} />
          Ubicación en el mapa
        </label>
        <LocationPicker value={location} onChange={setLocation} />
      </div>
      <div className={styles.stopMainRow}>
        <button type="button" className={styles.addStopBtn} onClick={() => void submit()} disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar estación'}
        </button>
        <button type="button" className={styles.removeStopBtn} onClick={() => setOpen(false)} disabled={busy}>
          Cancelar
        </button>
      </div>
    </div>
  )
}

// One charging stop's whole card: header with remove, the station picker
// (when community stations are loaded), the numeric StopFields and the note.
function StopCard({
  index,
  stop,
  stations,
  networks,
  userId,
  onUpdate,
  onClearStation,
  onOpenPicker,
  onStationCreated,
  onRemove,
  fields,
}: {
  fields: FieldErrors
  index: number
  stop: StopDraft
  stations: ChargingStation[]
  networks: ChargingNetwork[]
  userId: string | null
  onUpdate: (field: keyof StopDraft, value: string) => void
  onClearStation: () => void
  onOpenPicker: () => void
  onStationCreated: (station: ChargingStation) => void
  onRemove: () => void
}) {
  const selectedStation = stations.find((s) => s.id === stop.stationId)
  return (
    <div className={styles.stopCard}>
      <div className={styles.stopHeader}>
        <span className={styles.stopHeaderLabel}>Parada {index + 1}</span>
        <button type="button" className={styles.removeStopBtn} onClick={onRemove}>
          Quitar
        </button>
      </div>

      {stations.length > 0 && (
        <div className={formStyles.field}>
          <span className={styles.smallLabel}>
            <LabelGlyph name="charge" size={14} />
            Cargador
          </span>
          {selectedStation ? (
            <div className={styles.selectedStation}>
              <span className={styles.selectedStationName}>
                {selectedStation.name}
                {selectedStation.city ? ` — ${selectedStation.city}` : ''}
              </span>
              <button type="button" className={styles.removeStopBtn} onClick={onOpenPicker}>
                Cambiar
              </button>
              <button type="button" className={styles.removeStopBtn} onClick={onClearStation}>
                Quitar cargador
              </button>
            </div>
          ) : (
            <button type="button" className={styles.addStationBtn} onClick={onOpenPicker}>
              <LabelGlyph name="search" size={14} />
              Buscar cargador…
            </button>
          )}
        </div>
      )}

      <div className={styles.stopMainRow}>
        {!stop.stationId && (
          <StopField
            fields={fields}
            id={`stop-${index}-name`}
            label="Nombre del cargador"
            value={stop.name}
            onChange={(v) => onUpdate('name', v)}
            placeholder="Nombre del cargador"
          />
        )}
        <StopField
          fields={fields}
          id={`stop-${index}-duration`}
          label="Minutos cargando"
          icon="clock"
          inputMode="numeric"
          value={stop.durationMinutes}
          onChange={(v) => onUpdate('durationMinutes', v)}
          placeholder="35"
        />
      </div>

      <div className={styles.stopMainRow}>
        {!stop.stationId && stop.name.trim() && userId && (
          <AddStationInline
            index={index}
            name={stop.name.trim()}
            userId={userId}
            networks={networks}
            onCreated={onStationCreated}
          />
        )}
      </div>

      <div className={styles.stopMainRow}>
        <StopField
          fields={fields}
          id={`stop-${index}-distance`}
          label="Distancia desde la parada anterior (km)"
          inputMode="numeric"
          value={stop.distanceFromPrevious}
          onChange={(v) => onUpdate('distanceFromPrevious', v)}
          placeholder="80"
        />
        <StopField
          fields={fields}
          id={`stop-${index}-speed`}
          label="Velocidad media hasta acá (km/h)"
          inputMode="decimal"
          value={stop.averageSpeed}
          onChange={(v) => onUpdate('averageSpeed', v)}
          placeholder="90"
        />
      </div>

      <div className={styles.stopMainRow}>
        <StopField
          fields={fields}
          id={`stop-${index}-arrival`}
          label="% al llegar"
          inputMode="numeric"
          value={stop.arrivalPercentage}
          onChange={(v) => onUpdate('arrivalPercentage', v)}
          placeholder="20"
        />
        <StopField
          fields={fields}
          id={`stop-${index}-departure`}
          label="% al salir"
          inputMode="numeric"
          value={stop.departurePercentage}
          onChange={(v) => onUpdate('departurePercentage', v)}
          placeholder="80"
        />
      </div>

      <div className={styles.stopMainRow}>
        <StopField
          fields={fields}
          id={`stop-${index}-cost`}
          label="Costo de la carga (UYU)"
          icon="costs"
          inputMode="decimal"
          value={stop.cost}
          onChange={(v) => onUpdate('cost', v)}
          placeholder="450"
        />
        <StopField
          fields={fields}
          id={`stop-${index}-energy`}
          label="Energía cargada (kWh, según el cargador)"
          icon="charge"
          inputMode="decimal"
          value={stop.energyKwh}
          onChange={(v) => onUpdate('energyKwh', v)}
          placeholder="28,5"
        />
      </div>

      <div className={formStyles.field}>
        <label className={styles.smallLabel} htmlFor={`stop-${index}-note`}>
          <LabelGlyph name="chat" size={14} />
          Nota
        </label>
        <textarea
          id={`stop-${index}-note`}
          rows={3}
          className={`${formStyles.input} ${formStyles.textarea}`}
          value={stop.note}
          onChange={(e) => onUpdate('note', e.target.value)}
          placeholder="Cómo te fue en esta parada (opcional)"
        />
      </div>
    </div>
  )
}

export default function NewTripLogPage() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const { user } = useAuth()
  const { model: preferredModel } = useUserPrefs()
  const navigate = useNavigate()

  // The 3-step wizard exists to shorten phone screens; on desktop the same
  // form renders as a single page (plan: phase 2, item 2).
  const isWizard = useMediaQuery(MOBILE_QUERY)
  const [step, setStep] = useState(1)
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [distanceKm, setDistanceKm] = useState('')
  const [tripDate, setTripDate] = useState(todayIsoDate())
  const [model, setModel] = useState<Model | ''>(() => (isEdit ? '' : (preferredModel ?? '')))
  const [startingCharge, setStartingCharge] = useState('')
  const [endingCharge, setEndingCharge] = useState('')
  const [averageSpeed, setAverageSpeed] = useState('')
  const [stops, setStops] = useState<StopDraft[]>([])
  const [rating, setRating] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [isPublic, setIsPublic] = useState(true)
  // Battery/charge fields are power-user detail, collapsed by default so the
  // form isn't a wall of optional numbers on a phone.
  const [showDetails, setShowDetails] = useState(false)

  // A draft saved from an earlier session, still waiting on a
  // resume-or-discard decision. Only looked up for a genuinely new trip --
  // editing an existing one never touches the draft store. Non-null blocks
  // the normal form from rendering (and from autosaving over the stored
  // draft) until the user picks one of the two options below.
  const [pendingDraft, setPendingDraft] = useState<StoredDraft<TripDraftState> | null>(() =>
    isEdit ? null : loadDraft<TripDraftState>()
  )

  const [loading, setLoading] = useState(isEdit)
  const { submitting, error, setError, submit } = useEntrySubmit('viaje')
  const fields = useFieldErrors(setError)
  const [stations, setStations] = useState<ChargingStation[]>([])
  const [networks, setNetworks] = useState<ChargingNetwork[]>([])
  // Any change flips this on; Cancel then asks before discarding.
  const [dirty, setDirty] = useState(false)
  // Which stop's charger picker is open; null = closed. A single modal
  // instance is reused across every stop card (mirrors CommunityStations'
  // one `mapStations` state for all its per-station "Ver en mapa" links).
  const [pickerForIndex, setPickerForIndex] = useState<number | null>(null)

  useEffect(() => {
    // No supabase guard: the fetchers null-guard the client themselves and
    // resolve empty, which also keeps this testable without env vars.
    void fetchChargingStations().then(({ stations: s }) => setStations(s))
    void fetchChargingNetworks().then(({ networks: n }) => setNetworks(n))
  }, [])

  // The free-text name is hidden while a station is selected, so it must
  // mirror the station's name (the name is what makes a stop count in the
  // payload). Deselecting clears it for the user to type their own.
  function setStopStation(index: number, stationId: string) {
    const station = stations.find((s) => s.id === stationId)
    setStops((prev) => prev.map((s, i) => (i === index ? { ...s, stationId, name: station?.name ?? '' } : s)))
    setDirty(true)
  }

  // "Quitar" on an already-linked stop: same effect as never having picked
  // one, leaving the free-text name field for the user to fill in instead.
  function clearStopStation(index: number) {
    setStopStation(index, '')
  }

  // A stop's free-text name was just formalized into a real station (D4:
  // a bare name never counts toward charging_cost_stats). Link the stop to
  // it exactly as picking it from the dropdown would.
  function handleStationCreated(index: number, station: ChargingStation) {
    setStations((prev) => [...prev, station])
    setStops((prev) =>
      prev.map((s, i) => (i === index ? { ...s, stationId: station.id, name: station.name } : s))
    )
    setDirty(true)
  }

  useEffect(() => {
    if (!isEdit || !supabase) return
    supabase
      .from('trip_logs')
      .select('*')
      .eq('id', id!)
      .single()
      .then(({ data, error }) => {
        if (error || !data) {
          setError('No pudimos abrir este viaje. Revisá tu conexión y probá de nuevo.')
        } else {
          setOrigin(data.origin)
          setDestination(data.destination)
          setDistanceKm(data.distance_km != null ? String(data.distance_km) : '')
          setTripDate(data.trip_date)
          setModel((data.model as Model | null) ?? '')
          setStartingCharge(
            data.starting_charge_percentage != null ? String(data.starting_charge_percentage) : ''
          )
          setEndingCharge(data.ending_charge_percentage != null ? String(data.ending_charge_percentage) : '')
          setAverageSpeed(data.average_speed_kmh != null ? String(data.average_speed_kmh) : '')
          const loadedStops = ((data.charging_stops ?? []) as TripChargingStop[]).map(stopToDraft)
          setStops(loadedStops)
          setRating(data.rating)
          setNotes(data.notes ?? '')
          setIsPublic(data.is_public)
          // Expand the collapsed section when it already holds data,
          // otherwise the user can't see what they saved.
          setShowDetails(
            data.starting_charge_percentage != null ||
              data.ending_charge_percentage != null ||
              data.average_speed_kmh != null ||
              loadedStops.length > 0
          )
        }
        setLoading(false)
      })
  }, [id, isEdit, setError])

  // Autosave: debounced so a burst of keystrokes writes once, not per
  // keystroke. Skipped for edits (drafts are new-trip only) and while a
  // stored draft is still awaiting resume/discard -- saving here would
  // overwrite it with the still-blank form before the user has chosen.
  useEffect(() => {
    if (isEdit || pendingDraft) return
    const state: TripDraftState = {
      step,
      origin,
      destination,
      distanceKm,
      tripDate,
      model,
      startingCharge,
      endingCharge,
      averageSpeed,
      stops,
      rating,
      notes,
      isPublic,
      showDetails,
    }
    const timer = setTimeout(() => {
      if (isDraftWorthSaving(state)) saveDraft(state)
      else clearDraft()
    }, 500)
    return () => clearTimeout(timer)
  }, [
    isEdit,
    pendingDraft,
    step,
    origin,
    destination,
    distanceKm,
    tripDate,
    model,
    startingCharge,
    endingCharge,
    averageSpeed,
    stops,
    rating,
    notes,
    isPublic,
    showDetails,
  ])

  // "Continuar viaje": restores every field from the stored draft.
  function handleResumeDraft() {
    if (!pendingDraft) return
    const s = pendingDraft.state
    setStep(s.step)
    setOrigin(s.origin)
    setDestination(s.destination)
    setDistanceKm(s.distanceKm)
    setTripDate(s.tripDate)
    setModel(s.model)
    setStartingCharge(s.startingCharge)
    setEndingCharge(s.endingCharge)
    setAverageSpeed(s.averageSpeed)
    setStops(s.stops)
    setRating(s.rating)
    setNotes(s.notes)
    setIsPublic(s.isPublic)
    setShowDetails(s.showDetails)
    setPendingDraft(null)
  }

  // "Empezar de nuevo" on the resume prompt: nothing was touched in this
  // session yet, so no confirmation needed -- just drop the old draft.
  function handleDiscardPendingDraft() {
    clearDraft()
    setPendingDraft(null)
  }

  // Resets every field back to a blank new trip.
  function resetForm() {
    setStep(1)
    setOrigin('')
    setDestination('')
    setDistanceKm('')
    setTripDate(todayIsoDate())
    setModel(preferredModel ?? '')
    setStartingCharge('')
    setEndingCharge('')
    setAverageSpeed('')
    setStops([])
    setRating(null)
    setNotes('')
    setIsPublic(true)
    setShowDetails(false)
    setDirty(false)
  }

  // Explicit "Descartar viaje" mid-edit: this one does destroy in-progress
  // work, unlike declining the resume prompt, so it confirms first.
  async function handleDiscardDraft() {
    if (!(await confirmDialog('¿Descartar este viaje? Se va a borrar todo lo que registraste.'))) return
    clearDraft()
    resetForm()
  }

  function addStop() {
    setStops((prev) => [...prev, emptyStop()])
    setDirty(true)
  }

  function updateStop(index: number, field: keyof StopDraft, value: string) {
    setStops((prev) => prev.map((s, i) => (i === index ? { ...s, [field]: value } : s)))
  }

  function removeStop(index: number) {
    setStops((prev) => prev.filter((_, i) => i !== index))
    setDirty(true)
  }

  async function handleCancel() {
    // New trips are autosaved as a draft, so leaving no longer discards
    // anything -- only edits (never drafted) still need the confirmation.
    if (isEdit && dirty && !(await confirmDialog('¿Descartar los cambios sin guardar?'))) return
    void navigate('/mi-vigo/registros')
  }

  // «Atrás»: previous step, or leave the form from step 1.
  function handleBack() {
    if (step > 1) {
      setStep((s) => s - 1)
      setError(null)
      fields.clear()
      return
    }
    void handleCancel()
  }

  // Step 1 fields are validated when leaving the step, so later steps never
  // fail on a field that's no longer on screen.
  function validateBasics(): { field: string; message: string } | null {
    if (!origin.trim() || !destination.trim() || !distanceKm.trim()) {
      const field = !origin.trim() ? 'trip-origin' : !destination.trim() ? 'trip-destination' : 'trip-distance'
      return { field, message: 'Completá origen, destino y distancia.' }
    }
    const distance = parseLocaleNumber(distanceKm)
    if (distance === undefined || !Number.isFinite(distance) || distance < 0) {
      return { field: 'trip-distance', message: 'Escribí la distancia solo con números (por ejemplo 120).' }
    }
    return null
  }

  // The battery and charging details sit in a section that is folded by default: open it so the field that failed exists.
  function failDetail(field: string, message: string) {
    setShowDetails(true)
    fields.fail(field, message)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    fields.clear()

    // Wizard mode: steps 1 and 2 only advance; the trip is saved from the
    // last step. Desktop renders everything at once and submits directly.
    if (isWizard && step < LAST_STEP) {
      if (step === 1) {
        const basicsError = validateBasics()
        if (basicsError) {
          fields.fail(basicsError.field, basicsError.message)
          return
        }
      }
      setError(null)
      setStep((s) => s + 1)
      return
    }

    const basicsError = validateBasics()
    if (basicsError) {
      fields.fail(basicsError.field, basicsError.message)
      if (isWizard) setStep(1)
      return
    }
    if (isPublic && !model) {
      fields.fail('trip-model', 'Elegí tu modelo (E2 o E2+) para compartir el viaje.')
      return
    }

    if (!supabase || !user) return
    const distance = parseLocaleNumber(distanceKm) ?? null
    const startCharge = parseLocaleNumber(startingCharge)
    if (!isValidPercentage(startCharge)) {
      failDetail('trip-starting-charge', 'La batería al salir debe estar entre 0 y 100.')
      return
    }
    const endCharge = parseLocaleNumber(endingCharge)
    if (!isValidPercentage(endCharge)) {
      failDetail('trip-ending-charge', 'La batería al llegar debe estar entre 0 y 100.')
      return
    }
    const avgSpeed = parseLocaleNumber(averageSpeed)
    if (!isValidNonNegative(avgSpeed)) {
      failDetail('trip-avg-speed', 'Escribí la velocidad media solo con números.')
      return
    }

    const parsed = parseStopDrafts(stops)
    if ('error' in parsed) {
      failDetail(parsed.field, parsed.error)
      return
    }
    const cleanStops = parsed.stops

    const payload = {
      title: tripTitle(origin, destination),
      origin: origin.trim(),
      destination: destination.trim(),
      distance_km: distance,
      trip_date: tripDate,
      model: model || null,
      starting_charge_percentage: startCharge ?? null,
      ending_charge_percentage: endCharge ?? null,
      average_speed_kmh: avgSpeed ?? null,
      charging_stops: cleanStops,
      rating,
      notes: notes.trim() || null,
      is_public: isPublic,
    }

    const client = supabase
    const ok = await submit(() =>
      isEdit
        ? client.from('trip_logs').update(payload).eq('id', id!)
        : client.from('trip_logs').insert({ ...payload, user_id: user.id })
    )
    // Only clear the draft once it has actually reached Supabase -- a
    // failed submit (offline, most likely, mid-drive) must leave it in
    // place so the trip isn't lost and the user can just try again later.
    if (ok && !isEdit) clearDraft()
  }

  // Edit mode: show the header + a skeleton instead of a blank screen while
  // the trip being edited loads.
  if (loading) {
    return (
      <div>
        <PageHeader
          icon="route"
          title={isEdit ? 'Editar viaje' : 'Nuevo viaje'}
          subtitle="Contá a dónde fuiste y dónde cargaste. Le sirve a quien haga el mismo camino."
        />
        <Skeleton lines={8} />
      </div>
    )
  }

  // A stored draft is waiting on resume-or-discard: show that choice
  // instead of the (still blank) form underneath.
  if (pendingDraft) {
    return (
      <div>
        <PageHeader
          icon="route"
          title="Nuevo viaje"
          subtitle="Contá a dónde fuiste y dónde cargaste. Le sirve a quien haga el mismo camino."
        />
        <Card>
          <Alert type="info">
            Tenés un viaje sin terminar, guardado {formatRelativeTime(new Date(pendingDraft.savedAt))}.
          </Alert>
          <div className={styles.draftPromptActions}>
            <button type="button" className={formStyles.submitBtnCompact} onClick={handleResumeDraft}>
              Continuar viaje
            </button>
            <button type="button" className={formStyles.backBtn} onClick={handleDiscardPendingDraft}>
              Empezar de nuevo
            </button>
          </div>
        </Card>
      </div>
    )
  }

  // Only offer to discard once there's actually a draft worth discarding --
  // no stray link on a form nobody has touched yet.
  const showDiscardAction =
    !isEdit &&
    isDraftWorthSaving({
      step,
      origin,
      destination,
      distanceKm,
      tripDate,
      model,
      startingCharge,
      endingCharge,
      averageSpeed,
      stops,
      rating,
      notes,
      isPublic,
      showDetails,
    })

  return (
    <div>
      <div className={styles.wizardTop}>
        {isWizard ? (
          <>
            <button type="button" className={formStyles.backBtn} onClick={handleBack} disabled={submitting}>
              <Icon name="back" size={16} />
              Atrás
            </button>
            <span className={styles.stepCounter}>
              Paso {step} de {LAST_STEP}
            </span>
          </>
        ) : (
          <button type="button" className={formStyles.backBtn} onClick={handleCancel} disabled={submitting}>
            <Icon name="back" size={16} />
            Volver
          </button>
        )}
      </div>
      {showDiscardAction && (
        <div className={styles.discardRow}>
          <button type="button" className={styles.discardBtn} onClick={handleDiscardDraft}>
            Descartar viaje
          </button>
        </div>
      )}
      {isWizard ? (
        <PageHeader
          icon="route"
          title={STEP_TITLES[step]}
          subtitle={isEdit ? 'Estás editando un viaje guardado.' : undefined}
        />
      ) : (
        <PageHeader
          icon="route"
          title={isEdit ? 'Editar viaje' : 'Nuevo viaje'}
          subtitle="Contá a dónde fuiste y dónde cargaste. Le sirve a quien haga el mismo camino."
        />
      )}

      <Card>
        {error && <FormError scroll={!fields.invalid}>{error}</FormError>}

        <form
          className={`${formStyles.form} ${styles.formWide}`}
          onSubmit={handleSubmit}
          onChange={(e) => {
            setDirty(true)
            fields.onFormChange(e)
          }}
        >
          {(!isWizard || step === 1) && (
            <>
              <div className={formStyles.row}>
                <div className={formStyles.field}>
                  <label className={formStyles.label} htmlFor="trip-origin">
                    <LabelGlyph name="pin" />
                    Origen
                  </label>
                  <CityCombobox
                    id="trip-origin"
                    required
                    value={origin}
                    onChange={setOrigin}
                    placeholder="Montevideo"
                    {...fields.attrs('trip-origin')}
                  />
                  <FieldMessage id="trip-origin" invalid={fields.invalid} />
                </div>
                <div className={formStyles.field}>
                  <label className={formStyles.label} htmlFor="trip-destination">
                    <LabelGlyph name="flag" />
                    Destino
                  </label>
                  <CityCombobox
                    id="trip-destination"
                    required
                    value={destination}
                    onChange={setDestination}
                    placeholder="Punta del Este"
                    {...fields.attrs('trip-destination')}
                  />
                  <FieldMessage id="trip-destination" invalid={fields.invalid} />
                </div>
              </div>

              <div className={formStyles.row}>
                <div className={formStyles.field}>
                  <label className={formStyles.label} htmlFor="trip-date">
                    <LabelGlyph name="calendar" />
                    Fecha
                  </label>
                  <input
                    id="trip-date"
                    required
                    type="date"
                    className={formStyles.input}
                    value={tripDate}
                    onChange={(e) => setTripDate(e.target.value)}
                  />
                </div>
                <div className={formStyles.field}>
                  <label className={formStyles.label} htmlFor="trip-distance">
                    <LabelGlyph name="distance" />
                    Distancia (km)
                  </label>
                  <input
                    id="trip-distance"
                    required
                    type="text"
                    inputMode="numeric"
                    className={formStyles.input}
                    value={distanceKm}
                    onChange={(e) => setDistanceKm(e.target.value)}
                    placeholder="140"
                    {...fields.attrs('trip-distance')}
                  />
                  <FieldMessage id="trip-distance" invalid={fields.invalid} />
                </div>
              </div>
            </>
          )}

          {(!isWizard || step === 3) && (
            <>
              <div className={styles.shareBlock}>
                <div className={formStyles.field}>
                  <span className={formStyles.label}>
                    <LabelGlyph name="car" />
                    Modelo
                  </span>
                  <Segmented
                    id="trip-model"
                    {...fields.attrs('trip-model')}
                    label="Modelo"
                    options={MODELS.map((m) => ({ value: m, label: m }))}
                    value={model}
                    onChange={(m) => {
                      setModel(m)
                      setDirty(true)
                    }}
                    className={styles.modelPicker}
                  />
                  <FieldMessage id="trip-model" invalid={fields.invalid} />
                  {isPublic && !model && fields.invalid?.id !== 'trip-model' && (
                    <span className={styles.modelHint}>
                      Elegí E2 o E2+ para poder compartir el viaje con la comunidad.
                    </span>
                  )}
                </div>

                <ShareCheckbox checked={isPublic} onChange={setIsPublic} />
              </div>

              <button
                type="button"
                className={styles.disclosureBtn}
                onClick={() => setShowDetails((o) => !o)}
                aria-expanded={showDetails}
              >
                {showDetails ? 'Ocultar detalles de batería y carga' : 'Agregar detalles de batería y carga'}
                <Icon
                  name="chevron"
                  size={16}
                  className={`${styles.disclosureChevron} ${showDetails ? styles.disclosureChevronOpen : ''}`}
                />
              </button>

              {showDetails && (
                <div className={styles.detailsSection}>
                  <div className={formStyles.row}>
                    <div className={formStyles.field}>
                      <label className={formStyles.label} htmlFor="trip-starting-charge">
                        <LabelGlyph name="battery" />
                        Batería al salir (%)
                      </label>
                      <input
                        id="trip-starting-charge"
                        type="text"
                        inputMode="numeric"
                        className={formStyles.input}
                        value={startingCharge}
                        onChange={(e) => setStartingCharge(e.target.value)}
                        placeholder="90"
                        {...fields.attrs('trip-starting-charge')}
                      />
                      <FieldMessage id="trip-starting-charge" invalid={fields.invalid} />
                    </div>
                    <div className={formStyles.field}>
                      <label className={formStyles.label} htmlFor="trip-ending-charge">
                        <LabelGlyph name="battery" />
                        Batería al llegar (%)
                      </label>
                      <input
                        id="trip-ending-charge"
                        type="text"
                        inputMode="numeric"
                        className={formStyles.input}
                        value={endingCharge}
                        onChange={(e) => setEndingCharge(e.target.value)}
                        placeholder="15"
                        {...fields.attrs('trip-ending-charge')}
                      />
                      <FieldMessage id="trip-ending-charge" invalid={fields.invalid} />
                    </div>
                  </div>

                  <div className={formStyles.field}>
                    <label className={formStyles.label} htmlFor="trip-avg-speed">
                      <LabelGlyph name="clock" />
                      Velocidad media del viaje (km/h)
                    </label>
                    <input
                      id="trip-avg-speed"
                      type="text"
                      inputMode="decimal"
                      className={formStyles.input}
                      value={averageSpeed}
                      onChange={(e) => setAverageSpeed(e.target.value)}
                      placeholder="95"
                      {...fields.attrs('trip-avg-speed')}
                    />
                    <FieldMessage id="trip-avg-speed" invalid={fields.invalid} />
                  </div>

                  <div className={formStyles.field}>
                    <span className={formStyles.label}>
                      <LabelGlyph name="charge" />
                      Paradas de carga
                    </span>
                    {stops.length === 0 && (
                      <p className={styles.emptyStops}>
                        ¿Cargaste en el camino? Sumá cada parada abajo. Si no paraste, seguí nomás.
                      </p>
                    )}
                    <div className={styles.stopsList}>
                      {stops.map((stop, index) => (
                        <StopCard
                          key={index}
                          index={index}
                          stop={stop}
                          stations={stations}
                          networks={networks}
                          userId={user?.id ?? null}
                          onUpdate={(field, value) => updateStop(index, field, value)}
                          onClearStation={() => clearStopStation(index)}
                          onOpenPicker={() => setPickerForIndex(index)}
                          onStationCreated={(station) => handleStationCreated(index, station)}
                          onRemove={() => removeStop(index)}
                          fields={fields}
                        />
                      ))}
                    </div>
                    <button type="button" className={styles.addStopBtn} onClick={addStop}>
                      + Agregar parada
                    </button>
                    <StationPickerModal
                      open={pickerForIndex !== null}
                      onClose={() => setPickerForIndex(null)}
                      stations={stations}
                      networks={networks}
                      onSelect={(station) => {
                        if (pickerForIndex !== null) setStopStation(pickerForIndex, station.id)
                      }}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {(!isWizard || step === 2) && (
            <>
              <RatingField
                label="¿Cómo estuvo el viaje?"
                icon="star"
                value={rating}
                onChange={(v) => {
                  setRating(v)
                  setDirty(true)
                }}
              />

              <NotesField
                id="trip-notes"
                value={notes}
                onChange={setNotes}
                placeholder="Contanos cómo te fue..."
              />
            </>
          )}

          <button type="submit" className={formStyles.submitBtn} disabled={submitting}>
            {isWizard && step < LAST_STEP
              ? 'Siguiente'
              : submitting
                ? 'Guardando…'
                : isEdit
                  ? 'Guardar cambios'
                  : 'Guardar viaje'}
          </button>
        </form>
      </Card>
    </div>
  )
}

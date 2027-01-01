// «Revisar y publicar» a trip sent from the car (/mi-vigo/borradores/:id, specs/trip-publish.md, #292). The preview is the database's
// own answer: what the owner sees under «Así lo ven los demás» is what gets stored. The same page changes a trip already published.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Alert, Badge, Card, CardTitle, Segmented, Skeleton, StatGrid, Switch } from '../components/UI'
import { Icon } from '../components/Icon'
import { LabelGlyph } from '../components/LabelGlyph'
import CityCombobox from '../components/CityCombobox'
import StationPickerModal from '../components/StationPickerModal'
import TripRouteMap from '../components/TripRouteMap'
import { TripDrives } from '../components/TripCarData'
import { RouteMap } from '../components/TripCard'
import { NotesField, RatingField } from '../components/EntryFormShell'
import { useAuth } from '../context/AuthContext'
import { useUserPrefs } from '../context/UserPrefsContext'
import { confirmDialog } from '../lib/confirmDialog'
import { fetchChargingNetworks, fetchChargingStations, invalidateCommunityCache } from '../lib/communityData'
import { draftCharges, draftToTripState, markDraft } from '../lib/carTripDrafts'
import { loadDraft, saveDraft } from '../lib/tripDraftStore'
import { formatDate } from '../lib/format'
import { tripToStops } from '../lib/tripStops'
import { haversineKm } from '../lib/geo'
import { DRAFTS_PATH } from '../lib/hubSummary'
import {
  HIDE_KM,
  carFigures,
  defaultKm,
  deleteFullRoute,
  driveLines,
  driveText,
  fetchDraftRow,
  fetchPublishDraft,
  fetchTripFields,
  firstPoint,
  hiddenSummary,
  isCountryside,
  lastPoint,
  placesToShow,
  previewTrip,
  proposeTown,
  publishTrip,
  stayText,
  stopPositions,
  stopWhen,
} from '../lib/tripPublish'
import type { HideKm, LatLng, PublishChoice, PublishDraft, PublishPlace, PublishPreview, TripFields } from '../lib/tripPublish'
import type { CarTripDraftRow, ChargingNetwork, ChargingStation, Model } from '../types'
import styles from './TripPublishPage.module.css'
import formStyles from '../styles/formControls.module.css'

const ACTIVITY_PATH = '/mi-vigo/registros'
const MODELS = [
  { value: 'E2', label: 'E2' },
  { value: 'E2+', label: 'E2+' },
] as const

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo' })
const shortTime = (ms: number) => new Date(ms).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false })
const shortDay = (ms: number) => {
  const t = new Date(ms).toLocaleDateString('es-UY', { weekday: 'short', day: 'numeric' })
  return t.charAt(0).toUpperCase() + t.slice(1)
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const near = (a: LatLng, b: LatLng) => haversineKm({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }) <= 0.3

/** A square around a point, to frame it with its area. */
function around([lat, lng]: LatLng, km: number): LatLng[] {
  const d = km / 111
  const e = d / Math.cos((lat * Math.PI) / 180)
  return [
    [lat - d, lng - e],
    [lat + d, lng + e],
  ]
}

function Header({ title, subtitle, onBack }: { title: string; subtitle?: string; onBack?: () => void }) {
  if (!onBack) return <AreaHeader backTo={DRAFTS_PATH} backLabel="Borradores del auto" icon="route" title={title} subtitle={subtitle} />
  return (
    <>
      <button type="button" className={formStyles.backBtn} onClick={onBack}>
        <Icon name="back" size={16} />
        Tu viaje
      </button>
      <h1 className={styles.subTitle}>{title}</h1>
      {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
    </>
  )
}

const TextButton = ({ children, onClick, label }: { children: ReactNode; onClick: () => void; label?: string }) => (
  <button type="button" className={styles.link} onClick={onClick} aria-label={label}>
    {children}
  </button>
)

// ── What is hidden ───────────────────────────────────────────────────────

interface HideViewProps {
  draft: PublishDraft
  preview: PublishPreview
  choice: PublishChoice
  lines: LatLng[][]
  towns: { start: string; end: string }
  busy: boolean
  onChoice: (c: PublishChoice) => void
  onDone: () => void
}

function placeHint(p: PublishPlace, towns: { start: string; end: string }): string {
  if (p.locked) return 'Ya lo escondiste en otro viaje, así que acá también.'
  if (p.key === 'start') return towns.start
  if (p.key === 'end') return towns.end
  const stay = p.stay_min ? stayText(p.stay_min) : ''
  if (p.reason === 'no_station') return `Cargaste en un lugar sin cargador conocido y el auto estuvo ahí ${stay}: puede ser una casa.`
  if (p.reason === 'gap') return 'Acá falta un tramo: el recorrido se corta y vuelve a empezar.'
  if (p.station) return `El auto estuvo ${stay} cerca de ${p.station}, no justo ahí: puede ser una casa.`
  return `El auto estuvo ${stay} parado: puede ser una casa.`
}

function placeLabel(p: PublishPlace): string {
  return p.key === 'start' ? 'Esconder la salida' : p.key === 'end' ? 'Esconder la llegada' : `Esconder ${stopWhen(p.at ?? 0)}`
}

function HideView({ draft, preview, choice, lines, towns, busy, onChoice, onDone }: HideViewProps) {
  const [who, setWho] = useState<'all' | 'own'>('all')
  const [focus, setFocus] = useState('start')
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => top.current?.scrollIntoView?.(), [])
  const km = choice.km ?? 1
  const places = placesToShow(preview.own.places)
  const start = lines[0]?.[0]
  const end = lines[lines.length - 1]?.slice(-1)[0]
  const charges = draftCharges(draft.row)
  const point = (key: string): LatLng | undefined => {
    if (key === 'start') return start
    if (key === 'end') return end
    const at = places.find((p) => p.key === key)?.at
    const c = charges.find((x) => key.startsWith('charge:') && x.started_at === at)
    if (c?.lat != null && c.lon != null) return [c.lat, c.lon]
    // a stop without a charge position: where the drive before it ended
    const i = draft.drives.filter((d) => d.ended_at <= (at ?? 0) + 60_000).length - 1
    return driveLines(draft, [i])[0]?.slice(-1)[0]
  }
  const target = point(focus)
  const frame = focus === 'all' || !target ? lines.flat() : around(target, km * 4)
  const country = [start, end].some((p) => p && isCountryside(p))
  const sameEnds = start && end && near(start, end)
  return (
    <div ref={top}>
      <Header title="Qué se esconde" subtitle="Elegí qué parte del recorrido no se ve. Lo escondido no sale de tu cuenta." onBack={onDone} />
      <Card>
        <Segmented
          block
          label="Quién lo ve"
          value={who}
          onChange={setWho}
          className={styles.gap}
          options={[
            { value: 'all', label: 'Lo ven todos' },
            { value: 'own', label: 'Lo ves vos' },
          ]}
        />
        <div className={busy ? styles.busy : ''}>
          <TripRouteMap
            tall
            lines={preview.public.lines}
            own={who === 'own' ? { lines, areas: preview.own.areas } : null}
            focus={frame}
            label={who === 'own' ? 'Tu recorrido, con lo escondido marcado' : 'El recorrido como lo ven todos'}
          />
        </div>
        <Segmented
          block
          label="Parte del mapa"
          value={['start', 'end', 'all'].includes(focus) ? focus : null}
          onChange={setFocus}
          className={styles.gap}
          options={[
            { value: 'start', label: 'Salida' },
            { value: 'end', label: 'Llegada' },
            { value: 'all', label: 'Todo' },
          ]}
        />
        {places.map((p) => (
          <Switch
            key={p.key}
            checked={p.hidden}
            disabled={p.locked}
            hint={placeHint(p, towns)}
            onChange={(on) => {
              setFocus(p.key)
              const next = { ...choice.places, [p.key]: on ? ('hide' as const) : ('show' as const) }
              // the same place at both ends: one switch moves the other
              if (sameEnds && (p.key === 'start' || p.key === 'end')) next.start = next.end = next[p.key]
              onChoice({ ...choice, places: next })
            }}
          >
            {placeLabel(p)}
          </Switch>
        ))}
        {sameEnds && <p className={styles.hint}>Saliste y llegaste al mismo lugar: se esconden o se muestran juntos.</p>}
        <p className={styles.label}>Cuánto, como mínimo</p>
        <Segmented
          block
          label="Cuánto, como mínimo"
          value={String(km)}
          onChange={(v) => onChoice({ ...choice, km: Number(v) as HideKm })}
          options={HIDE_KM.map((v) => ({ value: String(v), label: `${v} km` }))}
        />
        <p className={styles.hint}>
          {country
            ? 'Un extremo del viaje está fuera de los pueblos que conocemos, por eso empezamos con 5 km. Si cerca hay pocas casas, elegí 10 km.'
            : 'En la ciudad, 1 km alcanza. En el campo elegí 5 o 10 km: si cerca hay pocas casas, 1 km no esconde la tuya.'}
        </p>
        <p className={styles.hint}>La zona escondida no está centrada en tu casa. Se usa la misma en todos tus viajes desde ahí.</p>
        <div className={styles.gap} />
        <Switch
          checked={choice.route === false}
          onChange={(on) => {
            const next = { ...choice }
            if (on) next.route = false
            else delete next.route
            onChoice(next)
          }}
          hint="Se ven las ciudades, los cargadores y los datos, sin tu camino."
        >
          Publicar sin el recorrido
        </Switch>
        <details className={styles.details}>
          <summary>¿Qué tan escondido queda?</summary>
          <p className={styles.hint}>
            Nadie ve la parte escondida, ni tu casa marcada. Pero se sabe en qué zona empieza o termina el viaje, qué día fue y tu nombre en WikiVigo. Si en
            esa zona hay muy pocas casas, elegí 10 km o no publiques el recorrido. Publicalo cuando ya hayas vuelto. Quien te conoce puede reconocer el viaje
            igual, y si alguien guardó una copia, cambiarlo después no la borra.
          </p>
        </details>
      </Card>
      <button type="button" className={`${styles.primary} ${styles.full}`} onClick={onDone}>
        Listo
      </button>
    </div>
  )
}

// ── The draft, when the database cannot publish yet ──────────────────────

function UseInForm({ id, stations }: { id: string; stations: ChargingStation[] }) {
  const navigate = useNavigate()
  const { model } = useUserPrefs()
  const [row, setRow] = useState<CarTripDraftRow | null>(null)
  useEffect(() => {
    void fetchDraftRow(id).then(setRow)
  }, [id])
  async function use() {
    if (!row) return
    // The trip form keeps one local draft; don't overwrite an unfinished trip without asking.
    if (loadDraft() !== null && !(await confirmDialog('Tenés un viaje sin terminar en el formulario. ¿Reemplazarlo por este?'))) return
    saveDraft(draftToTripState(row, stations, model ?? ''))
    await markDraft(row.id, 'used')
    void navigate('/viajes/nuevo')
  }
  return (
    <Card>
      <p className={styles.text}>Todavía no se puede publicar con un toque. Podés usar este viaje para completar el formulario.</p>
      <button type="button" className={`${styles.primary} ${styles.full}`} disabled={!row} onClick={() => void use()}>
        Usar para registrar el viaje
      </button>
    </Card>
  )
}

// ── The page ─────────────────────────────────────────────────────────────

export default function TripPublishPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { model: preferredModel } = useUserPrefs()
  const [draft, setDraft] = useState<PublishDraft | 'unavailable' | null | undefined>(undefined)
  const [published, setPublished] = useState<TripFields | null>(null)
  const [stations, setStations] = useState<ChargingStation[]>([])
  const [networks, setNetworks] = useState<ChargingNetwork[]>([])
  const [choice, setChoice] = useState<PublishChoice | null>(null)
  const [preview, setPreview] = useState<PublishPreview | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [asked, setAsked] = useState(0)
  const [view, setView] = useState<'preview' | 'hide'>('preview')
  const [error, setError] = useState<string | null>(null)
  const [origin, setOrigin] = useState<string | null>(null)
  const [destination, setDestination] = useState<string | null>(null)
  const [date, setDate] = useState<string | null>(null)
  const [model, setModel] = useState<Model | null>(null)
  const [rating, setRating] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [editFields, setEditFields] = useState(false)
  const [picking, setPicking] = useState<number | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const d = await fetchPublishDraft(id)
      const trip = d && d !== 'unavailable' && d.tripId ? await fetchTripFields(d.tripId) : null
      if (cancelled) return
      if (d && d !== 'unavailable') {
        setChoice(d.choice ?? { km: defaultKm(driveLines(d, d.drives.map((_, i) => i))) })
        if (trip) {
          setPublished(trip)
          setOrigin(trip.origin)
          setDestination(trip.destination)
          setDate(trip.trip_date)
          setModel(trip.model)
          setRating(trip.rating)
          setNotes(trip.notes ?? '')
        }
      }
      setDraft(d)
    })()
    void fetchChargingStations().then(({ stations: s }) => !cancelled && setStations(s))
    void fetchChargingNetworks().then(({ networks: n }) => !cancelled && setNetworks(n))
    return () => {
      cancelled = true
    }
  }, [id])

  useEffect(() => {
    if (!choice) return
    let cancelled = false
    setLoadingPreview(true)
    void previewTrip(id, choice).then((r) => {
      if (cancelled) return
      setLoadingPreview(false)
      if ('error' in r) {
        if (r.code === 'unavailable') setDraft('unavailable')
        setError(r.error)
      } else {
        setError(null)
        setPreview(r)
      }
    })
    return () => {
      cancelled = true
    }
  }, [id, choice, asked])

  const ready = draft && draft !== 'unavailable' ? draft : null
  const included = preview?.own.drives_in
  const lines = useMemo(() => (ready && included ? driveLines(ready, included) : []), [ready, included])

  if (draft === undefined || (ready && !preview && !error)) {
    return (
      <div>
        <Header title="Tu viaje" />
        <Skeleton lines={8} />
      </div>
    )
  }
  if (draft === 'unavailable') {
    return (
      <div>
        <Header title="Tu viaje" />
        <UseInForm id={id} stations={stations} />
      </div>
    )
  }
  if (!ready || !preview || !choice) {
    return (
      <div>
        <Header title="Tu viaje" />
        <Alert type="danger">{error ?? 'No encontramos este viaje. Puede que ya lo hayas descartado.'}</Alert>
        {ready && (
          <button type="button" className={styles.secondary} onClick={() => setAsked((n) => n + 1)}>
            Probar de nuevo
          </button>
        )}
      </div>
    )
  }
  if (done) {
    return (
      <div>
        <Header title={published ? 'Listo, tu viaje cambió' : 'Viaje publicado'} />
        <Card>
          <p className={styles.text}>Ya lo ven los demás. Lo encontrás en «Mi actividad», donde podés cambiar lo que se ve, hacerlo privado o borrarlo.</p>
          <Link to={ACTIVITY_PATH} className={`${styles.primary} ${styles.full}`}>
            Ver en Mi actividad
          </Link>
        </Card>
      </div>
    )
  }

  const pub = preview.public
  const own = preview.own
  const start = lines[0]?.[0]
  const end = lines[lines.length - 1]?.slice(-1)[0]
  const isHidden = (key: string) => own.places.some((p) => p.key === key && p.hidden)
  const towns = { start: start ? proposeTown(start, isHidden('start')) : '', end: end ? proposeTown(end, isHidden('end')) : '' }
  const fields = {
    origin: (origin ?? towns.start).trim(),
    destination: (destination ?? towns.end).trim(),
    trip_date: date ?? dayFormat.format(ready.drives[own.drives_in[0]].started_at),
    model: model ?? preferredModel ?? null,
    rating,
    notes,
    is_public: published?.is_public ?? true,
  }
  const missing = [!fields.origin && 'de dónde saliste', !fields.destination && 'a dónde llegaste', !fields.model && 'qué modelo tenés'].filter(Boolean)
  const byOther = !!ready.tripId && published?.user_id !== user?.id
  const showFields = editFields || missing.length > 0 || origin === '' || destination === ''

  const change = (next: PublishChoice) => {
    setError(null)
    setChoice(next)
  }
  const toggle = (key: 'drives_out' | 'stops_out', n: number) => {
    const now = choice[key] ?? []
    change({ ...choice, [key]: now.includes(n) ? now.filter((x) => x !== n) : [...now, n].sort((a, b) => a - b) })
  }

  if (view === 'hide') {
    return (
      <>
        {error && <Alert type="danger">{error}</Alert>}
        <HideView draft={ready} preview={preview} choice={choice} lines={lines} towns={towns} busy={loadingPreview} onChoice={change} onDone={() => setView('preview')} />
      </>
    )
  }

  async function publish() {
    if (!preview || !choice) return
    if (preview.own.areas.length === 0 && preview.public.lines.length > 0) {
      const ok = await confirmDialog('Se va a ver exactamente de dónde saliste y a dónde llegaste. ¿Publicar igual?', { confirmLabel: 'Publicar igual' })
      if (!ok) return
    }
    setPublishing(true)
    setError(null)
    const r = await publishTrip(id, choice, fields, preview.fingerprint)
    setPublishing(false)
    if ('error' in r) {
      setError(r.error)
      if (r.code === 'changed') setAsked((n) => n + 1)
      return
    }
    invalidateCommunityCache()
    setDone(true)
  }

  async function forgetRoute() {
    const ok = await confirmDialog(
      '¿Borrar el recorrido completo? El viaje publicado queda como está y ya no vas a poder mostrar lo que hoy está escondido. No se puede deshacer.'
    )
    if (!ok) return
    if (await deleteFullRoute(id)) void navigate(ACTIVITY_PATH)
    else setError('No pudimos borrarlo. Probá de nuevo.')
  }

  const charges = own.charges
  const rows = [
    ...ready.drives.map((d, i) => ({ kind: 'drive' as const, i, at: d.started_at, d })),
    ...charges.map((c) => ({ kind: 'charge' as const, i: c.n, at: c.started_at, c })),
  ].sort((a, b) => a.at - b.at)
  const nCharges = charges.filter((c) => c.included).length
  const parts = ready.realDrives ? own.drives_in.length : ready.row.trip_count
  const tooMany = pub.charging_stops.length > 20
  const trip = { ...pub, origin: fields.origin || 'Falta el origen', destination: fields.destination || 'Falta el destino', model: fields.model }

  return (
    <div>
      <Header
        title={published ? 'Cambiar lo que se ve' : missing.length ? 'Tu viaje, casi listo' : 'Tu viaje, listo para publicar'}
        subtitle={`${plural(parts, 'tramo', 'tramos')}${nCharges ? ` y ${plural(nCharges, 'carga', 'cargas')}, en un solo viaje` : ''}. ${published ? 'Cambiá lo que quieras y guardá.' : 'Revisalo y publicalo.'}`}
      />
      <div className={styles.page}>
        <section className={styles.bar}>
          {error && <Alert type="danger">{error}</Alert>}
          {byOther ? (
            <p>
              <Icon name="info" size={16} />
              Este viaje lo publicó otra persona de tu familia. Solo esa persona puede cambiarlo.
            </p>
          ) : (
            <p>
              <Icon name={missing.length || tooMany ? 'info' : 'guest'} size={16} />
              <span>
                {missing.length
                  ? `Decinos ${missing.join(' y ')}.`
                  : tooMany
                    ? 'Un viaje muestra hasta 20 paradas. Sacá algunas en «Qué incluye».'
                    : own.places.length > 0
                      ? choice.route === false
                        ? 'Se publica sin el recorrido.'
                        : hiddenSummary(own.places)
                      : 'El auto no mandó el recorrido.'}
              </span>
            </p>
          )}
          <button
            type="button"
            className={`${styles.primary} ${styles.full}`}
            disabled={byOther || missing.length > 0 || tooMany || loadingPreview || publishing}
            onClick={() => void publish()}
          >
            {publishing ? 'Publicando…' : published ? 'Guardar cambios' : 'Publicar viaje'}
          </button>
        </section>

        <div className={`${styles.seen} ${loadingPreview ? styles.busy : ''}`}>
          <Card>
            <CardTitle icon="community">Así lo ven los demás</CardTitle>
            {pub.lines.length > 0 ? (
              <TripRouteMap lines={pub.lines} charges={stopPositions(pub, stations)} start={firstPoint(pub)} end={lastPoint(pub)} label="El recorrido como lo ven todos" />
            ) : (
              <div className={styles.noMap}>
                <Icon name="info" size={18} />
                <span>
                  {lines.length === 0
                    ? 'El auto no mandó el recorrido.'
                    : choice.route === false
                      ? 'Elegiste no publicar el recorrido.'
                      : 'El viaje es corto y queda escondido entero, así que se publica sin el recorrido.'}{' '}
                  El mapa une las ciudades y los cargadores por la ruta, sin tu camino exacto.
                </span>
              </div>
            )}
            <div className={styles.tripTitle}>
              {trip.origin} → {trip.destination}
            </div>
            <div className={styles.meta}>
              {fields.model && <Badge color="blue">{fields.model}</Badge>}
              {formatDate(fields.trip_date)}
              {published && !published.is_public && <Badge color="gray">Privado</Badge>}
            </div>
            {showFields ? (
              <div className={styles.fields}>
                <div className={formStyles.field}>
                  <label className={formStyles.label} htmlFor="origin">
                    <LabelGlyph name="pin" />
                    Origen
                  </label>
                  <CityCombobox id="origin" value={origin ?? towns.start} onChange={setOrigin} placeholder="Montevideo" />
                </div>
                <div className={formStyles.field}>
                  <label className={formStyles.label} htmlFor="destination">
                    <LabelGlyph name="flag" />
                    Destino
                  </label>
                  <CityCombobox id="destination" value={destination ?? towns.end} onChange={setDestination} placeholder="Punta del Este" />
                </div>
                <div className={formStyles.field}>
                  <label className={formStyles.label} htmlFor="date">
                    <LabelGlyph name="calendar" />
                    Fecha
                  </label>
                  <input id="date" type="date" className={formStyles.input} value={fields.trip_date} onChange={(e) => e.target.value && setDate(e.target.value)} />
                </div>
                <div className={formStyles.field}>
                  <span className={formStyles.label}>
                    <LabelGlyph name="car" />
                    Modelo
                  </span>
                  <Segmented label="Modelo" value={fields.model} onChange={setModel} options={MODELS} />
                </div>
              </div>
            ) : (
              <TextButton onClick={() => setEditFields(true)}>
                <Icon name="pencil" size={14} />
                Cambiar ciudades, fecha o modelo
              </TextButton>
            )}
            <StatGrid stats={[{ value: `${pub.distance_approx ? '≈ ' : ''}${(pub.distance_km ?? 0).toLocaleString('es-UY')} km`, label: 'Distancia' }, ...carFigures(pub)]} />
            <div className={styles.stops}>
              <RouteMap stops={tripToStops(trip)} />
            </div>
            <TripDrives trip={trip} />
            {pub.has_gap && <p className={styles.hint}>Falta un tramo: el viaje lo dice.</p>}
          </Card>
        </div>

        {own.places.length > 0 && (
          <div className={styles.hide}>
            <Card>
              <CardTitle icon="guest">Qué se esconde</CardTitle>
              {choice.route === false && <p className={styles.text}>No se publica el recorrido.</p>}
              {placesToShow(own.places).map((p) => (
                <div className={styles.row} key={p.key}>
                  <div className={styles.rowMain}>
                    {p.key === 'start' ? 'La salida' : p.key === 'end' ? 'La llegada' : stopWhen(p.at ?? 0).replace(/^l/, 'L')}
                    <small>{p.hidden ? `Escondida, al menos ${choice.km ?? 1} km alrededor` : 'Se ve'}</small>
                  </div>
                </div>
              ))}
              <TextButton onClick={() => setView('hide')}>Cambiar qué se esconde</TextButton>
            </Card>
          </div>
        )}

        <div className={styles.included}>
          <Card>
            <CardTitle icon="distance">Qué incluye</CardTitle>
            <p className={styles.only}>
              <Icon name="lock" size={14} />
              Estos datos solo los ves vos
            </p>
            {rows.map((r) => {
              if (r.kind === 'drive') {
                const isIn = own.drives_in.includes(r.i)
                const soc = r.d.start_soc != null && r.d.end_soc != null ? `Batería ${r.d.start_soc} → ${r.d.end_soc} %` : ''
                const text = driveText({ after_stops: 0, climate_pct: r.d.climate_pct, outside_temp_c: r.d.temp_c, outside_temp_approx: r.d.temp_approx }, false)
                const name = `${shortDay(r.d.started_at)}, ${shortTime(r.d.started_at)} · ${r.d.distance_km.toLocaleString('es-UY', { maximumFractionDigits: 0 })} km`
                return (
                  <div className={`${styles.row} ${isIn ? '' : styles.out}`} key={`d${r.i}`}>
                    <Icon name="car" size={20} className={styles.rowIcon} />
                    <div className={styles.rowMain}>
                      {name}
                      <small>{[soc, text].filter(Boolean).join(' · ')}</small>
                    </div>
                    {ready.realDrives && (!isIn || own.drives_in.length > 1) && (
                      <TextButton label={`${isIn ? 'Sacar' : 'Poner'} el tramo ${name}`} onClick={() => toggle('drives_out', r.i)}>
                        {isIn ? 'Sacar' : 'Poner'}
                      </TextButton>
                    )}
                  </div>
                )
              }
              const { c } = r
              const name = c.station_name ?? 'Carga sin cargador conocido'
              const minutes = Math.round((c.ended_at - c.started_at) / 60000)
              const picked = choice.stations?.[c.n]
              return (
                <div className={`${styles.row} ${c.included ? '' : styles.out}`} key={`c${c.n}`}>
                  <Icon name="charge" size={20} className={styles.rowIcon} />
                  <div className={styles.rowMain}>
                    {name}
                    <small>
                      {[
                        shortTime(c.started_at),
                        stayText(minutes),
                        c.start_soc != null && c.end_soc != null && `${c.start_soc} → ${c.end_soc} %`,
                        c.included && c.hidden && 'sin mostrar el lugar',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                    {c.included && (!c.station_id || picked) && (
                      <TextButton
                        onClick={() => {
                          if (!picked) return setPicking(c.n)
                          const stationsLeft = { ...choice.stations }
                          const placesLeft = { ...choice.places }
                          delete stationsLeft[c.n]
                          delete placesLeft[`charge:${c.n}`]
                          change({ ...choice, stations: stationsLeft, places: placesLeft })
                        }}
                      >
                        {picked ? 'No fue en este cargador' : 'Elegir el cargador'}
                      </TextButton>
                    )}
                  </div>
                  <TextButton label={`${c.included ? 'Sacar' : 'Poner'} la carga en ${name}`} onClick={() => toggle('stops_out', c.n)}>
                    {c.included ? 'Sacar' : 'Poner'}
                  </TextButton>
                </div>
              )
            })}
          </Card>
        </div>

        <div className={styles.notes}>
          <Card>
            <RatingField label="¿Cómo estuvo?" icon="star" value={rating} onChange={setRating} />
            <NotesField id="notes" value={notes} onChange={setNotes} placeholder="Contanos cómo te fue (opcional)" />
            <p className={styles.hint}>No escribas direcciones ni nombres: las notas las ve cualquiera.</p>
          </Card>
          {published && !byOther && (
            <Card>
              <p className={styles.text}>Guardamos el recorrido completo, solo para tu familia, para que puedas cambiar lo que se ve.</p>
              <TextButton onClick={() => void forgetRoute()}>Borrar el recorrido completo</TextButton>
            </Card>
          )}
        </div>
      </div>
      <StationPickerModal
        open={picking != null}
        onClose={() => setPicking(null)}
        stations={stations}
        networks={networks}
        onSelect={(s) => {
          if (picking != null)
            change({ ...choice, stations: { ...choice.stations, [picking]: s.id }, places: { ...choice.places, [`charge:${picking}`]: 'show' } })
          setPicking(null)
        }}
      />
    </div>
  )
}

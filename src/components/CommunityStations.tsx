import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle, Alert, Badge } from './UI'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { toFriendlyError } from '../lib/errors'
import { parseLocaleNumber } from '../lib/format'
import { foldAccents } from '../lib/cities'
import {
  createChargingStation,
  fetchChargingNetworks,
  fetchChargingStations,
  fetchChargingCostStats,
  fetchStationReliability,
  invalidateCommunityCache,
  pickCostStat,
  reliabilityLevel,
} from '../lib/communityData'
import type {
  ChargingCostStat,
  ChargingNetwork,
  ChargingStation,
  StationConnector,
  StationCurrentType,
  StationReliability,
  StationReportStatus,
} from '../types'
import styles from './CommunityStations.module.css'
import formStyles from '../styles/formControls.module.css'
import CityCombobox from './CityCombobox'
import LocationPicker from './LocationPicker'
import type { LatLng } from './LocationPicker'
import StationsMap from './StationsMap'
import FollowButton from './FollowButton'
import { Icon } from './Icon'
import { invalidateStationAlerts, useStationAlerts } from '../lib/stationAlerts'
import { formatRelativeTime } from '../lib/format'
import { ocmFilterFor, type OcmFilter } from '../lib/ocmStations'
import {
  CONNECTORS_BY_CURRENT,
  COUNTRIES,
  COUNTRY_LABELS,
  CURRENT_TYPES,
  DEFAULT_CONNECTOR,
} from '../lib/stations'

// Every connector value the schema allows, in a fixed sensible display
// order (AC pair, DC pair, then the two current-agnostic ones) — the
// filter narrows this down to whichever are actually present in the data.
const ALL_CONNECTORS: StationConnector[] = ['Tipo 2', 'Tipo 1', 'CCS2', 'CCS1', 'GB/T', 'Sin cable']

// Fixed round tiers rather than every distinct max_power_kw in the data —
// exact values like 43 kW aren't a threshold anyone filters by; these three
// cover the AC/DC power classes members actually care about.
const POWER_TIERS = [30, 60, 80]

// Shared <option> list for both the add-station network picker and the
// filter toolbar's network picker — grouped by country (UY first, 'otro'
// last, per COUNTRIES' order).
function NetworkOptions({ networks }: { networks: ChargingNetwork[] }) {
  return (
    <>
      {COUNTRIES.map((country) => {
        const options = networks.filter((n) => n.country === country)
        if (options.length === 0) return null
        return (
          <optgroup key={country} label={COUNTRY_LABELS[country]}>
            {options.map((n) => (
              <option key={n.slug} value={n.slug}>
                {n.name}
              </option>
            ))}
          </optgroup>
        )
      })}
    </>
  )
}

// Community-maintained charging stations (D4): locations submitted by
// members, reliability from one-tap reports, and cost per kWh COMPUTED from
// what members actually paid on their trips — never stored as a field.
export default function CommunityStations() {
  const { user, status } = useAuth()

  const [networks, setNetworks] = useState<ChargingNetwork[]>([])
  const [stations, setStations] = useState<ChargingStation[]>([])
  const [costStats, setCostStats] = useState<ChargingCostStat[]>([])
  const [reliability, setReliability] = useState<StationReliability[]>([])
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [alertsKey, setAlertsKey] = useState(0)
  const alerts = useStationAlerts(alertsKey)

  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [network, setNetwork] = useState('ute')
  const [city, setCity] = useState('')
  const [currentType, setCurrentType] = useState<StationCurrentType>('DC')
  const [connector, setConnector] = useState<StationConnector>(DEFAULT_CONNECTOR.DC)

  // Connector depends on the current type: switching AC/DC resets the
  // connector when the current pick doesn't exist on that side.
  function changeCurrentType(next: StationCurrentType) {
    setCurrentType(next)
    if (!CONNECTORS_BY_CURRENT[next].includes(connector)) {
      setConnector(DEFAULT_CONNECTOR[next])
    }
  }
  const [maxPowerKw, setMaxPowerKw] = useState('')
  const [accessNotes, setAccessNotes] = useState('')
  const [location, setLocation] = useState<LatLng | null>(null)
  const [busy, setBusy] = useState(false)
  // Also doubles as the modal's open flag: null means closed. Holds either
  // the full filtered list ("Ver en mapa" in the toolbar) or a single
  // station (a station's own "Ver en mapa" link), plus the Open Charge Map
  // filters for the toolbar map (specs/ocm-proxy.md D5; null = WikiVigo only).
  const [mapView, setMapView] = useState<{ stations: ChargingStation[]; ocm: OcmFilter | null } | null>(null)

  const [providerFilter, setProviderFilter] = useState('')
  const [cityQuery, setCityQuery] = useState('')
  const [connectorFilter, setConnectorFilter] = useState('')
  const [minPowerFilter, setMinPowerFilter] = useState('')
  const hasActiveFilter =
    providerFilter !== '' || cityQuery.trim() !== '' || connectorFilter !== '' || minPowerFilter !== ''

  // Connector options are derived from what's actually in the data (not
  // the full schema enum) so the filter never offers a choice that would
  // always return zero results. Power tiers stay fixed (POWER_TIERS).
  const availableConnectors = useMemo(() => {
    const present = new Set(stations.map((s) => s.connector))
    return ALL_CONNECTORS.filter((c) => present.has(c))
  }, [stations])

  const filteredStations = useMemo(() => {
    const q = foldAccents(cityQuery.trim())
    const minPower = minPowerFilter ? Number(minPowerFilter) : null
    return stations.filter((s) => {
      if (providerFilter && s.network !== providerFilter) return false
      if (q && !foldAccents(s.city ?? '').includes(q)) return false
      if (connectorFilter && s.connector !== connectorFilter) return false
      if (minPower != null && (s.max_power_kw == null || s.max_power_kw < minPower)) return false
      return true
    })
  }, [stations, providerFilter, cityQuery, connectorFilter, minPowerFilter])

  const load = useCallback(async () => {
    const [networksRes, stationsRes, statsRes, reliabilityRes] = await Promise.all([
      fetchChargingNetworks(),
      fetchChargingStations(),
      fetchChargingCostStats(),
      fetchStationReliability(),
    ])
    setNetworks(networksRes.networks)
    setStations(stationsRes.stations)
    setCostStats(statsRes.stats)
    setReliability(reliabilityRes.rows)
    setError(networksRes.error ?? stationsRes.error ?? statsRes.error ?? reliabilityRes.error)
  }, [])

  useEffect(() => {
    if (!supabase) return
    void load()
  }, [load])

  async function addStation(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !user) return
    if (!name.trim()) {
      setError('Ponele un nombre a la estación (por ejemplo «UTE Rocha centro»).')
      return
    }
    const power = parseLocaleNumber(maxPowerKw) ?? null
    if (power != null && (!Number.isFinite(power) || power < 0)) {
      setError('Escribí la potencia solo con números (por ejemplo 60).')
      return
    }
    if (!location) {
      setError('Marcá la ubicación de la estación en el mapa.')
      return
    }
    setBusy(true)
    setError(null)
    setMessage(null)
    const { error: insertError } = await createChargingStation({
      userId: user.id,
      name: name.trim(),
      network,
      city: city.trim() || null,
      connector,
      currentType,
      maxPowerKw: power,
      accessNotes: accessNotes.trim() || null,
      lat: location.lat,
      lng: location.lng,
    })
    setBusy(false)
    if (insertError) {
      setError(insertError)
      return
    }
    setMessage('Estación agregada. ¡Gracias por aportar!')
    setName('')
    setCity('')
    setMaxPowerKw('')
    setAccessNotes('')
    setLocation(null)
    setShowForm(false)
    void load()
  }

  async function report(stationId: string, reportStatus: StationReportStatus) {
    if (!supabase || !user) return
    setError(null)
    setMessage(null)
    const { error: reportError } = await supabase.from('station_reports').insert({
      station_id: stationId,
      user_id: user.id,
      status: reportStatus,
    })
    if (reportError) {
      setError(toFriendlyError(reportError))
      return
    }
    invalidateCommunityCache()
    invalidateStationAlerts()
    setAlertsKey((k) => k + 1)
    setMessage('Reporte registrado. ¡Gracias!')
    void load()
  }

  if (!supabase) return null

  // Networks arrive sorted (UY first, 'otro' last); only non-empty groups
  // render.
  const byNetwork = networks
    .map((net) => ({
      network: net,
      stations: filteredStations.filter((s) => s.network === net.slug),
    }))
    .filter((group) => group.stations.length > 0)
  const noResultsFromFilter = hasActiveFilter && byNetwork.length === 0

  return (
    <>
      {error && <Alert type="danger">{error}</Alert>}
      {message && <Alert type="info">{message}</Alert>}

      <Card>
        <CardTitle icon="pin">Estaciones aportadas por la comunidad</CardTitle>
        <p className={styles.intro}>
          Los precios salen de lo que pagaron otros dueños en el último año (no son tarifas oficiales). Si
          pasaste por un cargador, contá cómo te fue: así todos saben cuáles andan.
        </p>

        <div className={styles.introActions}>
          {status === 'signedIn' && (
            <button type="button" className={styles.addBtn} onClick={() => setShowForm((o) => !o)}>
              {showForm ? 'Cancelar' : '+ Agregar estación'}
            </button>
          )}
          <button
            type="button"
            className={styles.mapBtn}
            aria-label="Ver todas las estaciones en el mapa"
            onClick={() =>
              setMapView({
                stations: filteredStations,
                // OCM has no WikiVigo network or city: with those filters the map stays WikiVigo-only.
                ocm:
                  providerFilter || cityQuery.trim() ? null : ocmFilterFor(connectorFilter, minPowerFilter),
              })
            }
          >
            <Icon name="route" size={18} />
            Ver en mapa
          </button>
        </div>
        <StationsMap
          stations={mapView?.stations ?? []}
          ocm={mapView?.ocm ?? null}
          open={mapView !== null}
          onClose={() => setMapView(null)}
        />

        {status !== 'signedIn' && (
          <p className={styles.intro}>
            <Link to="/login">Iniciá sesión</Link> para agregar estaciones o reportar su estado.
          </p>
        )}

        <div className={styles.filterToolbar}>
          <div className={styles.filterFields}>
            <div className={styles.stationField}>
              <label className={styles.stationLabel} htmlFor="station-filter-network">
                <Icon name="network" size={16} className={formStyles.labelGlyph} />
                Red
              </label>
              <select
                id="station-filter-network"
                className={formStyles.input}
                value={providerFilter}
                onChange={(e) => setProviderFilter(e.target.value)}
              >
                <option value="">Todas las redes</option>
                <NetworkOptions networks={networks} />
              </select>
            </div>
            <div className={styles.stationField}>
              <label className={styles.stationLabel} htmlFor="station-filter-city">
                <Icon name="pin" size={16} className={formStyles.labelGlyph} />
                Ciudad
              </label>
              <input
                id="station-filter-city"
                type="search"
                className={formStyles.input}
                value={cityQuery}
                onChange={(e) => setCityQuery(e.target.value)}
                placeholder="Rocha"
              />
            </div>
            <div className={styles.stationField}>
              <label className={styles.stationLabel} htmlFor="station-filter-connector">
                <Icon name="plug" size={16} className={formStyles.labelGlyph} />
                Conector
              </label>
              <select
                id="station-filter-connector"
                className={formStyles.input}
                value={connectorFilter}
                onChange={(e) => setConnectorFilter(e.target.value)}
              >
                <option value="">Cualquiera</option>
                {availableConnectors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.stationField}>
              <label className={styles.stationLabel} htmlFor="station-filter-power">
                <Icon name="charge" size={16} className={formStyles.labelGlyph} />
                Potencia mínima
              </label>
              <select
                id="station-filter-power"
                className={formStyles.input}
                value={minPowerFilter}
                onChange={(e) => setMinPowerFilter(e.target.value)}
              >
                <option value="">Cualquiera</option>
                {POWER_TIERS.map((kw) => (
                  <option key={kw} value={kw}>
                    {kw} kW o más
                  </option>
                ))}
              </select>
            </div>
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              className={styles.clearFiltersBtn}
              onClick={() => {
                setProviderFilter('')
                setCityQuery('')
                setConnectorFilter('')
                setMinPowerFilter('')
              }}
            >
              Limpiar filtros
            </button>
          )}
        </div>

        {noResultsFromFilter && (
          <Alert type="info">
            Ninguna estación coincide con estos filtros. Probá con otros o tocá «Limpiar filtros».
          </Alert>
        )}

        {showForm && (
          <form className={styles.stationForm} onSubmit={addStation}>
            <div className={styles.formRow}>
              <div className={styles.stationField}>
                <label className={styles.stationLabel} htmlFor="station-network">
                  <Icon name="network" size={16} className={formStyles.labelGlyph} />
                  Red
                </label>
                <select
                  id="station-network"
                  className={formStyles.input}
                  value={network}
                  onChange={(e) => setNetwork(e.target.value)}
                >
                  <NetworkOptions networks={networks} />
                </select>
              </div>
              <div className={styles.stationField}>
                <label className={styles.stationLabel} htmlFor="station-city">
                  <Icon name="pin" size={16} className={formStyles.labelGlyph} />
                  Ciudad
                </label>
                <CityCombobox id="station-city" value={city} onChange={setCity} placeholder="Rocha" />
              </div>
            </div>

            <div className={styles.stationField}>
              <label className={styles.stationLabel} htmlFor="station-name">
                <Icon name="pencil" size={16} className={formStyles.labelGlyph} />
                Nombre / ubicación
              </label>
              <input
                id="station-name"
                required
                type="text"
                className={formStyles.input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej: UTE Rocha centro"
              />
            </div>

            <div className={styles.stationField}>
              <span className={styles.stationLabel}>
                <Icon name="route" size={16} className={formStyles.labelGlyph} />
                Ubicación en el mapa
              </span>
              <LocationPicker value={location} onChange={setLocation} />
            </div>

            <div className={styles.formRow}>
              <div className={styles.stationField}>
                <label className={styles.stationLabel} htmlFor="station-current">
                  <Icon name="charge" size={16} className={formStyles.labelGlyph} />
                  Corriente
                </label>
                <select
                  id="station-current"
                  className={formStyles.input}
                  value={currentType}
                  onChange={(e) => changeCurrentType(e.target.value as StationCurrentType)}
                >
                  {CURRENT_TYPES.map((c) => (
                    <option key={c} value={c}>
                      {c === 'AC' ? 'AC (lenta)' : 'DC (rápida)'}
                    </option>
                  ))}
                </select>
              </div>
              <div className={styles.stationField}>
                <label className={styles.stationLabel} htmlFor="station-connector">
                  <Icon name="plug" size={16} className={formStyles.labelGlyph} />
                  Conector
                </label>
                <select
                  id="station-connector"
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

            <div className={styles.formRow}>
              <div className={styles.stationField}>
                <label className={styles.stationLabel} htmlFor="station-power">
                  Potencia máx. (kW)
                </label>
                <input
                  id="station-power"
                  type="text"
                  inputMode="numeric"
                  className={formStyles.input}
                  value={maxPowerKw}
                  onChange={(e) => setMaxPowerKw(e.target.value)}
                  placeholder="60"
                />
              </div>
            </div>

            <div className={styles.stationField}>
              <label className={styles.stationLabel} htmlFor="station-notes">
                <Icon name="chat" size={16} className={formStyles.labelGlyph} />
                Notas del lugar
              </label>
              <textarea
                id="station-notes"
                rows={2}
                className={`${formStyles.input} ${formStyles.textarea}`}
                value={accessNotes}
                onChange={(e) => setAccessNotes(e.target.value)}
                placeholder="QR dañado, horarios del estacionamiento, etc. (las instrucciones de la red van aparte)"
              />
            </div>

            <div>
              <button type="submit" className={styles.stationSubmitBtn} disabled={busy}>
                {busy ? 'Guardando…' : 'Guardar estación'}
              </button>
            </div>
          </form>
        )}
      </Card>

      {byNetwork.map(({ network: net, stations: netStations }) => (
        <Card key={net.slug}>
          <CardTitle icon="charge">
            {net.name}
            {net.country !== 'UY' && net.country !== 'otro' && (
              <>
                {' '}
                <Badge color="gray">{COUNTRY_LABELS[net.country]}</Badge>
              </>
            )}
          </CardTitle>
          {/* Usage instructions are per-provider (charging_networks), not
              per-station — every post of the network works the same way. */}
          {net.instructions && (
            <p className={styles.intro}>
              <Icon name="phone" size={14} className={styles.inlineGlyph} />
              {net.instructions}
            </p>
          )}
          <ul className={styles.stationList}>
            {netStations.map((station, index) => {
              const price = pickCostStat(costStats, station.network, station.id)
              const rel = reliability.find((r) => r.station_id === station.id)
              const level = reliabilityLevel(rel)
              const alert = alerts.get(station.id)
              // Two-column desktop grid: the last row (last 1-2 items) drops
              // its divider instead of just the last DOM item (see the
              // ".lastRow" min-width:700px rule in the CSS module).
              const inLastRow = index >= netStations.length - (netStations.length % 2 === 0 ? 2 : 1)
              return (
                <li key={station.id} className={`${styles.stationItem} ${inLastRow ? styles.lastRow : ''}`}>
                  <div className={styles.stationHeader}>
                    <span className={styles.stationName}>
                      {station.name}
                      {station.verified && <Badge color="blue">Oficial</Badge>}
                      {alert ? (
                        <Badge color="red">Falló recientemente</Badge>
                      ) : (
                        level === 'flaky' && <Badge color="amber">Fallas reportadas</Badge>
                      )}
                    </span>
                    {price && (
                      <span className={styles.stationPrice}>
                        ≈ ${price.avg_cost_per_kwh.toLocaleString('es-UY', { maximumFractionDigits: 1 })}/kWh
                      </span>
                    )}
                  </div>
                  <div className={styles.stationMeta}>
                    {[
                      station.city,
                      station.connector,
                      station.current_type,
                      station.max_power_kw != null ? `${station.max_power_kw} kW` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <button
                    type="button"
                    className={styles.stationMapBtn}
                    aria-label={`Ver ${station.name} en el mapa`}
                    onClick={() => setMapView({ stations: [station], ocm: null })}
                  >
                    <Icon name="route" size={14} className={styles.inlineGlyph} />
                    Ver en mapa
                  </button>
                  {price && (
                    <div className={styles.stationPriceNote}>
                      Promedio último año ({price.sample_count}{' '}
                      {price.sample_count === 1 ? 'carga' : 'cargas'}
                      {price.station_id === null ? ' en la red' : ''})
                    </div>
                  )}
                  {alert && (
                    <div className={styles.stationNotes}>
                      <Icon name="warning" size={14} className={styles.inlineGlyph} />
                      Reportada fuera de servicio {formatRelativeTime(new Date(alert.lastFailureAt))}
                      {alert.failures > 1 ? ` (${alert.failures} reportes)` : ''}
                    </div>
                  )}
                  {station.access_notes && (
                    <div className={styles.stationNotes}>
                      <Icon name="tip" size={14} className={styles.inlineGlyph} />
                      {station.access_notes}
                    </div>
                  )}
                  {status === 'signedIn' && (
                    <div className={styles.reportRow}>
                      <span className={styles.reportLabel}>¿Pasaste por acá?</span>
                      <button
                        type="button"
                        className={styles.reportBtn}
                        onClick={() => report(station.id, 'funciono')}
                      >
                        <Icon name="success" size={14} />
                        Funcionó
                      </button>
                      <button
                        type="button"
                        className={styles.reportBtn}
                        onClick={() => report(station.id, 'fallo')}
                      >
                        <Icon name="danger" size={14} />
                        Falló
                      </button>
                      <button
                        type="button"
                        className={styles.reportBtn}
                        onClick={() => report(station.id, 'ocupado')}
                      >
                        <Icon name="clock" size={14} />
                        Ocupado
                      </button>
                      <FollowButton
                        target={{ kind: 'station', id: station.id }}
                        labels={['Avisarme si falla', 'No avisarme']}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </Card>
      ))}
    </>
  )
}

import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import rawData from '../data/charging.json'
import {
  PageHeader,
  Card,
  CardTitle,
  TipList,
  Badge,
  Alert,
  StatGrid,
  SectionDivider,
  Segmented,
} from '../components/UI'
import CommunityStations from '../components/CommunityStations'
import { InlineIcon } from '../components/InlineIcon'
import { useUserPrefs } from '../context/UserPrefsContext'
import { supabase } from '../lib/supabaseClient'
import {
  fetchChargingCostStats,
  fetchChargingNetworks,
  MIN_COST_SAMPLES,
  networkCostStats,
} from '../lib/communityData'
import { COUNTRY_LABELS } from '../lib/stations'
import styles from './Pages.module.css'
import type { ChargingCostStat, ChargingData, ChargingNetwork, AutonomyStandard } from '../types'

const data = rawData as ChargingData

const STANDARD_LABELS: Record<AutonomyStandard, string> = {
  CLTC: 'CLTC',
  NEDC: 'NEDC',
  WLTP: 'WLTP',
}

export default function ChargingPage() {
  const { model } = useUserPrefs()
  const { stats, autonomy, homeCharging, publicCharging } = data
  const [standard, setStandard] = useState<AutonomyStandard>('WLTP')
  const [costStats, setCostStats] = useState<ChargingCostStat[]>([])
  const [networks, setNetworks] = useState<ChargingNetwork[]>([])

  useEffect(() => {
    if (!supabase) return
    void fetchChargingCostStats().then(({ stats: cs }) => setCostStats(cs))
    void fetchChargingNetworks().then(({ networks: n }) => setNetworks(n))
  }, [])

  const providerAverages = networkCostStats(costStats, networks)

  // Rolling-year network average from real charges (D4). When present, it
  // takes visual precedence over the hardcoded price text in the card.
  function networkAverage(network?: string): ChargingCostStat | null {
    if (!network) return null
    return (
      costStats.find(
        (s) => s.network === network && s.station_id === null && s.sample_count >= MIN_COST_SAMPLES
      ) ?? null
    )
  }

  const visibleStats = model ? stats.filter((s) => !s.model || s.model === model) : stats

  const modelsToShow = model ? [model] : (['E2', 'E2+'] as const)

  return (
    <div>
      <PageHeader
        icon="charge"
        title="Carga"
        subtitle="Todo lo que necesitás saber sobre cargar la Vigo — en casa y en la calle."
      />

      {/* Proposal 11 (owner 2026-11-24): the planner also from Carga, not only from Rutas. */}
      <Alert type="info">
        <Link to="/rutas/planificar">Planificá tu viaje</Link>: te decimos dónde cargar en el camino.
      </Alert>

      <StatGrid stats={visibleStats} />

      <Card>
        <div className={styles.autonomyHeader}>
          <CardTitle icon="battery">Autonomía</CardTitle>
          <Segmented
            label="Ciclo de homologación"
            options={autonomy.standards.map((s) => ({ value: s, label: STANDARD_LABELS[s] }))}
            value={standard}
            onChange={setStandard}
          />
        </div>

        <div className={styles.autonomyGrid}>
          {modelsToShow.map((m) => {
            const entry = autonomy.models[m][standard]
            return (
              <div key={m} className={styles.autonomyModelCard}>
                <div className={styles.autonomyModelLabel}>{m}</div>
                <div className={styles.autonomyKm}>
                  {entry.km} <span className={styles.autonomyKmUnit}>km</span>
                </div>
                <div className={styles.autonomyNote}>{entry.note}</div>
              </div>
            )
          })}
        </div>

        <StatGrid stats={autonomy.realConsumption} />

        <p className={styles.autonomyDisclaimer}>
          <InlineIcon name="warning" /> {autonomy.disclaimer}
        </p>
      </Card>

      <Card>
        <CardTitle icon="home">{homeCharging.title}</CardTitle>
        <TipList items={homeCharging.tips} />
      </Card>

      <Card>
        <CardTitle icon="plug">{data.v2l.title}</CardTitle>
        <TipList items={data.v2l.tips} />
      </Card>

      <SectionDivider label="Cargadores públicos" />

      <Alert type="warning">{publicCharging.alert}</Alert>

      {providerAverages.length > 0 && (
        <Card>
          <CardTitle icon="chart">Promedio por proveedor</CardTitle>
          <p className={styles.chargerTip}>
            Lo que realmente pagó la comunidad por kWh en cada red, del más barato al más caro.
          </p>
          <ul className={styles.providerList}>
            {providerAverages.map(({ network: net, stat }) => (
              <li key={net.slug} className={styles.providerItem}>
                <span className={styles.providerName}>
                  {net.name}
                  {net.country !== 'UY' && net.country !== 'otro' && (
                    <Badge color="gray">{COUNTRY_LABELS[net.country]}</Badge>
                  )}
                </span>
                <span className={styles.providerPrice}>
                  <span className={styles.providerPriceValue}>
                    ${stat.avg_cost_per_kwh.toLocaleString('es-UY', { maximumFractionDigits: 1 })}/kWh
                  </span>
                  <br />
                  <span className={styles.providerPriceNote}>
                    {stat.sample_count} {stat.sample_count === 1 ? 'carga' : 'cargas'}, último año
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {publicCharging.chargers.map((c, i) => {
        const avg = networkAverage(c.network)
        return (
          <Card key={i}>
            <div className={styles.chargerHeader}>
              <span className={styles.chargerName}>{c.name}</span>
              <div>
                {c.source && (
                  <Badge color={c.source === 'manual' ? 'blue' : 'community'}>
                    {c.source === 'manual' ? 'Oficial' : 'Comunidad'}
                  </Badge>
                )}{' '}
                <Badge color={c.badgeColor}>{c.badge}</Badge>
              </div>
            </div>
            <p className={styles.chargerDetails}>{c.details}</p>
            {avg && (
              <p className={styles.chargerDetails}>
                <InlineIcon name="costs" /> Promedio real pagado por la comunidad:{' '}
                <strong>
                  ${avg.avg_cost_per_kwh.toLocaleString('es-UY', { maximumFractionDigits: 1 })}/kWh
                </strong>{' '}
                ({avg.sample_count} {avg.sample_count === 1 ? 'carga' : 'cargas'}, último año)
              </p>
            )}
            {c.tips && (
              <p className={styles.chargerTip}>
                <InlineIcon name="tip" /> {c.tips}
              </p>
            )}
          </Card>
        )
      })}

      {supabase && (
        <>
          <SectionDivider label="Estaciones de la comunidad" />
          <CommunityStations />
        </>
      )}

      <SectionDivider label="Advertencias importantes" />

      {publicCharging.alerts.map((a, i) => (
        <Alert key={i} type={i === 0 ? 'danger' : 'warning'}>
          {a}
        </Alert>
      ))}

      <SectionDivider label={data.troubleshooting.title} />

      <Card>
        <TipList items={data.troubleshooting.tips} />
      </Card>
    </div>
  )
}

import { Card, CardTitle, Switch, FormError, SourceChip } from './UI'
import { useSubHeading } from './headingLevel'
import {
  capacityEstimate,
  capacityPoints,
  faultLabel,
  fmt,
  monthLabel,
  monthlyDrives,
  verifiedSummary,
  SHARING_KEYS,
  SHARING_TEXT,
  type CapacityPoint,
} from '../lib/carData'
import type { MyCarDataState } from '../lib/useMyCarData'
import styles from './CarDataCard.module.css'
import GlossaryLink from './GlossaryLink'

// Mi Vigo «Datos del auto» (specs/car-data-a3-a9.md): the member's private view of what Carga sent (verified km, battery health,
// monthly consumption and regeneration, dashboard warnings). Hidden until the vehicle has some car data (and before migration 0061).
// The sharing switches and the delete buttons are not here any more: they are «Privacidad» (CarDataPrivacy, below), the last section
// of the Datos area (specs/my-vigo-ia.md W3a). The read is the page's (useMyCarData), shared by the two.
export default function CarDataCard({ state }: { state: MyCarDataState }) {
  const { data, counts, hasData } = state
  // Parts inside the card are one level below its title (h3 under an h2 title; h4 when the page nests the cards under a section).
  const Sub = useSubHeading()

  if (!data || !hasData) return null
  const { battery, odometer, drives, faults } = data
  const km = verifiedSummary(odometer)
  const points = capacityPoints(battery)
  const estimate = capacityEstimate(points)
  const months = monthlyDrives(drives).slice(0, 6)

  return (
    <Card>
      <CardTitle icon="chart">Datos del auto</CardTitle>
      <p className={styles.lead}>
        Lo que tu auto fue juntando: kilómetros, batería y consumo. Qué compartir lo elegís en «Privacidad», al final de esta página.
      </p>

      {km && (
        <section className={styles.section}>
          <Sub className={styles.h}>Kilómetros verificados</Sub>
          <p className={styles.big}>
            {km.kmVerified.toLocaleString('es-UY')} km <SourceChip source="car" />
          </p>
          {/* The odometer itself is shown once, in «Tu Vigo» at the top of the page. */}
          <p className={styles.small}>
            Recorridos desde el {new Date(km.since + 'T12:00:00').toLocaleDateString('es-UY')}, según el odómetro
            que informa el auto (firmado por el dispositivo).
          </p>
          {km.anomaly && (
            <p className={styles.warn}>
              El odómetro bajó en algún momento (¿cambio de tablero?): no aparece como verificado hasta que
              borres el historial.
            </p>
          )}
        </section>
      )}

      {battery.length > 0 && (
        <section className={styles.section}>
          <Sub className={styles.h}>Salud de la batería</Sub>
          {estimate != null ? (
            <p className={styles.big}>
              ≈ {fmt(estimate)} kWh útiles <SourceChip source="estimate" />
            </p>
          ) : (
            <p className={styles.small}>
              Hace falta una carga de al menos 20 puntos de batería para estimar la capacidad.
            </p>
          )}
          {points.length >= 2 && <CapacityChart points={points} />}
          <p className={styles.small}>
            Estimación: kWh cargados por cada 100 % de batería, en cargas de 20 puntos o más ({battery.length}{' '}
            {battery.length === 1 ? 'carga' : 'cargas'}). Las cargas con menos de 10 °C se marcan aparte: el
            frío baja la cifra sin que la batería esté peor. Necesita varios meses de datos para mostrar una
            tendencia.
          </p>
        </section>
      )}

      {months.length > 0 && (
        <section className={styles.section}>
          <Sub className={styles.h}>Consumo y frenadas</Sub>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Mes</th>
                <th>km</th>
                <th>kWh/100 km</th>
                <th>Recuperado al frenar</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month}>
                  <td>{monthLabel(m.month)}</td>
                  <td>{m.km.toLocaleString('es-UY')}</td>
                  <td>{m.kwhPer100 != null ? fmt(m.kwhPer100) : '—'}</td>
                  <td>{m.regenPct != null ? `${fmt(m.regenPct)} %` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={styles.small}>
            <GlossaryLink term="kwh-100">kWh/100 km</GlossaryLink>: el consumo, más bajo es mejor.
          </p>
        </section>
      )}

      {faults.length > 0 && (
        <section className={styles.section}>
          <Sub className={styles.h}>Avisos del tablero</Sub>
          <ul className={styles.list}>
            {faults.slice(0, 20).map((f) => {
              const others = counts.find((c) => c.source === f.source && c.code === f.code)
              return (
                <li key={f.id}>
                  <strong>{faultLabel(f.code)}</strong> ·{' '}
                  {new Date(f.observed_at).toLocaleString('es-UY', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                  {f.odometer_km != null && ` · ${f.odometer_km.toLocaleString('es-UY')} km`}
                  {others && (
                    <span className={styles.small}> · otros {others.vehicles} dueños vieron este aviso</span>
                  )}
                </li>
              )
            })}
          </ul>
          <p className={styles.small}>
            Los avisos se leen sin tocar nada del auto. El significado exacto de cada código todavía se está
            verificando.
          </p>
        </section>
      )}

    </Card>
  )
}

// «Privacidad» (specs/my-vigo-ia.md W3a): what the owner shares with the community (five switches, all off by default) and the buttons
// that delete what Carga sent, in a section of their own at the foot of the Datos area, not inside the statistics. Shown only where
// «Datos del auto» is (the vehicle has car data).
export function CarDataPrivacy({ state }: { state: MyCarDataState }) {
  const { data, hasData, busy, error, toggle, remove } = state
  const Sub = useSubHeading()
  if (!data || !hasData) return null
  const { sharing } = data

  return (
    <Card>
      <CardTitle icon="shield">Privacidad</CardTitle>
      <p className={styles.lead}>
        Lo que tu auto manda es privado: lo ven solo quienes comparten tu Vigo, y nada se publica sin que lo confirmes. Acá elegís
        qué compartís con la comunidad y cómo borrar lo que tu auto juntó.
      </p>
      <section className={styles.section}>
        <Sub className={styles.h}>Compartir con la comunidad</Sub>
        {SHARING_KEYS.map((key) => (
          <Switch
            key={key}
            checked={sharing?.[key] ?? false}
            disabled={busy}
            onChange={(on) => void toggle(key, on)}
            hint={SHARING_TEXT[key].hint}
          >
            {SHARING_TEXT[key].title}
          </Switch>
        ))}
        <p className={styles.small}>
          Apagar una opción te saca de los rankings al instante, y de los promedios de consumo y de batería desde el próximo mes que se
          publique.
        </p>
      </section>

      <section className={styles.section}>
        <Sub className={styles.h}>Eliminar mis datos</Sub>
        <div className={styles.buttons}>
          <button
            type="button"
            className={styles.deleteBtn}
            disabled={busy}
            onClick={() => void remove('battery', 'las cargas registradas')}
          >
            Cargas
          </button>
          <button
            type="button"
            className={styles.deleteBtn}
            disabled={busy}
            onClick={() => void remove('drive', 'los viajes registrados')}
          >
            Viajes
          </button>
          <button
            type="button"
            className={styles.deleteBtn}
            disabled={busy}
            onClick={() => void remove('fault', 'los avisos del tablero')}
          >
            Avisos
          </button>
          <button
            type="button"
            className={styles.deleteBtn}
            disabled={busy}
            onClick={() => void remove('odometer', 'el historial del odómetro')}
          >
            Odómetro
          </button>
        </div>
      </section>
      {error && <FormError>{error}</FormError>}
    </Card>
  )
}

// Inline SVG line of the capacity estimates; cold charges as hollow dots.
function CapacityChart({ points }: { points: CapacityPoint[] }) {
  const W = 300
  const H = 90
  const t0 = points[0].t
  const t1 = points[points.length - 1].t
  const lo = Math.min(...points.map((p) => p.kwh)) - 1
  const hi = Math.max(...points.map((p) => p.kwh)) + 1
  const x = (t: number) => (t1 === t0 ? W / 2 : ((t - t0) / (t1 - t0)) * (W - 10) + 5)
  const y = (k: number) => H - 5 - ((k - lo) / (hi - lo)) * (H - 10)
  return (
    <svg
      className={styles.chart}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Capacidad estimada entre ${fmt(lo + 1)} y ${fmt(hi - 1)} kWh`}
    >
      <polyline
        className={styles.line}
        points={points
          .filter((p) => !p.cold)
          .map((p) => `${x(p.t)},${y(p.kwh)}`)
          .join(' ')}
      />
      {points.map((p) => (
        <circle key={p.t} cx={x(p.t)} cy={y(p.kwh)} r={3} className={p.cold ? styles.cold : styles.dot} />
      ))}
    </svg>
  )
}

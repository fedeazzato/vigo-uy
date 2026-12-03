import rawData from '../data/ficha-tecnica.json'
import { PageHeader, Card, CardTitle, TipList, Badge, Alert, SectionDivider } from '../components/UI'
import { StatusDot, type StatusDotTone } from '../components/StatusDot'
import type { IconName } from '../components/Icon'
import { useUserPrefs } from '../context/UserPrefsContext'
import styles from './Pages.module.css'
import type { BadgeColor, FichaTecnicaData, LightSeverity } from '../types'

const data = rawData as FichaTecnicaData

const SEVERITY_LABEL: Record<LightSeverity, string> = {
  danger: 'Requiere service',
  warning: 'Advertencia',
  info: 'Indicador de estado',
}

const SEVERITY_ICON: Record<LightSeverity, IconName> = {
  danger: 'danger',
  warning: 'warning',
  info: 'info',
}

// The dot is a CSS circle; the word beside it is the badge of the same row (colour never stands alone).
const SEVERITY_DOT: Record<LightSeverity, StatusDotTone> = {
  danger: 'danger',
  warning: 'warning',
  info: 'success',
}

const SEVERITY_BADGE: Record<LightSeverity, BadgeColor> = {
  danger: 'red',
  warning: 'amber',
  info: 'green',
}

export default function FichaTecnicaPage() {
  const { model } = useUserPrefs()
  const groupedLights = (['danger', 'warning', 'info'] as LightSeverity[]).map((sev) => ({
    severity: sev,
    lights: data.warningLights.filter((l) => l.severity === sev),
  }))

  return (
    <div>
      <PageHeader
        icon="spec"
        title="Ficha técnica"
        subtitle="Los números oficiales de tu Vigo, del manual y del importador en Uruguay."
      />

      {data.specGroups.map((group) => {
        const visibleRows = model ? group.rows.filter((r) => !r.model || r.model === model) : group.rows

        return (
          <Card key={group.id}>
            <div className={styles.specGroupHeader}>
              <CardTitle icon={group.icon}>{group.title}</CardTitle>
              {group.note && <Badge color="blue">Oficial</Badge>}
            </div>
            <div className={styles.priceTable}>
              {visibleRows.map((row, i) => (
                <div key={i} className={styles.priceRow}>
                  <div className={styles.priceLabel}>{row.label}</div>
                  <div className={styles.priceValue}>{row.value}</div>
                </div>
              ))}
            </div>
            {group.note && <Alert type="info">{group.note}</Alert>}
          </Card>
        )
      })}

      <SectionDivider label="Advertencias del tablero" />

      {groupedLights.map(({ severity, lights }) => (
        <Card key={severity}>
          <CardTitle icon={SEVERITY_ICON[severity]}>{SEVERITY_LABEL[severity]}</CardTitle>
          {lights.map((light, i) => (
            <div key={i} className={styles.lightRow}>
              <div className={styles.lightHeader}>
                <span className={styles.lightName}>
                  <StatusDot tone={SEVERITY_DOT[severity]} />
                  {light.name}
                </span>
                <Badge color={SEVERITY_BADGE[severity]}>{SEVERITY_LABEL[severity]}</Badge>
              </div>
              <p className={styles.lightMeaning}>{light.meaning}</p>
            </div>
          ))}
        </Card>
      ))}

      <SectionDivider label="Identificación del vehículo" />

      <Card>
        <CardTitle icon="search">VIN (número de chasis) y puertos de diagnóstico</CardTitle>
        <TipList items={data.vinLocations.map((v) => ({ bold: `${v.label}:`, text: v.text }))} />
      </Card>

      <SectionDivider label="Garantía" />

      <Card>
        <CardTitle icon="pencil">Términos de garantía</CardTitle>
        <TipList items={data.warranty} />
      </Card>
    </div>
  )
}

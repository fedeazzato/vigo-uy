import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { HeadingLevel } from './UI'
import type { HubGroupId } from '../lib/hubSummary'
import { ACCOUNT_PATH, CONTROLS_PATH, DATA_PATH, VAULT_PATH } from '../lib/hubSummary'
import styles from './AreaPage.module.css'

export const HUB_PATH = '/mi-vigo'

interface AreaLink {
  label: string
  to: string
  /** Areas that have no page of their own yet open in place on the hub (W3b-d give each its page). */
  open?: HubGroupId
}

// The six areas, in the order of the hub, plus the hub itself. Desktop buttons.
const AREAS: AreaLink[] = [
  { label: 'Resumen', to: HUB_PATH },
  { label: 'Controles', to: CONTROLS_PATH },
  { label: 'Datos', to: DATA_PATH },
  { label: 'Pantalla y mejoras', to: HUB_PATH, open: 'screen' },
  { label: 'Familia', to: HUB_PATH, open: 'family' },
  { label: 'Bóveda', to: VAULT_PATH },
  { label: 'Cuenta', to: ACCOUNT_PATH },
]

interface AreaPageProps {
  title: string
  subtitle?: ReactNode
  children: ReactNode
}

// The shell of an area page of Mi Vigo (specs/my-vigo-ia.md 3.2, W3a), under the Mi Vigo title (MyVigoLayout, which also keeps the
// shared car link): a «‹ Mi Vigo» link on a phone and the row of area buttons from 900 px, then the area's title and its cards,
// whose titles go one level below it. Every link is a plain push navigation (not PageTabs, which replaces), so the browser's Back
// button returns to the hub.
export default function AreaPage({ title, subtitle, children }: AreaPageProps) {
  const { pathname } = useLocation()
  return (
    <div>
      <Link to={HUB_PATH} className={styles.back}>
        ‹ Mi Vigo
      </Link>
      <nav aria-label="Áreas de Mi Vigo" className={styles.areas}>
        {AREAS.map((a) => {
          // The current page is the one whose route is this one; the areas that open in place on the hub are never current here.
          const current = !a.open && pathname === a.to && a.label !== 'Resumen'
          return (
            <Link
              key={a.label}
              to={a.to}
              state={a.open ? { open: a.open } : undefined}
              aria-current={current ? 'page' : undefined}
              className={`${styles.area} ${current ? styles.areaActive : ''}`}
            >
              {a.label}
            </Link>
          )
        })}
      </nav>
      <h2 className={styles.title}>{title}</h2>
      {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      <HeadingLevel level={3}>{children}</HeadingLevel>
    </div>
  )
}

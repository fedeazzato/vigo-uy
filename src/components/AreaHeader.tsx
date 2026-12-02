import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { ACCOUNT_PATH, CONTROLS_PATH, DATA_PATH, FAMILY_PATH, SCREEN_PATH, VAULT_PATH } from '../lib/hubSummary'
import styles from './AreaHeader.module.css'

export const HUB_PATH = '/mi-vigo'

interface AreaLink {
  label: string
  to: string
}

// The six areas, in the order of the hub, plus the hub itself. Desktop buttons.
const AREAS: AreaLink[] = [
  { label: 'Resumen', to: HUB_PATH },
  { label: 'Controles', to: CONTROLS_PATH },
  { label: 'Datos', to: DATA_PATH },
  { label: 'Pantalla y mejoras', to: SCREEN_PATH },
  { label: 'Familia', to: FAMILY_PATH },
  { label: 'Bóveda', to: VAULT_PATH },
  { label: 'Cuenta', to: ACCOUNT_PATH },
]

interface AreaHeaderProps {
  title: string
  /** The page's one line glyph, before the title (W6, #54). */
  icon?: IconName
  subtitle?: ReactNode
  /** Where the back link goes (the hub unless the page belongs to an area) and how it reads after the «‹». */
  backTo?: string
  backLabel?: string
  /** h2 for an area page (it sits under the Mi Vigo title of `MyVigoLayout`); h1 for a page of its own, the default. */
  as?: 'h1' | 'h2'
  /** The row of area buttons from 900 px, which replaces the back link there (area pages only). */
  areas?: boolean
}

// The one header of every Mi Vigo page under the hub (specs/my-vigo-ia.md 3.2 and W7, F-10): a «‹ parent» link and the page's
// title (and subtitle). `AreaPage` composes it for the areas; the pages that stand on their own (vincular, configuración,
// preparar, borradores, diagnósticos, Bóveda, Tu Vigo...) use it directly, each with its sensible parent. The link is a plain
// push navigation (never `PageTabs`, which replaces), so the browser's Back button returns to where the owner came from.
export default function AreaHeader({
  title,
  icon,
  subtitle,
  backTo = HUB_PATH,
  backLabel = 'Mi Vigo',
  as: Heading = 'h1',
  areas = false,
}: AreaHeaderProps) {
  const { pathname } = useLocation()
  return (
    <header className={styles.header}>
      <Link to={backTo} className={`${styles.back} ${areas ? styles.backHiddenWide : ''}`}>
        <Icon name="back" size={16} className={styles.backGlyph} />
        {backLabel}
      </Link>
      {areas && (
        <nav aria-label="Áreas de Mi Vigo" className={styles.areas}>
          {AREAS.map((a) => {
            // The current page is the one whose route is this one.
            const current = pathname === a.to && a.label !== 'Resumen'
            return (
              <Link
                key={a.label}
                to={a.to}
                aria-current={current ? 'page' : undefined}
                className={`${styles.area} ${current ? styles.areaActive : ''}`}
              >
                {a.label}
              </Link>
            )
          })}
        </nav>
      )}
      <Heading className={styles.title}>
        {icon && <Icon name={icon} size={20} className={styles.titleGlyph} />}
        {title}
      </Heading>
      {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
    </header>
  )
}

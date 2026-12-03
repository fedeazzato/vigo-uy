import { CSSProperties, KeyboardEvent, ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import styles from './UI.module.css'
import { HeadingLevelContext, useCardHeading, type HeadingNumber } from './headingLevel'
import { Icon } from './Icon'
import { isIconName } from './iconGlyphs'
import type { IconName } from './Icon'
import type { TipItem, StatItem, BadgeColor } from '../types'
import { fieldErrorId, type FieldInvalid } from '../lib/fieldErrors'

interface PageHeaderProps {
  title: string
  subtitle?: ReactNode
  /** h2 when the page sits under a parent page title (tabbed pages). */
  as?: 'h1' | 'h2'
  /** Keep the heading for the outline and screen readers but not on screen: a tab page whose title repeats its tab. */
  hideTitle?: boolean
  /** A line glyph before the title (Mi Vigo, #54); the other pages still start their title with an emoji. */
  icon?: IconName
}

// Page titles start with a decorative emoji ("🚗 Mi Vigo"). Split it out so
// screen readers don't announce "automobile Mi Vigo" on every page.
// VS16 (️) and ZWJ (‍) keep multi-codepoint emoji sequences together.
export const LEADING_EMOJI = /^(\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*)\s+/u

export function PageHeader({ title, subtitle, as: Heading = 'h1', icon, hideTitle = false }: PageHeaderProps) {
  const match = LEADING_EMOJI.exec(title)
  return (
    <div className={styles.pageHeader}>
      <Heading className={hideTitle ? `${styles.pageTitle} ${styles.visuallyHidden}` : styles.pageTitle}>
        {icon ? (
          <>
            <Icon name={icon} size={22} className={styles.titleGlyph} />
            {title}
          </>
        ) : match ? (
          <>
            <span aria-hidden="true">{match[1]} </span>
            {title.slice(match[0].length)}
          </>
        ) : (
          title
        )}
      </Heading>
      {subtitle && <p className={styles.pageSubtitle}>{subtitle}</p>}
    </div>
  )
}

interface CardProps {
  children: ReactNode
  className?: string
}

export function Card({ children, className = '' }: CardProps) {
  return <div className={`${styles.card} ${className}`}>{children}</div>
}

// Card titles below this are h<level> (see headingLevel.ts).
export function HeadingLevel({ level, children }: { level: HeadingNumber; children: ReactNode }) {
  return <HeadingLevelContext.Provider value={level}>{children}</HeadingLevelContext.Provider>
}

interface CardTitleProps {
  /** A line glyph of `Icon.tsx`. Any other string is an emoji, which only the pages outside Mi Vigo still pass (#54). */
  icon?: IconName | (string & {})
  /** A step number shown in a small ring instead of a glyph; the title text is unchanged. */
  step?: number
  children: ReactNode
}

export function CardTitle({ icon, step, children }: CardTitleProps) {
  const Tag = useCardHeading()
  return (
    <Tag className={styles.cardTitle}>
      {step != null ? (
        <span className={styles.stepNumber} aria-hidden="true">
          {step}
        </span>
      ) : (
        icon && (
          <span className={styles.cardIcon} aria-hidden="true">
            {isIconName(icon) ? <Icon name={icon} size={20} /> : icon}
          </span>
        )
      )}
      <span>{children}</span>
    </Tag>
  )
}

interface TipListProps {
  items: TipItem[]
}

export function TipList({ items }: TipListProps) {
  return (
    <ul className={styles.tipList}>
      {items.map((item, i) => (
        <li key={i} className={styles.tip}>
          {item.bold && <strong>{item.bold}</strong>} {item.text}
        </li>
      ))}
    </ul>
  )
}

interface BadgeProps {
  children: ReactNode
  // 'community' = community-submitted content: always visually distinct from
  // curated/official ('blue'), see CLAUDE.md. 'external' = data from an
  // outside source (Open Charge Map), distinct from both.
  color?: BadgeColor | 'community' | 'external'
}

export function Badge({ children, color = 'gray' }: BadgeProps) {
  return <span className={`${styles.badge} ${styles[`badge_${color}`]}`}>{children}</span>
}

type AlertType = 'warning' | 'danger' | 'info' | 'success'

const ALERT_ICON: Record<AlertType, IconName> = {
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  success: 'success',
}

interface AlertProps {
  children: ReactNode
  type?: AlertType
}

export function Alert({ children, type = 'warning' }: AlertProps) {
  return (
    // Problems interrupt the screen reader; info/success just get queued.
    <div
      className={`${styles.alert} ${styles[`alert_${type}`]}`}
      role={type === 'danger' || type === 'warning' ? 'alert' : 'status'}
    >
      <Icon name={ALERT_ICON[type]} size={18} className={styles.alertIcon} />
      <span>{children}</span>
    </div>
  )
}

// ---- A car fact shown once, with its source (specs/my-vigo-ia.md 3.1) ----

/** Where a fact comes from: typed or chosen by the owner, read from the connected screen, or computed by the site. */
export type FactSource = 'user' | 'car' | 'estimate'

const SOURCE_LABEL: Record<FactSource, string> = {
  user: 'Lo cargaste vos',
  car: 'Lo informa tu auto',
  estimate: 'Estimado',
}

interface SourceChipProps {
  source: FactSource
  /** When the car said it, already worded ("hace 5 min"): only for `car`. */
  when?: string
}

// One chip per fact. The words always say where the value comes from (the shape only backs them up): `user` is an outline,
// `car` a filled chip with the car glyph, `estimate` a dashed outline. Not the amber outline: that one is the community badge.
export function SourceChip({ source, when }: SourceChipProps) {
  return (
    <span className={`${styles.sourceChip} ${styles[`source_${source}`]}`}>
      {source === 'car' && <Icon name="car" size={12} className={styles.sourceIcon} />}
      {SOURCE_LABEL[source]}
      {source === 'car' && when ? ` · ${when}` : ''}
    </span>
  )
}

interface FactRowProps {
  label: string
  value: ReactNode
  source: FactSource
  when?: string
  /** One line under the value: what the value is based on, or what the other source says. */
  note?: ReactNode
  /** A control for the fact (e.g. «Usar el del auto»). */
  action?: ReactNode
}

// A label, its value, the one chip that says where it comes from and an optional note. Rows go inside a FactList.
export function FactRow({ label, value, source, when, note, action }: FactRowProps) {
  return (
    <div className={styles.factRow}>
      <dt className={styles.factLabel}>{label}</dt>
      <dd className={styles.factBody}>
        <span className={styles.factValueLine}>
          <span className={styles.factValue}>{value}</span>
          <SourceChip source={source} when={when} />
        </span>
        {note && <span className={styles.factNote}>{note}</span>}
        {action}
      </dd>
    </div>
  )
}

export function FactList({ children }: { children: ReactNode }) {
  return <dl className={styles.factList}>{children}</dl>
}

interface FormErrorProps {
  children: ReactNode
  /** Scroll the banner into view (default). A form that focuses the invalid field (`useFieldErrors`) passes false: the focus scrolls. */
  scroll?: boolean
}

// Submit-validation error for forms whose button sits below the fold: same
// look as a danger Alert, but scrolls itself into view so the user actually
// sees why nothing happened.
export function FormError({ children, scroll = true }: FormErrorProps) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scroll) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [children, scroll])
  return (
    <div ref={ref}>
      <Alert type="danger">{children}</Alert>
    </div>
  )
}

interface FieldMessageProps {
  /** The id of the control this message belongs to. */
  id: string
  /** `useFieldErrors().invalid`: the message shows only under the field that failed. */
  invalid: FieldInvalid | null
}

// The message under an invalid field: what `aria-describedby` of the control points at (`useFieldErrors().attrs`).
export function FieldMessage({ id, invalid }: FieldMessageProps) {
  if (invalid?.id !== id) return null
  return (
    <span id={fieldErrorId(id)} className={styles.fieldMessage}>
      {invalid.message}
    </span>
  )
}

interface StarRatingProps {
  value: number | null
  onChange: (value: number | null) => void
}

// 1–5 star picker used by the entry forms. Clicking the current value clears
// it, same as the "Quitar" link.
export function StarRating({ value, onChange }: StarRatingProps) {
  return (
    <div className={styles.starRow}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={`${styles.starBtn} ${value != null && n <= value ? styles.starFilled : ''}`}
          onClick={() => onChange(value === n ? null : n)}
          aria-label={`${n} estrellas`}
          aria-pressed={value != null && n <= value}
        >
          <Icon name="star" size={26} />
        </button>
      ))}
      {value != null && (
        <button type="button" className={styles.clearRating} onClick={() => onChange(null)}>
          Quitar
        </button>
      )}
    </div>
  )
}

interface RatingStarsProps {
  /** 1 to 5: that many filled stars. */
  value: number
}

// A read-only rating: one filled star per point, named for a screen reader as «3 de 5 estrellas».
export function RatingStars({ value }: RatingStarsProps) {
  return (
    <span className={styles.ratingStars} role="img" aria-label={`${value} de 5 estrellas`}>
      {Array.from({ length: value }, (_, i) => (
        <Icon key={i} name="star" size={14} />
      ))}
    </span>
  )
}

interface StatGridProps {
  stats: StatItem[]
  /** Three small cells in one row at every width (the hub's «Tu auto ahora»: the hub must stay within two phone screens). */
  compact?: boolean
}

export function StatGrid({ stats, compact = false }: StatGridProps) {
  return (
    <div className={`${styles.statGrid} ${compact ? styles.statGridCompact : ''}`}>
      {stats.map((s, i) => (
        <div key={i} className={styles.stat}>
          <div className={styles.statValue}>{s.value}</div>
          <div className={styles.statLabel}>{s.label}</div>
        </div>
      ))}
    </div>
  )
}

interface SkeletonProps {
  lines?: number
  /** What is loading, in words («Cargando…» by default): the one text every loading placeholder shows and announces. */
  label?: string
}

// Loading placeholder: shimmer bars inside a card, shown instead of a blank area while content is being fetched. It says
// «Cargando…» in words (visible, and announced politely as a status): `aria-busy` alone tells a screen reader nothing.
export function Skeleton({ lines = 3, label = 'Cargando…' }: SkeletonProps) {
  return (
    <div className={styles.card} role="status">
      <p className={styles.skeletonLabel}>{label}</p>
      <div>
        {Array.from({ length: lines }, (_, i) => (
          <div key={i} className={styles.skeletonBar} />
        ))}
      </div>
    </div>
  )
}

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
  hint?: ReactNode
  disabled?: boolean
}

// The car's DFSwitch, recreated in CSS: a native checkbox exposed as
// role="switch" (Space toggles it, the label is the accessible name), the
// visual track first and the texts after it, like the car's option rows.
export function Switch({ checked, onChange, children, hint, disabled = false }: SwitchProps) {
  return (
    <label className={`${styles.switchRow} ${disabled ? styles.switchDisabled : ''}`}>
      <input
        type="checkbox"
        role="switch"
        className={styles.switchInput}
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          if (!disabled) onChange(e.target.checked)
        }}
      />
      <span className={styles.switchTrack} aria-hidden="true">
        <span className={styles.switchKnob} />
      </span>
      <span className={styles.switchText}>
        {children}
        {hint && <span className={styles.switchHint}>{hint}</span>}
      </span>
    </label>
  )
}

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
}

interface SegmentedProps<T extends string> {
  options: readonly SegmentedOption<T>[]
  value: T | null
  onChange: (value: T) => void
  // Accessible name of the group, e.g. "Modelo".
  label: string
  // Stretch to the container width instead of sizing to the widest option.
  block?: boolean
  className?: string
  /** The group's element id, to focus it when it fails validation (`useFieldErrors`). */
  id?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}

// The car's radio-group "pill" (SelectionRadioGroup): equal-width options on
// the secondary fill, the checked one under a selected-fill slider that moves
// to it. A WAI-ARIA radio group: one tab stop, arrow keys move and select.
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  block = false,
  className = '',
  id,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: SegmentedProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const index = options.findIndex((o) => o.value === value)

  function select(i: number) {
    const next = (i + options.length) % options.length
    onChange(options[next].value)
    refs.current[next]?.focus()
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const moves: Record<string, number> = {
      ArrowRight: i + 1,
      ArrowDown: i + 1,
      ArrowLeft: i - 1,
      ArrowUp: i - 1,
      Home: 0,
      End: options.length - 1,
    }
    if (e.key in moves) {
      e.preventDefault()
      select(moves[e.key])
    }
  }

  const style = { '--seg-count': options.length, '--seg-index': Math.max(index, 0) } as CSSProperties

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      aria-invalid={ariaInvalid}
      aria-describedby={ariaDescribedBy}
      className={`${styles.segmented} ${block ? styles.segmentedBlock : ''} ${className}`}
      style={style}
    >
      {index >= 0 && <span className={styles.segThumb} aria-hidden="true" />}
      {options.map((o, i) => {
        const checked = i === index
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked || (index < 0 && i === 0) ? 0 : -1}
            className={`${styles.segOption} ${checked ? styles.segChecked : ''}`}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

interface SectionDividerProps {
  label: string
  /** A line glyph before the label (Mi Vigo, #54). */
  icon?: IconName
}

// A page section header: an h2 (the page title is the h1). Cards under it use <HeadingLevel level={3}>.
export function SectionDivider({ label, icon }: SectionDividerProps) {
  return (
    <h2 className={styles.divider}>
      {icon && <Icon name={icon} size={18} className={styles.dividerGlyph} />}
      <span>{label}</span>
    </h2>
  )
}

interface SectionGroupProps {
  label: string
  /** A sentence under the header, shown with it. */
  hint?: ReactNode
  hintClassName?: string
  children: ReactNode
}

// A SectionDivider plus the cards under it, whose titles go one level below the header. The cards load their own data and
// render nothing when they have none (no car, no data, wrong role...), so the group looks at what actually reached the page:
// with nothing under it the header and hint stay hidden instead of heading an empty stretch. The cards fetch and poll as
// before; only the header depends on this.
export function SectionGroup({ label, hint, hintClassName, children }: SectionGroupProps) {
  const body = useRef<HTMLDivElement>(null)
  // Hidden until the first card has content, so no empty header flashes while the cards load.
  const [filled, setFilled] = useState(false)

  useLayoutEffect(() => {
    const el = body.current
    if (!el) return
    const check = () => setFilled(el.childElementCount > 0)
    check()
    const observer = new MutationObserver(check)
    observer.observe(el, { childList: true })
    return () => observer.disconnect()
  }, [])

  return (
    <HeadingLevel level={3}>
      {filled && <SectionDivider label={label} />}
      {filled && hint && <p className={hintClassName}>{hint}</p>}
      <div ref={body}>{children}</div>
    </HeadingLevel>
  )
}

interface PageTabsProps {
  label: string
  /** `active` overrides the link's own match: a tab that also covers the pages below it (Mi Vigo's «Mi auto» and its areas). */
  tabs: { to: string; label: string; end?: boolean; active?: (pathname: string) => boolean }[]
}

// Route-backed tabs (Mi Vigo, Cuidar tu Vigo): plain links, so the browser's back button, deep links and screen readers
// (aria-current="page") just work. The selected tab uses the car's amber "selected" underline.
export function PageTabs({ label, tabs }: PageTabsProps) {
  const { pathname } = useLocation()
  return (
    <nav aria-label={label} className={styles.pageTabs}>
      {tabs.map((t) => {
        // A tab that decides for itself (it also covers the pages below it) is a plain link with its own aria-current.
        if (t.active) {
          const current = t.active(pathname)
          return (
            <Link
              key={t.to}
              to={t.to}
              replace
              aria-current={current ? 'page' : undefined}
              className={`${styles.pageTab} ${current ? styles.pageTabActive : ''}`}
            >
              {t.label}
            </Link>
          )
        }
        return (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            replace
            className={({ isActive }) => `${styles.pageTab} ${isActive ? styles.pageTabActive : ''}`}
          >
            {t.label}
          </NavLink>
        )
      })}
    </nav>
  )
}

interface AreaRowProps {
  /** The area's one line glyph. */
  icon: IconName
  title: string
  /** One line that says how things are in the area. */
  state: string
  /** The area's page. */
  to: string
}

// A row of the Mi Vigo hub (specs/my-vigo-ia.md 3.2): the area's name, one line of state and a chevron, as in the car's own
// Settings list. It is a link to the area's page.
export function AreaRow({ icon, title, state, to }: AreaRowProps) {
  return (
    <Link to={to} className={styles.areaRow}>
      <span className={styles.areaIcon} aria-hidden="true">
        <Icon name={icon} size={22} />
      </span>
      <span className={styles.areaText}>
        <span className={styles.areaTitle}>{title}</span>
        <span className={styles.areaState}>{state}</span>
      </span>
      <span className={styles.areaChevron} aria-hidden="true">
        <Icon name="chevron" size={20} />
      </span>
    </Link>
  )
}

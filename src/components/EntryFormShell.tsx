import { ReactNode } from 'react'
import { PageHeader, Card, Skeleton, StarRating, Switch } from './UI'
import { Icon } from './Icon'
import { LabelGlyph } from './LabelGlyph'
import type { IconName } from './Icon'
import formStyles from '../styles/formControls.module.css'
import styles from './EntryFormShell.module.css'

interface EntryFormShellProps {
  title: string
  /** The line glyph before the title (one concept, one icon). */
  icon?: IconName
  subtitle: string
  loading: boolean
  skeletonLines?: number
  submitting: boolean
  onCancel: () => void
  children: ReactNode
}

// The chrome shared by the service and repuesto entry forms: a skeleton
// while the edited row loads, otherwise the «Volver» link + header + the form in a
// Card. The trip form keeps its own wizard chrome (step counter, per-step
// titles) and does not use this shell.
export default function EntryFormShell({
  title,
  icon,
  subtitle,
  loading,
  skeletonLines = 6,
  submitting,
  onCancel,
  children,
}: EntryFormShellProps) {
  if (loading) {
    return (
      <div>
        <PageHeader title={title} icon={icon} subtitle={subtitle} />
        <Skeleton lines={skeletonLines} />
      </div>
    )
  }
  return (
    <div>
      <button
        type="button"
        className={`${formStyles.backBtn} ${styles.backSpacing}`}
        onClick={onCancel}
        disabled={submitting}
      >
        <Icon name="back" size={16} />
        Volver
      </button>
      <PageHeader title={title} icon={icon} subtitle={subtitle} />
      <Card>{children}</Card>
    </div>
  )
}

interface RatingFieldProps {
  label: string
  icon?: IconName
  value: number | null
  onChange: (value: number | null) => void
}

// A labeled star-rating row inside a form field.
export function RatingField({ label, icon, value, onChange }: RatingFieldProps) {
  return (
    <div className={formStyles.field}>
      <span className={formStyles.label}>
        {icon && <LabelGlyph name={icon} />}
        {label}
      </span>
      <StarRating value={value} onChange={onChange} />
    </div>
  )
}

interface NotesFieldProps {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder: string
}

// The free-text «Notas» field, identical in all three entry forms.
export function NotesField({ id, value, onChange, placeholder }: NotesFieldProps) {
  return (
    <div className={formStyles.field}>
      <label className={formStyles.label} htmlFor={id}>
        <LabelGlyph name="chat" />
        Notas
      </label>
      <textarea
        id={id}
        rows={3}
        className={`${formStyles.input} ${formStyles.textarea}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  )
}

interface ShareCheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
}

// The "share with the community" row, identical in every entry form (a car
// switch row, see Switch in UI.tsx).
export function ShareCheckbox({ checked, onChange }: ShareCheckboxProps) {
  return (
    <Switch checked={checked} onChange={onChange}>
      Compartir con la comunidad (se muestra sin tu email, solo tu nombre)
    </Switch>
  )
}

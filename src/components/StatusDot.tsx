import styles from './StatusDot.module.css'

export type StatusDotTone = 'danger' | 'warning' | 'success'

// A coloured dot made with CSS, in place of the red / yellow / green circle emoji. Colour alone never carries the meaning:
// the word that says it (a badge, a legend entry) always sits next to the dot.
export function StatusDot({ tone }: { tone: StatusDotTone }) {
  return <span className={`${styles.dot} ${styles[tone]}`} aria-hidden="true" />
}

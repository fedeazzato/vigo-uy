import { Icon } from './Icon'
import type { IconName } from './Icon'
import styles from './InlineIcon.module.css'

interface InlineIconProps {
  name: IconName
  /** 16 beside body text, 18 beside a section heading. */
  size?: number
}

// A decorative glyph that sits in a line of text, in the colour of that text. The text next to it names the concept;
// where the glyph alone carries a meaning, use `Icon` with a `label` instead.
export function InlineIcon({ name, size = 16 }: InlineIconProps) {
  return <Icon name={name} size={size} className={styles.inlineIcon} />
}

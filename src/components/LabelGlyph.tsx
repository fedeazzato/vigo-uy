import { Icon } from './Icon'
import type { IconName } from './Icon'
import formStyles from '../styles/formControls.module.css'

interface LabelGlyphProps {
  name: IconName
  size?: number
}

// The line glyph before a field label or a line of a card («Fecha», «Kilometraje»). Decorative (the text next to it names
// the field), so a label's accessible name is its words only; one concept uses one glyph (specs/site-ux-audit.md §3.3).
export function LabelGlyph({ name, size = 16 }: LabelGlyphProps) {
  return <Icon name={name} size={size} className={formStyles.labelGlyph} />
}

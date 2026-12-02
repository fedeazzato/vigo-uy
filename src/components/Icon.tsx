import { GLYPHS } from './iconGlyphs'
import type { IconName } from './iconGlyphs'

export type { IconName }

interface IconProps {
  name: IconName
  size?: number
  className?: string
  /** Only when the glyph alone carries a meaning: it then becomes an image with this name. Decorative by default. */
  label?: string
}

// Decorative unless a label is given: the control or text next to it carries the meaning.
export function Icon({ name, size = 20, className, label }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-icon={name}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      focusable="false"
    >
      {GLYPHS[name]}
    </svg>
  )
}

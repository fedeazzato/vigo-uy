import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { Icon } from './Icon'
import { ICON_NAMES, isIconName } from './iconGlyphs'

// The glyphs added for Mi Vigo (W6, #54): drawn here in the site's own line style.
const MI_VIGO_GLYPHS = [
  'lock', 'key', 'fingerprint', 'screen', 'sliders', 'chart', 'pin', 'chevron', 'back', 'pencil', 'check', 'battery',
  'flask', 'guest', 'exit', 'palette', 'plate', 'video', 'download', 'upload', 'save', 'link', 'pulse', 'clock', 'undo',
  'refresh',
] as const

// The glyphs added for the rest of the site (SW-2 of the site UX audit, #94, specs/site-ux-audit.md §3.3): the concepts that
// still drew an emoji. Names as the audit proposes; the set grows from 55 to 72.
const SITE_GLYPHS = [
  'plug', 'network', 'bellOff', 'insurance', 'phone', 'calendar', 'tip', 'distance', 'code', 'cart', 'package', 'document',
  'flag', 'thumbUp', 'building', 'camera', 'star',
] as const

// Selling a car (specs/selling-a-car.md, #210): one concept, «Vender o entregar / Liberar el auto».
// The car's license (specs/licenses.md, #270): the notices and the page about it.
const LIFECYCLE_GLYPHS = ['handover', 'license'] as const

describe('Icon', () => {
  it('has the 17 site glyphs on top of the 55 that existed (72 in all, no name twice)', () => {
    expect(SITE_GLYPHS).toHaveLength(17)
    expect(new Set(SITE_GLYPHS).size).toBe(17)
    for (const name of SITE_GLYPHS) expect(MI_VIGO_GLYPHS).not.toContain(name)
    expect(ICON_NAMES).toHaveLength(72 + LIFECYCLE_GLYPHS.length)
  })

  it.each([...MI_VIGO_GLYPHS, ...SITE_GLYPHS, ...LIFECYCLE_GLYPHS])('draws «%s» as a decorative 24-grid line glyph in currentColor', (name) => {
    expect(isIconName(name)).toBe(true)
    const { container } = render(<Icon name={name} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('data-icon')).toBe(name)
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(svg.getAttribute('stroke')).toBe('currentColor')
    expect(svg.getAttribute('fill')).toBe('none')
    expect(svg.getAttribute('stroke-width')).toBe('2')
    expect(svg.getAttribute('stroke-linecap')).toBe('round')
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('role')).toBeNull()
    // it has something to draw
    expect(svg.querySelector('path, circle, rect')).toBeTruthy()
  })

  it('is sized by `size` (20 px by default)', () => {
    const { container } = render(
      <>
        <Icon name="lock" />
        <Icon name="lock" size={32} />
      </>
    )
    const [a, b] = Array.from(container.querySelectorAll('svg'))
    expect([a.getAttribute('width'), a.getAttribute('height')]).toEqual(['20', '20'])
    expect([b.getAttribute('width'), b.getAttribute('height')]).toEqual(['32', '32'])
  })

  it('becomes an image with a name only when given a label', () => {
    const { container } = render(<Icon name="check" label="Hecho" />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-label')).toBe('Hecho')
    expect(svg.getAttribute('aria-hidden')).toBeNull()
  })

  it('gives every glyph its own drawing (no two names share one)', () => {
    const drawings = ICON_NAMES.map((n) => {
      const { container } = render(<Icon name={n} />)
      return container.querySelector('svg')!.innerHTML
    })
    expect(new Set(drawings).size).toBe(ICON_NAMES.length)
  })

  it('does not take an emoji for a glyph name', () => {
    expect(isIconName('📊')).toBe(false)
    expect(isIconName('toString')).toBe(false)
  })
})

// Guards for the head-unit design system (specs/stock-head-unit-look.md):
// both themes define the same role tokens, nothing references the retired
// color scales or undefined tokens, the shape rules hold, and every
// text/background pair of the palette meets WCAG AA in both themes.
import { describe, it, expect } from 'vitest'
import indexCss from './index.css?raw'

// Every source file under src/, as text (this file excluded: it names the
// retired tokens on purpose).
const SOURCES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('./**/*.{css,ts,tsx}', { query: '?raw', import: 'default', eager: true })
  ).filter(([path]) => path !== './designTokens.test.ts')
)
const CSS_SOURCES = Object.entries(SOURCES).filter(([path]) => path.endsWith('.css'))

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

function block(selectorPattern: RegExp): Record<string, string> {
  const match = selectorPattern.exec(stripComments(indexCss))
  if (!match) throw new Error(`theme block not found: ${String(selectorPattern)}`)
  const tokens: Record<string, string> = {}
  for (const [, name, value] of match[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    tokens[name] = value.trim()
  }
  return tokens
}

const LIGHT = block(/:root,\s*\[data-theme='light'\]\s*\{([^}]*)\}/)
const DARK = block(/\[data-theme='dark'\]\s*\{([^}]*)\}/)
const THEMES = { light: LIGHT, dark: DARK }

// The roles of R1 that components rely on.
const ROLES = [
  '--surface-secondary',
  '--surface',
  '--fill-secondary',
  '--fill-selected',
  '--fill-hover',
  '--selected-bg',
  '--text-title',
  '--text-primary',
  '--text-secondary',
  '--text-on-fill-selected',
  '--accent',
  '--accent-text',
  '--accent-fill',
  '--btn-primary-bg',
  '--btn-primary-text',
  '--btn-secondary-bg',
  '--btn-secondary-text',
  '--switch-off',
  '--border',
  '--border-strong',
  '--field-border',
  '--divider-page',
  '--card-border',
  '--warning',
  '--warning-text',
  '--danger',
  '--danger-text',
  '--success',
  '--success-text',
  '--scrim',
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-axis',
  '--chart-value',
]

describe('theme tokens', () => {
  it('defines the same token set for car day (light) and car night (dark)', () => {
    expect(Object.keys(DARK).sort()).toEqual(Object.keys(LIGHT).sort())
  })

  it('defines every role token in both themes', () => {
    for (const role of ROLES) {
      expect(LIGHT, `light ${role}`).toHaveProperty(role)
      expect(DARK, `dark ${role}`).toHaveProperty(role)
    }
  })

  it('uses the car night values for the main roles', () => {
    expect(DARK['--surface-secondary']).toBe('#000000')
    expect(DARK['--surface']).toBe('#1a1a1a')
    expect(DARK['--fill-secondary']).toBe('#242424')
    expect(DARK['--fill-selected']).toBe('#3d3d3d')
    expect(DARK['--text-primary']).toBe('#dbdbdb')
    expect(DARK['--accent']).toBe('#e0a876')
  })

  it('uses the car day values for the main roles', () => {
    expect(LIGHT['--surface-secondary']).toBe('#f7f7f7')
    expect(LIGHT['--surface']).toBe('#ffffff')
    expect(LIGHT['--fill-secondary']).toBe('#f1efec')
    expect(LIGHT['--text-primary']).toBe('#614d40')
    expect(LIGHT['--accent']).toBe('#af7d5f')
    expect(LIGHT['--btn-primary-bg']).toBe('#c39f84')
  })

  it('collapses every radius token to the car 4 px', () => {
    for (const name of ['--radius-sm', '--radius-md', '--radius-lg', '--radius-xl']) {
      expect(indexCss).toMatch(new RegExp(`${name}:\\s*4px;`))
    }
  })
})

describe('token usage across src/', () => {
  it('no longer references the retired color scales (--green-*, --blue-*, ...)', () => {
    const retired = /--(green|blue|amber|red|gray)-\d/
    for (const [path, text] of Object.entries(SOURCES)) {
      expect(retired.test(text), path).toBe(false)
    }
    expect(retired.test(indexCss)).toBe(false)
  })

  it('references only custom properties that are defined somewhere', () => {
    const defined = new Set<string>()
    for (const text of [indexCss, ...CSS_SOURCES.map(([, t]) => t)]) {
      for (const [, name] of stripComments(text).matchAll(/(--[a-z0-9-]+)\s*:/g)) defined.add(name)
    }
    // Custom properties set from components as inline-style keys
    // (e.g. Segmented's '--seg-index').
    for (const [path, text] of Object.entries(SOURCES)) {
      if (path.endsWith('.css')) continue
      for (const [, name] of text.matchAll(/['"](--[a-z0-9-]+)['"]\s*:/g)) defined.add(name)
    }
    for (const [path, text] of Object.entries(SOURCES)) {
      for (const [, name] of text.matchAll(/var\((--[a-z0-9-]+)/g)) {
        expect(defined.has(name), `${path} uses undefined ${name}`).toBe(true)
      }
    }
  })

  it('has no shadows and no display font', () => {
    for (const [path, text] of CSS_SOURCES) {
      const css = stripComments(text)
      expect(/box-shadow\s*:(?!\s*none)/.test(css), `${path} box-shadow`).toBe(false)
      expect(css.includes('--font-display'), `${path} --font-display`).toBe(false)
    }
    expect(indexCss).not.toMatch(/Inter|Space Grotesk/)
  })
})

describe('car screen (R7)', () => {
  const CAR_QUERY = '(min-width: 1900px) and (orientation: landscape) and (pointer: coarse)'

  it('zooms the layout to 1:1 car sizes and rescales the viewport units', () => {
    const block = stripComments(indexCss).split(`@media ${CAR_QUERY}`)[1] ?? ''
    expect(block).toMatch(/zoom:\s*1\.875/)
    expect(block).toMatch(/--vh:\s*calc\(1vh \/ 1\.875\)/)
    expect(block).toMatch(/--sidebar-width:\s*171px/) // x 1.875 = the car's 320 dp rail
  })

  it('uses one identical media query everywhere, so all parts switch together', () => {
    for (const [path, text] of CSS_SOURCES) {
      for (const [query] of stripComments(text).matchAll(/@media[^{]*1900px[^{]*/g)) {
        expect(query.trim(), path).toBe(`@media ${CAR_QUERY}`)
      }
    }
  })

  it('keeps layout code on the zoom-aware viewport units', () => {
    // Only the --vh / --vw token definitions may use raw viewport units.
    const tokenDefs = /--v[hw]:\s*(1v[hw]|calc\(1v[hw] \/ 1\.875\));/g
    for (const [path, text] of CSS_SOURCES) {
      expect(/\d(vh|vw)\b/.test(stripComments(text).replace(tokenDefs, '')), path).toBe(false)
    }
  })
})

// ── WCAG contrast ──

type Rgba = [number, number, number, number]

function parseColor(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]
  }
  const rgba = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/.exec(value)
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] ? Number(rgba[4]) : 1]
  throw new Error(`unsupported color: ${value}`)
}

// A translucent color as it renders over an opaque one.
function over(top: Rgba, base: Rgba): Rgba {
  const a = top[3]
  return [0, 1, 2].map((i) => top[i] * a + base[i] * (1 - a)).concat(1) as Rgba
}

function luminance([r, g, b]: Rgba): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// [foreground, background, background-under-a-translucent-background?]
type Pair = [string, string] | [string, string, string]

// Body text (>= 4.5:1): every place a text role sits on a surface role.
const TEXT_PAIRS: Pair[] = [
  ['--text-title', '--surface'],
  ['--text-title', '--surface-secondary'],
  ['--text-title', '--selected-bg', '--surface-secondary'], // selected rail tab
  ['--text-title', '--selected-bg', '--surface'], // open FAQ row
  ['--text-primary', '--surface'],
  ['--text-primary', '--surface-secondary'],
  ['--text-primary', '--fill-secondary'],
  ['--text-primary', '--fill-hover'],
  ['--text-secondary', '--surface'],
  ['--text-secondary', '--surface-secondary'],
  ['--text-secondary', '--fill-secondary'],
  ['--accent-text', '--surface'],
  ['--accent-text', '--surface-secondary'],
  ['--text-on-fill-selected', '--fill-selected'],
  ['--btn-primary-text', '--btn-primary-bg'],
  ['--btn-secondary-text', '--btn-secondary-bg'],
  ['--danger-text', '--fill-secondary'], // danger button
  ['--warning-text', '--surface'],
  ['--warning-text', '--surface-secondary'],
  ['--danger-text', '--surface'],
  ['--danger-text', '--surface-secondary'],
  ['--success-text', '--surface'],
  ['--success-text', '--surface-secondary'],
  ['--chart-value', '--surface'],
]

// UI marks (>= 3:1): focus ring, selected-tab line, switch on, status bars
// and badge dots, chart series.
const MARK_PAIRS: Pair[] = [
  ['--accent', '--surface'],
  ['--accent', '--surface-secondary'],
  ['--accent', '--fill-secondary'],
  ['--warning', '--surface'],
  ['--warning', '--fill-secondary'],
  ['--danger', '--surface'],
  ['--danger', '--fill-secondary'],
  ['--success', '--surface'],
  ['--success', '--fill-secondary'],
  ['--chart-1', '--surface'],
  ['--chart-2', '--surface'],
]

// The boundary of a form field is the only thing that marks where it is (the fill differs from the card by 1.1:1), so WCAG
// 1.4.11 asks 3:1 against BOTH sides of it: the field's own fill (inside) and whatever the field sits on (outside: a card, the
// page, a secondary-fill panel). `--border` / `--border-strong` stay light on purpose (dividers, card outlines, chips) and are
// NOT in this list (#150, specs/site-ux-audit.md R4).
const FIELD_BORDER_PAIRS: Pair[] = [
  ['--field-border', '--fill-secondary'], // inside: the field's own fill
  ['--field-border', '--surface'], // outside: a card
  ['--field-border', '--surface-secondary'], // outside: the page
]

function ratio(tokens: Record<string, string>, [fg, bg, base]: Pair): number {
  const background = base ? over(parseColor(tokens[bg]), parseColor(tokens[base])) : parseColor(tokens[bg])
  return contrast(parseColor(tokens[fg]), background)
}

// Text on the selected fill takes `--text-on-fill-selected` (4.6:1 by day), never the primary text colour: `--text-primary` on
// `--fill-selected` is 3.26:1 in the light theme and the selected area chip used it (#108, specs/site-ux-audit.md SF-9). The
// pair itself is in TEXT_PAIRS above; this checks that the style sheets USE it: a rule that paints `--fill-selected` behind
// text must also set the text role. (`.segThumb` and the scrollbar thumb hold no text; the segmented control's checked
// option sets the role.)
describe('text on the selected fill', () => {
  const NO_TEXT = new Set(['.segThumb', '::-webkit-scrollbar-thumb'])
  const painted = CSS_SOURCES.flatMap(([path, css]) =>
    [...stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(([, selector, body]) => ({ path, selector: selector.replace(/\s+/g, ' ').trim(), body }))
      .filter((r) => /background(-color)?:\s*var\(--fill-selected\)/.test(r.body))
  )

  it('finds the rules that paint the selected fill', () => {
    expect(painted.length).toBeGreaterThanOrEqual(5)
  })

  it('sets --text-on-fill-selected in every one of them', () => {
    const offenders = painted
      .filter((r) => !NO_TEXT.has(r.selector))
      .filter((r) => !/(^|[\s;])color:\s*var\(--text-on-fill-selected\)/.test(r.body))
      .map((r) => `${r.path}: ${r.selector}`)
    expect(offenders).toEqual([])
  })

  it('would fail with the primary text colour, which is why the rule exists', () => {
    expect(ratio(LIGHT, ['--text-primary', '--fill-selected'])).toBeLessThan(4.5)
    expect(ratio(LIGHT, ['--text-on-fill-selected', '--fill-selected'])).toBeGreaterThanOrEqual(4.5)
  })
})

// Only form fields wear --field-border (#150): the shared `.input` rule (inputs, selects, textareas) and nothing else, so cards,
// chips, dividers and buttons keep the car's soft lines.
describe('form field border (#150)', () => {
  const rules = CSS_SOURCES.flatMap(([path, css]) =>
    [...stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
      path,
      selector: selector.replace(/\s+/g, ' ').trim(),
      body,
    }))
  )
  const users = rules.filter((r) => r.path !== './index.css' && /var\(--field-border\)/.test(r.body))

  it('is used by the field rule of formControls.module.css and by no other rule', () => {
    expect(users.map((r) => `${r.path}: ${r.selector}`)).toEqual(['./styles/formControls.module.css: .input'])
    expect(users[0].body).toMatch(/(^|[\s;])border:\s*1px solid var\(--field-border\)/)
  })

  it('keeps the invalid and focus borders (danger, accent) over it', () => {
    const forms = rules.filter((r) => r.path === './styles/formControls.module.css')
    const colourOf = (selector: string) => forms.find((r) => r.selector === selector)?.body.match(/border-color:\s*([^;]+);/)?.[1]
    expect(colourOf('.input:focus')).toBe('var(--accent)')
    expect(colourOf(".input[aria-invalid='true'], .input[aria-invalid='true']:hover, .input[aria-invalid='true']:focus")).toBe(
      'var(--danger)'
    )
  })

  for (const [theme, tokens] of Object.entries(THEMES)) {
    it(`${theme}: reaches 3:1 on the field fill, the card and the page`, () => {
      for (const pair of FIELD_BORDER_PAIRS) {
        expect(ratio(tokens, pair), `${theme} ${pair.join(' on ')}`).toBeGreaterThanOrEqual(3)
      }
    })

    it(`${theme}: the hover border (--text-secondary) is stronger than the resting one on every background`, () => {
      const hover = /\.input:hover\s*\{[^}]*border-color:\s*var\((--[a-z-]+)\)/.exec(
        stripComments(SOURCES['./styles/formControls.module.css'])
      )?.[1]
      expect(hover).toBe('--text-secondary')
      for (const [, background] of FIELD_BORDER_PAIRS) {
        expect(ratio(tokens, [hover!, background]), `${theme} hover on ${background}`).toBeGreaterThan(
          ratio(tokens, ['--field-border', background])
        )
      }
    })
  }

  it('the soft lines would fail, which is why the field has its own token', () => {
    for (const tokens of [LIGHT, DARK]) {
      expect(ratio(tokens, ['--border', '--fill-secondary'])).toBeLessThan(3)
      expect(ratio(tokens, ['--border-strong', '--fill-secondary'])).toBeLessThan(3)
    }
  })
})

describe('WCAG contrast of the palette', () => {
  it('computes known reference ratios', () => {
    expect(contrast(parseColor('#000000'), parseColor('#ffffff'))).toBeCloseTo(21, 5)
    expect(contrast(parseColor('#777777'), parseColor('#ffffff'))).toBeCloseTo(4.48, 2)
  })

  for (const [theme, tokens] of Object.entries(THEMES)) {
    it(`${theme}: body text pairs reach 4.5:1`, () => {
      for (const pair of TEXT_PAIRS) {
        expect(ratio(tokens, pair), `${theme} ${pair.join(' on ')}`).toBeGreaterThanOrEqual(4.5)
      }
    })

    it(`${theme}: UI marks reach 3:1`, () => {
      for (const pair of MARK_PAIRS) {
        expect(ratio(tokens, pair), `${theme} ${pair.join(' on ')}`).toBeGreaterThanOrEqual(3)
      }
    })
  }
})

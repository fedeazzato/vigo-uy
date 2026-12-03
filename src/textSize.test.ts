// The text-size floor (lead default Q5, specs/site-ux-audit.md section 7, issue #108): 12 px for any text the owner has to read.
// The only things that may stay smaller (never under 11 px) are labels of an icon or a count, listed below with the reason.
// This reads every `.css` under `src/` as text; there is no `font-size` in a component's inline style (checked below), and no
// other unit is used for a size under 12 px.
import { describe, it, expect } from 'vitest'

const SHEETS = import.meta.glob<string>('./**/*.css', { query: '?raw', import: 'default', eager: true })
const SOURCES = import.meta.glob<string>('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

const FLOOR = 12
const LABEL_FLOOR = 11

// `file:selector`, each with its reason.
const SMALL_LABELS: Record<string, string> = {
  'components/UI.module.css:.badge': 'a status or source badge («Oficial», «Comunidad»): a label next to the text it qualifies',
  'components/Layout.module.css:.tabLabel': 'the label under an icon of the phone tab bar (five labels share 390 px)',
  'components/Layout.module.css:.bellCount': 'the number in the bell badge, in an 18 px circle',
  'pages/CommunityFeedPage.module.css:.typeChip': 'the upper-case type chip («Viaje», «Service») of a feed card',
  'pages/Pages.module.css:.bestTag': 'the «mejor opción» chip of a charge option',
}

interface Decl {
  key: string
  px: number
}

function sizes(): Decl[] {
  const out: Decl[] = []
  for (const [path, css] of Object.entries(SHEETS)) {
    const file = path.replace(/^\.\//, '')
    const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, selector, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const [, value] of body.matchAll(/font-size:\s*([^;]+);/g)) {
        const px = /^(\d+(?:\.\d+)?)px$/.exec(value.trim())
        if (px) out.push({ key: `${file}:${selector.replace(/\s+/g, ' ').trim()}`, px: Number(px[1]) })
        else if (/^[\d.]+(r?em|%)$/.test(value.trim())) out.push({ key: `${file}:${selector.trim()} (${value.trim()})`, px: 99 })
      }
    }
  }
  return out
}

describe('text-size floor (#108)', () => {
  it('reads the style sheets', () => {
    expect(sizes().length).toBeGreaterThan(300)
  })

  it(`has no font-size under ${FLOOR}px outside the list of small labels`, () => {
    const offenders = sizes()
      .filter((d) => d.px < FLOOR && !(d.key in SMALL_LABELS))
      .map((d) => `${d.key} ${d.px}px`)
    expect(offenders).toEqual([])
  })

  it(`never goes under ${LABEL_FLOOR}px, even for a label`, () => {
    const offenders = sizes()
      .filter((d) => d.px < LABEL_FLOOR)
      .map((d) => `${d.key} ${d.px}px`)
    expect(offenders).toEqual([])
  })

  it('has no stale entry in the list of small labels', () => {
    const small = new Set(sizes().filter((d) => d.px < FLOOR).map((d) => d.key))
    expect(Object.keys(SMALL_LABELS).filter((k) => !small.has(k))).toEqual([])
  })

  it('sets no font size in a component (inline style)', () => {
    const offenders = Object.entries(SOURCES)
      .filter(([path]) => !/\.test\.tsx?$/.test(path))
      .filter(([, text]) => /fontSize\s*:\s*['"]?\d/.test(text))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })
})

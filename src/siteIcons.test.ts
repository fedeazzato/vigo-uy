// No emoji as an icon, anywhere in the interface (SW-3d of the site UX audit, specs/site-ux-audit.md §3.4 and §13; issue #130).
//
// The site draws every icon with a line glyph of `components/iconGlyphs.tsx` (one concept, one glyph); an emoji is a colour
// picture from the viewer's platform, and a typed `← ✓ ★ ▾ ▴ →` stands in for a glyph. This test reads EVERY source file under
// `src/` (components, pages, lib, data, styles, `.ts .tsx .css .json .html`; tests, `src/test/` and the generated database
// types are not the interface) and fails on:
//   - an emoji (`Extended_Pictographic`), a regional-indicator flag, a keycap or an emoji variation selector;
//   - a typed mark that stands in for an icon: `← ✓ ✔ ✗ ✕ ★ ☆ ▴ ▾ ▸ ◂` and `↗`;
//   - an `→` that starts or ends its text (a «Ver todo →» link). An `→` BETWEEN two things stays typography: «Origen → Destino»
//     is stored text (specs/trip-title-arrow-separator.md), «30% → 80%», «antes → después», and the same in a comment.
// Anything else needs an entry in ALLOWED, with the reason. A new emoji or mark in a page, a component, a string of `lib/` or a
// data file therefore fails CI; the fix is a glyph of `iconGlyphs.tsx` (add one, in the same style, with its case in
// `Icon.test.tsx`, if none fits), or no icon.
import { describe, it, expect, expectTypeOf } from 'vitest'
import type { ComponentProps } from 'react'
import { ICON_NAMES } from './components/iconGlyphs'
import type { IconName } from './components/Icon'
import type { CardTitle, PageHeader } from './components/UI'

const SOURCES = import.meta.glob<string>(
  [
    './**/*.{ts,tsx,css,json,html}',
    '!./**/*.test.{ts,tsx}',
    '!./test/**',
    '!./lib/database.types.ts',
  ],
  { query: '?raw', import: 'default', eager: true }
)

const EMOJI = '\\p{Extended_Pictographic}|\\p{Regional_Indicator}|\\u20E3|\\uFE0F'
const ICON_MARKS = '[←✓✔✗✕★☆▴▾▸◂↗]'
// «→» as the first or last thing of a text («Ver todo →», «→ Siguiente», «…→</Link>»).
const EDGE_ARROW = '^[ \\t]*→|>[ \\t]*→|→[ \\t]*$|→[ \\t]*<'
const FORBIDDEN = new RegExp(`${EMOJI}|${ICON_MARKS}|${EDGE_ARROW}`, 'gmu')

interface Allowed {
  /** Which files the entry applies to (a path under src/); `null` = any file. */
  file: RegExp | null
  /** What is taken out of the text before the scan. */
  pattern: RegExp
  /** Why it is not an icon. */
  why: string
}

// THE allow-list. Short on purpose: each entry says why it is not an icon, and `every entry is still needed` fails on a stale one.
// Adding an entry is a decision about the interface, not a way to get a test passing.
const ALLOWED: Allowed[] = [
  {
    file: null,
    pattern: /Ver publicación ↗/gu,
    why: 'Typography after a link that leaves the site (audit §3.3 «OK to keep» (b)); the text is the link, the arrow only warns.',
  },
  {
    file: /\/components\/InsuranceAddonsAdmin\.tsx$/,
    pattern: /placeholder="🧊"/gu,
    why: 'The example in the moderators\' `icon` field of an insurance add-on. What a person types there is content, not interface (§3.3 «OK to keep» (a)).',
  },
  {
    file: /\/data\/licences\.json$/,
    pattern: /[©®™]/gu,
    why: 'Letters of a licence\'s legal text (© in a copyright line), which Unicode lists as pictographs.',
  },
  {
    file: /\/lib\/vault\/envelope\.ts$/,
    pattern: /──▶/gu,
    why: 'The arrows of an ASCII diagram in a comment of the key-wrapping code; never shown.',
  },
]

/** The forbidden strings left in `text` of the file `path` once its allowed ones are taken out (a line of the text each). */
function findIconsLeft(path: string, text: string): string[] {
  let rest = text
  for (const a of ALLOWED) if (!a.file || a.file.test(path)) rest = rest.replace(a.pattern, '')
  return [...new Set(rest.match(FORBIDDEN) ?? [])].map((m) => m.trim())
}

describe('no emoji or typed icon mark anywhere in the interface (SW-3d, #130)', () => {
  it('reads every source file', () => {
    const paths = Object.keys(SOURCES)
    expect(paths.length).toBeGreaterThan(300)
    // the folders and kinds the stop-gap tests could not see
    for (const p of [
      './pages/HomePage.tsx',
      './components/UI.tsx',
      './lib/credentials.ts',
      './lib/notifications.ts',
      './data/tech-faq.json',
      './styles/formControls.module.css',
    ])
      expect(paths, p).toContain(p)
    // and none of what is not the interface
    expect(paths.filter((p) => /\.test\.|^\.\/test\/|database\.types/.test(p))).toEqual([])
  })

  it('has no emoji, icon-like mark or edge arrow outside the allow-list', () => {
    const offenders = Object.entries(SOURCES).flatMap(([path, text]) => {
      const left = findIconsLeft(path.slice(1), text)
      return left.length ? [`${path}: ${left.join(' ')}`] : []
    })
    expect(offenders).toEqual([])
  })

  it('every allow-list entry is still needed', () => {
    const stale = ALLOWED.filter(
      (a) =>
        !Object.entries(SOURCES).some(([path, text]) => (!a.file || a.file.test(path.slice(1))) && new RegExp(a.pattern).test(text))
    ).map((a) => a.why)
    expect(stale).toEqual([])
    for (const a of ALLOWED) expect(a.why.length, a.pattern.source).toBeGreaterThan(20)
  })

  it('catches what it is there to catch', () => {
    const bad = (s: string) => findIconsLeft('/pages/Some.tsx', s)
    expect(bad('<h1>🚗 Mi Vigo</h1>')).toEqual(['🚗'])
    expect(bad('Uruguay 🇺🇾')).not.toEqual([])
    expect(bad('⚠️ Ojo')).not.toEqual([])
    expect(bad('← Volver')).toEqual(['←'])
    expect(bad("{copied ? 'Copiado ✓' : 'Copiar'}")).toEqual(['✓'])
    expect(bad("'★'.repeat(rating)")).toEqual(['★'])
    expect(bad('Ver detalle ▾')).toEqual(['▾'])
    expect(bad('Ver toda la comunidad →\n')).not.toEqual([])
    expect(bad('<Link>Ver todo →</Link>')).not.toEqual([])
    expect(bad('Ver reseña ↗')).toEqual(['↗'])
    // allowed: the arrow between two things, the link arrow of «Ver publicación», the legal letters
    expect(bad('{trip.origin} → {trip.destination}')).toEqual([])
    expect(bad('`${d.start_soc} → ${d.end_soc} %`')).toEqual([])
    expect(bad('Carga rápida (30%→80%)')).toEqual([])
    expect(bad('Ver publicación ↗')).toEqual([])
    expect(findIconsLeft('/data/licences.json', '"© 2024 the authors"')).toEqual([])
    expect(bad('© 2024 the authors')).toEqual(['©'])
    // the typed «›» of a menu path and the «·» of a line are punctuation, not icons
    expect(bad('Mi Vigo › Cuenta · Controles')).toEqual([])
  })

  it('every glyph name the sources pass exists in the icon set', () => {
    const names = new Set<string>(ICON_NAMES)
    const unknown: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      if (!/\.tsx$/.test(path)) continue
      for (const m of text.matchAll(/\bicon="([^"]+)"|<(?:Icon|InlineIcon|LabelGlyph)\s[^>]*?\bname="([^"]+)"/g)) {
        const name = m[1] ?? m[2]
        if (!names.has(name)) unknown.push(`${path}: ${name}`)
      }
    }
    expect(unknown).toEqual([])
  })

  it('CardTitle and PageHeader take a glyph name and nothing else (the compiler refuses an emoji string)', () => {
    expectTypeOf<ComponentProps<typeof CardTitle>['icon']>().toEqualTypeOf<IconName | undefined>()
    expectTypeOf<ComponentProps<typeof PageHeader>['icon']>().toEqualTypeOf<IconName | undefined>()
    expect(ICON_NAMES.length).toBeGreaterThan(70)
  })
})

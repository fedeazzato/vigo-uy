// Interaction polish (site UX audit SF-14, SW-13). jsdom cannot hover or paint a focus ring, so the style sheets are the thing to
// test: the search field keeps a visible focus ring, and the controls that gave no feedback under the pointer now do.
import { describe, it, expect } from 'vitest'

const SHEETS = import.meta.glob<string>('./**/*.css', { query: '?raw', import: 'default', eager: true })

function sheet(name: string): string {
  const entry = Object.entries(SHEETS).find(([path]) => path.endsWith(name))
  if (!entry) throw new Error(`no style sheet ${name}`)
  return entry[1].replace(/\/\*[\s\S]*?\*\//g, '')
}

/** The declarations of the first rule whose selector is exactly `selector`. */
function body(css: string, selector: string): string | null {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].replace(/\s+/g, ' ').trim() === selector) return m[2]
  }
  return null
}

describe('the search field has a focus ring', () => {
  it('does not switch the outline off (the global :focus-visible ring of index.css applies)', () => {
    const input = body(sheet('SiteSearch.module.css'), '.input')
    expect(input).not.toBeNull()
    expect(input).not.toMatch(/outline\s*:\s*(none|0)/)
    expect(sheet('SiteSearch.module.css')).not.toMatch(/outline\s*:\s*(none|0)/)
    expect(sheet('index.css')).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/)
  })
})

describe('controls that gave no feedback under the pointer now do', () => {
  const HOVER_FILL = /background\s*:\s*var\(--fill-hover\)/

  it('the trip card expand row takes the hover fill', () => {
    expect(body(sheet('TripCard.module.css'), '.summaryToggle:hover')).toMatch(HOVER_FILL)
  })

  it('a switch row takes the hover fill, but not a disabled one', () => {
    expect(body(sheet('UI.module.css'), '.switchRow:not(.switchDisabled):hover')).toMatch(HOVER_FILL)
  })

  it('a rating star lights up in the accent colour', () => {
    expect(body(sheet('UI.module.css'), '.starBtn:hover')).toMatch(/color\s*:\s*var\(--accent\)/)
  })

  it('none of them is an underline (only a link in a sentence is, linkUnderline.test.ts)', () => {
    for (const [file, selector] of [
      ['TripCard.module.css', '.summaryToggle:hover'],
      ['UI.module.css', '.switchRow:not(.switchDisabled):hover'],
      ['UI.module.css', '.starBtn:hover'],
    ]) {
      expect(body(sheet(file), selector)).not.toMatch(/text-decoration/)
    }
  })

  it('«¿Hay una más nueva?» (the running-text link of the software note) thickens its line under the pointer', () => {
    expect(body(sheet('textLink.module.css'), '.inline:hover')).toMatch(/text-decoration-thickness\s*:\s*2px/)
  })
})

// The four entry forms and the cards that show their data wear line glyphs, not emoji (SW-3b of the site UX audit, issue #115).
// A ratchet for these sources until the site-wide scan with its allow-list (SW-3d) replaces it.
import { describe, it, expect } from 'vitest'
import { ICON_NAMES } from './components/iconGlyphs'

const SOURCES = import.meta.glob<string>(
  [
    './pages/{NewTripLogPage,NewServiceEntryPage,NewInsuranceQuotePage,NewPartPurchasePage}.tsx',
    './components/{EntryFormShell,TripCard,ServiceEntryCard,InsuranceQuoteCard,PurchaseCommunitySection,LabelGlyph}.tsx',
  ],
  { query: '?raw', import: 'default', eager: true }
)

// Text characters that stood in for an icon: the back arrow, the chevrons of «Ver detalle», the star of a rating.
const PICTOGRAPH = /\p{Extended_Pictographic}|[←▴▾★]/gu

// Left on purpose: «↗» after an external link («Ver publicación ↗» in PurchaseCommunitySection) is typography, allowed by the
// audit (specs/site-ux-audit.md §3.3, OK to keep (b)).
const ALLOWED = /↗/gu

describe('the entry forms and their cards have no emoji left (#115)', () => {
  it('reads the ten sources', () => {
    expect(Object.keys(SOURCES)).toHaveLength(10)
  })

  it('has no emoji and no icon-like text character in any of them', () => {
    const offenders: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      // Comments are not shown; the check is on code lines.
      const code = text
        .split('\n')
        .filter((l) => !l.trim().startsWith('//'))
        .join('\n')
      const left = code.replace(ALLOWED, '').match(PICTOGRAPH)
      if (left) offenders.push(`${path.split('/').pop()}: ${[...new Set(left)].join(' ')}`)
    }
    expect(offenders).toEqual([])
  })

  it('every glyph name they pass exists in the icon set', () => {
    const names = new Set<string>(ICON_NAMES)
    const unknown: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      for (const m of text.matchAll(/\b(?:icon|name)="([a-z][a-zA-Z]*)"/g)) {
        if (!names.has(m[1])) unknown.push(`${path.split('/').pop()}: ${m[1]}`)
      }
    }
    expect(unknown).toEqual([])
  })
})
